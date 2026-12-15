// api/admin/send-code.js
// -----------------------------------------------------------------------------
// POST /api/admin/send-code
// Génère et envoie un code de vérification à 6 chiffres par e-mail.
// -----------------------------------------------------------------------------

const { storeOtp } = require('../../lib/otp');
const { sendEmail } = require('../../lib/notify');
const { supabase } = require('../../models/db');
const OTP_RESEND_DELAY_MS = 60 * 1000;

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Méthode non autorisée.' });
  }

  try {
    const { email } = req.body || {};

    const configuredEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const normalizedEmail = String(email || '').trim().toLowerCase();
    if (!configuredEmail) {
      return res.status(503).json({ error: 'E-mail administrateur non configuré.' });
    }
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ error: 'Adresse e-mail valide requise.' });
    }
    if (normalizedEmail !== configuredEmail) {
      return res.status(400).json({ error: 'Adresse e-mail non autorisée.' });
    }

    const { data: existingCodes, error: lookupError } = await supabase
      .from('admin_otps')
      .select('created_at')
      .eq('id', normalizedEmail);
    if (lookupError) {
      return res.status(503).json({ error: 'Impossible de vérifier le délai de renvoi du code.' });
    }
    const lastSentAt = existingCodes && existingCodes[0] && new Date(existingCodes[0].created_at).getTime();
    if (lastSentAt && Date.now() - lastSentAt < OTP_RESEND_DELAY_MS) {
      return res.status(429).json({ error: 'Veuillez patienter une minute avant de demander un nouveau code.' });
    }

    const code = await storeOtp(normalizedEmail, 'admin-login');

    const emailSubject = 'Code de connexion administrateur — BELROSE WALLY';
    const emailHtml = `
      <div style="font-family: sans-serif; padding: 20px; background-color: #f7f6f3; border-radius: 12px;">
        <h2 style="color: #ff6469; margin-bottom: 10px;">BELROSE WALLY - Sécurité Admin</h2>
        <p>Voici votre code de connexion administrateur :</p>
        <div style="background: #ffffff; padding: 20px; border-radius: 8px; text-align: center; margin: 20px 0;">
          <span style="font-size: 32px; font-weight: bold; letter-spacing: 6px; color: #111;">${code}</span>
        </div>
        <p style="font-size: 13px; color: #666;">Ce code est valide pendant <strong>10 minutes</strong>. Si vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail.</p>
      </div>
    `;

    const emailResult = await sendEmail({
      to: email,
      subject: emailSubject,
      html: emailHtml,
    });

    if (emailResult.skipped || emailResult.error) {
      return res.status(503).json({ error: 'Envoi e-mail indisponible. Vérifiez la configuration SMTP.' });
    }

    return res.status(200).json({ success: true, message: 'Code de connexion envoyé par e-mail.' });
  } catch (err) {
    console.error('[send-code] Erreur :', err);
    return res.status(500).json({ error: 'Erreur lors de l\'envoi du code.' });
  }
};
