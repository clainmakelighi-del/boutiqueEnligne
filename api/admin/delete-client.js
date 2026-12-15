const { supabase } = require('../../models/db');
const { verifyAdminRequest } = require('../../lib/auth');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'DELETE') {
    res.setHeader('Allow', 'DELETE');
    return res.status(405).json({ error: 'Méthode non autorisée.' });
  }

  if (!verifyAdminRequest(req)) {
    return res.status(401).json({ error: 'Non authentifié.' });
  }

  const id = req.query?.id;
  if (id === undefined || id === null || id === '') {
    return res.status(400).json({ error: 'Identifiant du client obligatoire.' });
  }

  try {
    const { error } = await supabase
      .from('clients')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('[api/admin/delete-client] Erreur de base de données :', error);
      return res.status(500).json({ error: 'Impossible de supprimer le client.' });
    }

    return res.status(200).json({ success: true });
  } catch (err) {
    console.error('[api/admin/delete-client] Erreur inattendue :', err);
    return res.status(500).json({ error: 'Erreur serveur.' });
  }
};
