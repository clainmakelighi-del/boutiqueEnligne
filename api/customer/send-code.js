const { supabase, isFirebaseConnected } = require('../../models/db');
const { storeOtp } = require('../../lib/otp');
const { sendEmail, sendSms } = require('../../lib/notify');
const { normalizeEmail, isValidEmail, normalizePhone, isValidPhone } = require('../../lib/customer-contact');

const RESEND_DELAY_MS = 60 * 1000;

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Méthode non autorisée.' });
  }

  const { channel, value } = req.body || {};
  const target = channel === 'email' ? normalizeEmail(value) : normalizePhone(value);
  if (!['email', 'phone'].includes(channel)
    || (channel === 'email' && !isValidEmail(target))
    || (channel === 'phone' && !isValidPhone(target))) {
    return res.status(400).json({ error: 'Adresse e-mail ou numéro de téléphone invalide.' });
  }

  const purpose = `customer-${channel}`;
  const contactFields = [channel === 'email' ? 'client_email' : 'client_phone_normalized'];
  if (isFirebaseConnected) {
    contactFields.push(channel === 'email' ? 'clientEmail' : 'clientPhoneNormalized');
  }

  try {
    let orders = [];
    for (const contactField of contactFields) {
      const { data, error: orderError } = await supabase
        .from('orders')
        .select('id')
        .eq(contactField, target)
        .range(0, 0);

      if (orderError) {
        console.error('[customer/send-code] Erreur de recherche de commande :', orderError);
        return res.status(503).json({ error: 'Service indisponible. Réessayez plus tard.' });
      }
      if (data && data.length > 0) {
        orders = data;
        break;
      }
    }

    const genericMessage = 'Si une commande correspond à ces coordonnées, un code de vérification va être envoyé.';
    if (!orders || orders.length === 0) {
      return res.status(200).json({ success: true, message: genericMessage });
    }

    const otpId = `${purpose}:${target}`;
    const { data: existingCodes, error: lookupError } = await supabase
      .from('customer_otps')
      .select('created_at')
      .eq('id', otpId);
    if (lookupError) {
      console.error('[customer/send-code] Erreur de vérification du délai :', lookupError);
      return res.status(503).json({ error: 'Service indisponible. Réessayez plus tard.' });
    }

    const lastSentAt = existingCodes && existingCodes[0] && new Date(existingCodes[0].created_at).getTime();
    if (lastSentAt && Date.now() - lastSentAt < RESEND_DELAY_MS) {
      return res.status(429).json({ error: 'Veuillez patienter une minute avant de demander un nouveau code.' });
    }

    const code = await storeOtp(target, purpose);
    const delivery = channel === 'email'
      ? await sendEmail({
        to: target,
        subject: 'Code de suivi de vos commandes — BELROSE WALLY',
        html: `<p>Votre code de vérification BELROSE WALLY est : <strong>${code}</strong></p><p>Il expire dans 10 minutes.</p>`
      })
      : await sendSms({
        to: target,
        message: `BELROSE WALLY : votre code de suivi est ${code}. Il expire dans 10 minutes.`
      });

    if (delivery.skipped || delivery.error) {
      const { error: cleanupError } = await supabase.from('customer_otps').delete().eq('id', otpId);
      if (cleanupError) {
        console.error('[customer/send-code] Impossible de supprimer le code non envoyé :', cleanupError);
      }
      return res.status(503).json({
        error: channel === 'phone'
          ? 'Envoi SMS indisponible. Vérifiez la configuration Twilio.'
          : 'Envoi e-mail indisponible. Vérifiez la configuration SMTP.'
      });
    }

    return res.status(200).json({
      success: true,
      message: channel === 'email' ? `Code envoyé à ${target}.` : `Code envoyé par SMS au ${target}.`
    });
  } catch (err) {
    console.error('[customer/send-code] Erreur :', err);
    return res.status(500).json({ error: 'Impossible d’envoyer le code de vérification.' });
  }
};
