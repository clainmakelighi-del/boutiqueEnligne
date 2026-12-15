// api/admin/login.js
// -----------------------------------------------------------------------------
// POST /api/admin/login
// Authentifie l'administrateur et pose un cookie JWT HttpOnly.
// Les identifiants admin (e-mail + hash du mot de passe) sont stockés
// UNIQUEMENT dans les variables d'environnement Vercel, jamais en base
// "en clair" ni dans le code source.
// -----------------------------------------------------------------------------

const bcrypt = require('bcryptjs');
const { signAdminToken, buildAuthCookie } = require('../../lib/auth');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Méthode non autorisée.' });
  }

  try {
    const { email, password } = req.body || {};

    if (!email || !password) {
      return res.status(400).json({ error: 'E-mail et mot de passe requis.' });
    }

    const configuredEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const adminHash = process.env.ADMIN_PASSWORD_HASH || '';
    const inputEmail = String(email).trim().toLowerCase();

    if (!configuredEmail || !/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(adminHash)) {
      return res.status(503).json({ error: 'Authentification administrateur non configurée.' });
    }

    let passwordMatches = false;
    try {
      passwordMatches = await bcrypt.compare(String(password), adminHash);
    } catch (err) {
      console.error('[api/admin/login] Hash de mot de passe invalide.');
      return res.status(503).json({ error: 'Authentification administrateur mal configurée.' });
    }

    if (inputEmail !== configuredEmail || !passwordMatches) {
      return res.status(401).json({ error: 'Identifiants incorrects.' });
    }

    const token = signAdminToken({ role: 'admin', email: inputEmail });
    res.setHeader('Set-Cookie', buildAuthCookie(token));

    return res.status(200).json({ success: true });
  } catch (err) {
    console.error('[api/admin/login] Erreur inattendue :', err);
    return res.status(500).json({ error: 'Erreur serveur.' });
  }
};
