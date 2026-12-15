// POST /api/orders/admin-create : créer une commande depuis le dashboard admin.

const { supabase } = require('../../models/db');
const { verifyAdminRequest } = require('../../lib/auth');
const { sanitizeOrderCreate } = require('../../lib/orders');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Méthode non autorisée.' });
  }

  if (!verifyAdminRequest(req)) {
    return res.status(401).json({ error: 'Non authentifié.' });
  }

  const result = sanitizeOrderCreate(req.body);
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }

  try {
    const { data, error } = await supabase
      .from('orders')
      .insert(result.value)
      .select('*')
      .single();

    if (error) {
      console.error('[api/orders/admin-create] Erreur de base de données :', error);
      return res.status(500).json({ error: "Impossible d'enregistrer la commande." });
    }

    return res.status(201).json({ success: true, order: data });
  } catch (err) {
    console.error('[api/orders/admin-create] Erreur inattendue :', err);
    return res.status(500).json({ error: 'Erreur serveur.' });
  }
};
