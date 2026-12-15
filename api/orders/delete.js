// DELETE /api/orders/delete : supprimer une commande depuis le dashboard.

const { supabase } = require('../../models/db');
const { verifyAdminRequest } = require('../../lib/auth');

module.exports = async function handler(req, res) {
  if (req.method !== 'DELETE') {
    res.setHeader('Allow', 'DELETE');
    return res.status(405).json({ error: 'Méthode non autorisée.' });
  }

  if (!verifyAdminRequest(req)) {
    return res.status(401).json({ error: 'Non authentifié.' });
  }

  const id = (req.body && req.body.id) || (req.query && req.query.id);
  if (id === undefined || id === null || String(id).trim() === '') {
    return res.status(400).json({ error: 'Référence de commande manquante.' });
  }

  try {
    const { data: matches, error: lookupError } = await supabase
      .from('orders')
      .select('*')
      .eq('id', id);

    if (lookupError) {
      console.error('[api/orders/delete] Erreur de recherche :', lookupError);
      return res.status(500).json({ error: 'Impossible de récupérer la commande.' });
    }
    if (!matches || matches.length === 0) {
      return res.status(404).json({ error: 'Commande introuvable.' });
    }

    const { error } = await supabase.from('orders').delete().eq('id', id);
    if (error) {
      console.error('[api/orders/delete] Erreur de base de données :', error);
      return res.status(500).json({ error: 'Impossible de supprimer la commande.' });
    }

    return res.status(200).json({ success: true, id });
  } catch (err) {
    console.error('[api/orders/delete] Erreur inattendue :', err);
    return res.status(500).json({ error: 'Erreur serveur.' });
  }
};
