// PUT /api/orders/update : modifier une commande depuis le dashboard.
// PATCH /api/orders/update : changer uniquement son statut.

const { supabase } = require('../../models/db');
const { verifyAdminRequest } = require('../../lib/auth');
const { EDITABLE_ORDER_STATUSES, sanitizeOrderUpdate } = require('../../lib/orders');

module.exports = async function handler(req, res) {
  if (!['PUT', 'PATCH'].includes(req.method)) {
    res.setHeader('Allow', 'PUT, PATCH');
    return res.status(405).json({ error: 'Méthode non autorisée.' });
  }

  if (!verifyAdminRequest(req)) {
    return res.status(401).json({ error: 'Non authentifié.' });
  }

  const body = req.body || {};
  const id = body.id;
  if (id === undefined || id === null || String(id).trim() === '') {
    return res.status(400).json({ error: 'Référence de commande manquante.' });
  }

  let patch;
  if (req.method === 'PATCH') {
    const status = String(body.status || '').trim();
    if (!EDITABLE_ORDER_STATUSES.includes(status)) {
      return res.status(400).json({ error: 'Statut de livraison invalide.' });
    }
    patch = { status };
  } else {
    const result = sanitizeOrderUpdate(body);
    if (result.error) {
      return res.status(400).json({ error: result.error });
    }
    patch = result.value.patch;
  }

  try {
    const { data: matches, error: lookupError } = await supabase
      .from('orders')
      .select('*')
      .eq('id', id);

    if (lookupError) {
      console.error('[api/orders/update] Erreur de recherche :', lookupError);
      return res.status(500).json({ error: 'Impossible de récupérer la commande.' });
    }
    if (!matches || matches.length === 0) {
      return res.status(404).json({ error: 'Commande introuvable.' });
    }

    const { data, error } = await supabase
      .from('orders')
      .update(patch)
      .eq('id', id)
      .select('*')
      .single();

    if (error) {
      console.error('[api/orders/update] Erreur de base de données :', error);
      return res.status(500).json({ error: 'Impossible de modifier la commande.' });
    }

    return res.status(200).json({ success: true, order: data });
  } catch (err) {
    console.error('[api/orders/update] Erreur inattendue :', err);
    return res.status(500).json({ error: 'Erreur serveur.' });
  }
};
