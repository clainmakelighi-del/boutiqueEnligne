const { verifyOtp } = require('../../lib/otp');
const { buildCustomerAuthCookie, signCustomerToken } = require('../../lib/auth');
const { normalizeEmail, isValidEmail, normalizePhone, isValidPhone } = require('../../lib/customer-contact');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Méthode non autorisée.' });
  }

  const { channel, value, code } = req.body || {};
  const target = channel === 'email' ? normalizeEmail(value) : normalizePhone(value);
  if (!['email', 'phone'].includes(channel)
    || (channel === 'email' && !isValidEmail(target))
    || (channel === 'phone' && !isValidPhone(target))
    || !/^\d{6}$/.test(String(code || '').trim())) {
    return res.status(400).json({ error: 'Coordonnées ou code invalide.' });
  }

  try {
    const result = await verifyOtp(target, code, `customer-${channel}`);
    if (!result.valid) {
      return res.status(400).json({ error: result.message });
    }

    const token = signCustomerToken(channel, target);
    res.setHeader('Set-Cookie', buildCustomerAuthCookie(token));
    return res.status(200).json({ success: true, message: 'Connexion réussie.' });
  } catch (err) {
    console.error('[customer/verify-code] Erreur :', err);
    return res.status(500).json({ error: 'Impossible de vérifier le code.' });
  }
};
