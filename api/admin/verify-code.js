// api/admin/verify-code.js
// -----------------------------------------------------------------------------
// POST /api/admin/verify-code
// Valide le code OTP et ouvre une session administrateur.
// -----------------------------------------------------------------------------

const { verifyOtp } = require('../../lib/otp');
const { signAdminToken, buildAuthCookie } = require('../../lib/auth');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Méthode non autorisée.' });
  }

  try {
    const { email, code } = req.body || {};
    const configuredEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const normalizedEmail = String(email || '').trim().toLowerCase();

    if (!configuredEmail) {
      return res.status(503).json({ error: 'E-mail administrateur non configuré.' });
    }
    if (normalizedEmail !== configuredEmail || !/^\d{6}$/.test(String(code || '').trim())) {
      return res.status(400).json({ error: 'Adresse e-mail ou code invalide.' });
    }

    const otpResult = await verifyOtp(normalizedEmail, code, 'admin-login');
    if (!otpResult.valid) {
      return res.status(400).json({ error: otpResult.message });
    }

    const token = signAdminToken({ role: 'admin', email: normalizedEmail });
    res.setHeader('Set-Cookie', buildAuthCookie(token));

    return res.status(200).json({ success: true, message: 'Connexion administrateur réussie.' });
  } catch (err) {
    console.error('[verify-code] Erreur :', err);
    return res.status(500).json({ error: 'Erreur lors de la vérification.' });
  }
};
