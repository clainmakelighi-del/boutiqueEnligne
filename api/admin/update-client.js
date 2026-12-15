const { supabase } = require('../../models/db');
const { verifyAdminRequest } = require('../../lib/auth');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'PUT' && req.method !== 'PATCH') {
    res.setHeader('Allow', 'PUT, PATCH');
    return res.status(405).json({ error: 'Méthode non autorisée.' });
  }

  if (!verifyAdminRequest(req)) {
    return res.status(401).json({ error: 'Non authentifié.' });
  }

  const body = req.body || {};
  const id = body.id;
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const phone = typeof body.phone === 'string' ? body.phone.trim() : '';

  if (id === undefined || id === null || id === '') {
    return res.status(400).json({ error: 'Identifiant du client obligatoire.' });
  }
  if (!name || !phone) {
    return res.status(400).json({ error: 'Nom et téléphone sont obligatoires.' });
  }

  try {
    const updates = {
      name,
      phone,
      email: typeof body.email === 'string' && body.email.trim() ? body.email.trim() : null,
      address: typeof body.address === 'string' && body.address.trim() ? body.address.trim() : null,
      notes: typeof body.notes === 'string' && body.notes.trim() ? body.notes.trim() : null,
    };

    const { data, error } = await supabase
      .from('clients')
      .update(updates)
      .eq('id', id)
      .select()
      .single();

    if (error) {
      console.error('[api/admin/update-client] Erreur de base de données :', error);
      return res.status(500).json({ error: 'Impossible de modifier le client.' });
    }

    return res.status(200).json({ success: true, client: data });
  } catch (err) {
    console.error('[api/admin/update-client] Erreur inattendue :', err);
    return res.status(500).json({ error: 'Erreur serveur.' });
  }
};
