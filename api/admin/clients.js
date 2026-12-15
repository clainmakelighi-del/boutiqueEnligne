const { supabase } = require('../../models/db');
const { verifyAdminRequest } = require('../../lib/auth');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Méthode non autorisée.' });
  }

  if (!verifyAdminRequest(req)) {
    return res.status(401).json({ error: 'Non authentifié.' });
  }

  try {
    const { data, error } = await supabase
      .from('clients')
      .select('id,name,phone,email,address,source,notes,created_at')
      .order('created_at', { ascending: false });

    if (error) {
      console.error('[api/admin/clients] Erreur de lecture :', error);
      return res.status(500).json({ error: 'Impossible de charger la liste des clients.' });
    }

    return res.status(200).json({ clients: data || [] });
  } catch (err) {
    console.error('[api/admin/clients] Erreur inattendue :', err);
    return res.status(500).json({ error: 'Erreur serveur.' });
  }
};
