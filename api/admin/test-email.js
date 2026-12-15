const { verifyAdminRequest } = require('../../lib/auth');
const { sendEmail } = require('../../lib/notify');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Méthode non autorisée.' });
  }

  if (!verifyAdminRequest(req)) {
    return res.status(401).json({ error: 'Session non autorisée. Veuillez vous reconnecter.' });
  }

  const email = String((req.body || {}).email || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Adresse e-mail valide requise.' });
  }

  try {
    const result = await sendEmail({
      to: email,
      subject: 'Test de configuration e-mail — BELROSE WALLY',
      html: '<p>Votre configuration e-mail BELROSE WALLY fonctionne correctement.</p>'
    });

    if (result.skipped || result.error) {
      return res.status(503).json({ error: 'Envoi e-mail indisponible. Vérifiez la configuration SMTP.' });
    }

    return res.status(200).json({ success: true, message: 'E-mail de test envoyé avec succès.' });
  } catch (err) {
    console.error('[admin/test-email] Erreur :', err);
    return res.status(500).json({ error: 'Erreur lors de l’envoi de l’e-mail de test.' });
  }
};
