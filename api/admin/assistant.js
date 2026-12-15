const { supabase } = require('../../models/db');
const { verifyAdminRequest } = require('../../lib/auth');

const STATUSES = ['en_attente', 'confirmee', 'en_preparation', 'en_livraison', 'livree', 'annulee'];

function localAnswer(question, stats) {
  const pending = stats.statuses.en_attente + stats.statuses.confirmee + stats.statuses.en_preparation;
  const alertText = stats.lowStockProducts
    ? ` Attention : ${stats.lowStockProducts} produit(s) ont un stock bas ou nul.`
    : ' Aucun produit n’est sous son seuil d’alerte.';
  if (/stock|rupture|alerte/i.test(question)) {
    return `${stats.lowStockProducts} produit(s) ont un stock bas ou nul.${alertText}`;
  }
  if (/vente|chiffre|revenu|total/i.test(question)) {
    return `Le chiffre d’affaires des commandes non annulées est de ${stats.revenue.toLocaleString('fr-FR')} FCFA. Aujourd’hui : ${stats.todayOrders} commande(s).${alertText}`;
  }
  return `${stats.totalOrders} commande(s) au total, dont ${pending} en attente de traitement. Aujourd’hui : ${stats.todayOrders} commande(s), pour ${stats.todayRevenue.toLocaleString('fr-FR')} FCFA de ventes non annulées.${alertText}`;
}

function buildStats(orders, products) {
  const statuses = Object.fromEntries(STATUSES.map(status => [status, 0]));
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Libreville',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
  const stats = {
    totalOrders: orders.length,
    statuses,
    revenue: 0,
    todayOrders: 0,
    todayRevenue: 0,
    lowStockProducts: 0
  };

  orders.forEach(order => {
    const status = order.status || 'en_attente';
    if (statuses[status] !== undefined) statuses[status] += 1;
    if (status !== 'annulee') stats.revenue += Number(order.total) || 0;
    const orderDay = order.created_at
      ? new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Africa/Libreville',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(new Date(order.created_at))
      : '';
    if (orderDay === today) {
      stats.todayOrders += 1;
      if (status !== 'annulee') stats.todayRevenue += Number(order.total) || 0;
    }
  });

  products.forEach(product => {
    const stock = Number(product.stock) || 0;
    const threshold = Number(product.alertThreshold) || 3;
    if (stock <= threshold) stats.lowStockProducts += 1;
  });
  return stats;
}

async function askProvider(question, stats) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(process.env.AI_API_URL || 'https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.AI_API_KEY}`,
        'Content-Type': 'application/json'
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: process.env.AI_MODEL || 'gpt-4o-mini',
        temperature: 0.2,
        messages: [
          {
            role: 'system',
            content: 'Tu es l’assistant de suivi d’activité de BELROSE WALLY. Réponds en français, brièvement et uniquement à partir des statistiques agrégées fournies. Signale les alertes pertinentes. N’invente aucune donnée.'
          },
          {
            role: 'user',
            content: JSON.stringify({ question, statistics: stats })
          }
        ]
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error && data.error.message || 'Le fournisseur IA a refusé la requête.');
    const answer = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (typeof answer !== 'string' || !answer.trim()) throw new Error('Le fournisseur IA a renvoyé une réponse vide.');
    return answer.trim();
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Méthode non autorisée.' });
  }
  if (!verifyAdminRequest(req)) {
    return res.status(401).json({ error: 'Session non autorisée. Veuillez vous reconnecter.' });
  }

  const question = String((req.body || {}).question || '').trim();
  if (!question || question.length > 500) {
    return res.status(400).json({ error: 'Saisissez une question de 1 à 500 caractères.' });
  }

  try {
    const [ordersResult, productsResult] = await Promise.all([
      supabase.from('orders').select('status,total,created_at'),
      supabase.from('products').select('stock,alertThreshold')
    ]);
    if (ordersResult.error || productsResult.error) {
      throw new Error('Impossible de charger les données agrégées du tableau de bord.');
    }
    const stats = buildStats(ordersResult.data || [], productsResult.data || []);
    if (!process.env.AI_API_KEY) {
      return res.status(200).json({ success: true, mode: 'local', answer: localAnswer(question, stats), stats });
    }

    const answer = await askProvider(question, stats);
    return res.status(200).json({ success: true, mode: 'ai', answer, stats });
  } catch (err) {
    console.error('[admin/assistant] Erreur :', err);
    return res.status(502).json({ error: err.message || 'Impossible de contacter l’assistant.' });
  }
};

module.exports.buildStats = buildStats;
module.exports.localAnswer = localAnswer;
