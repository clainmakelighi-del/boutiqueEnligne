// api/orders/create.js
// -----------------------------------------------------------------------------
// POST /api/orders/create
// Route publique : reçoit une commande du panier client, la valide,
// l'enregistre dans la base de données, puis déclenche les notifications (email/SMS).
// -----------------------------------------------------------------------------

const { supabase } = require('../../models/db');
const { notifyNewOrder } = require('../../lib/notify');
const productsHandler = require('../products');
const { normalizeEmail, isValidEmail, normalizePhone, isValidPhone } = require('../../lib/customer-contact');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Méthode non autorisée.' });
  }

  try {
    const { client, items, total, paymentMethod } = req.body || {};

    // --- Validation basique des données reçues ---
    if (!client || typeof client.name !== 'string' || typeof client.phone !== 'string' || typeof client.address !== 'string'
      || !client.name.trim() || !client.phone.trim() || !client.address.trim()) {
      return res.status(400).json({ error: 'Informations client incomplètes.' });
    }
    const clientEmail = normalizeEmail(client.email);
    if (clientEmail && !isValidEmail(clientEmail)) {
      return res.status(400).json({ error: 'Adresse e-mail invalide.' });
    }
    const clientPhone = normalizePhone(client.phone);
    if (!isValidPhone(clientPhone)) {
      return res.status(400).json({ error: 'Numéro de téléphone invalide.' });
    }
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Le panier est vide.' });
    }
    if (!Number.isSafeInteger(total) || total <= 0) {
      return res.status(400).json({ error: 'Montant total invalide.' });
    }

    const { data: catalog, error: catalogError } = await supabase.from('products').select('*');
    if (catalogError) {
      console.error('[api/orders/create] Erreur de lecture du catalogue :', catalogError);
      return res.status(503).json({ error: 'Le catalogue est indisponible. Réessayez plus tard.' });
    }
    const products = catalog && catalog.length ? catalog : productsHandler.DEFAULT_PRODUCTS;
    const productsById = new Map(products.map(product => [String(product.id), product]));
    const canonicalItems = [];

    for (const item of items) {
      const id = String(item && item.id || '').trim();
      const qty = Number(item && item.qty);
      const product = productsById.get(id);
      if (!id || !Number.isSafeInteger(qty) || qty <= 0 || qty > 999 || !product || product.is_active === false) {
        return res.status(400).json({ error: 'Un ou plusieurs articles du panier sont invalides.' });
      }
      if (!Number.isSafeInteger(Number(product.price)) || Number(product.price) <= 0) {
        return res.status(503).json({ error: 'Un article du catalogue possède un prix invalide.' });
      }
      const existing = canonicalItems.find(canonicalItem => canonicalItem.id === id);
      const combinedQty = qty + (existing ? existing.qty : 0);
      if (combinedQty > 999) {
        return res.status(400).json({ error: 'La quantité demandée est trop élevée.' });
      }
      if (Number.isFinite(Number(product.stock)) && Number(product.stock) < combinedQty) {
        return res.status(409).json({ error: `Stock insuffisant pour « ${product.name} ».` });
      }
      if (existing) existing.qty = combinedQty;
      else canonicalItems.push({
        id: String(product.id),
        name: String(product.name),
        price: Number(product.price),
        qty
      });
    }
    const recalculatedTotal = canonicalItems.reduce((sum, item) => sum + item.price * item.qty, 0);
    if (!Number.isSafeInteger(recalculatedTotal) || recalculatedTotal <= 0) {
      return res.status(400).json({ error: 'Montant total invalide.' });
    }
    if (recalculatedTotal !== total) {
      return res.status(409).json({ error: 'Le prix du panier a changé. Actualisez le panier avant de commander.' });
    }

    const orderRow = {
      client_name: client.name.trim().slice(0, 120),
      client_phone: clientPhone,
      client_phone_normalized: clientPhone,
      client_address: client.address.trim().slice(0, 300),
      client_email: clientEmail ? clientEmail.slice(0, 254) : null,
      items: canonicalItems,
      total: recalculatedTotal,
      payment_method: typeof paymentMethod === 'string' && paymentMethod.trim()
        ? paymentMethod.trim().slice(0, 100)
        : 'Paiement à la livraison',
      status: 'en_attente',
    };

    const clientRow = {
      name: orderRow.client_name,
      phone: orderRow.client_phone,
      email: orderRow.client_email,
      address: orderRow.client_address,
      source: 'en_ligne'
    };
    const { data: existingClients, error: clientLookupError } = await supabase
      .from('clients')
      .select('*')
      .eq('phone', clientRow.phone);

    if (clientLookupError) {
      console.error('[api/orders/create] Erreur de recherche du client :', clientLookupError);
      return res.status(503).json({ error: "Impossible d'enregistrer les informations du client." });
    }

    const existingClient = existingClients && existingClients[0];
    const clientSave = existingClient
      ? await supabase.from('clients').update(clientRow).eq('id', existingClient.id)
      : await supabase.from('clients').insert(clientRow);

    if (clientSave.error) {
      console.error('[api/orders/create] Erreur d’enregistrement du client :', clientSave.error);
      return res.status(503).json({ error: "Impossible d'enregistrer les informations du client." });
    }

    const { data, error } = await supabase
      .from('orders')
      .insert(orderRow)
      .select()
      .single();

    if (error) {
      console.error('[api/orders/create] Erreur de base de données :', error);
      return res.status(500).json({ error: "Impossible d'enregistrer la commande." });
    }

    // Notifications e-mail/SMS (ne bloquent jamais la réponse en cas d'échec)
    await notifyNewOrder(orderRow);

    return res.status(201).json({ success: true, order: data });
  } catch (err) {
    console.error('[api/orders/create] Erreur inattendue :', err);
    return res.status(500).json({ error: 'Erreur serveur.' });
  }
};
