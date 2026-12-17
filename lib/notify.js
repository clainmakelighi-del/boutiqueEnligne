// lib/notify.js
// -----------------------------------------------------------------------------
// Envoi des notifications par e-mail via Gmail SMTP (nodemailer).
// Configuration via variables d'environnement (.env ou Vercel).
// -----------------------------------------------------------------------------
const nodemailer = require('nodemailer');

const MAIL_HOST = process.env.MAIL_HOST || 'smtp.gmail.com';
const MAIL_PORT = Number(process.env.MAIL_PORT || 587);
const MAIL_USERNAME = process.env.MAIL_USERNAME;
const MAIL_PASSWORD = (process.env.MAIL_PASSWORD || '').replace(/\s/g, '');
const MAIL_FROM = process.env.MAIL_FROM_ADDRESS || MAIL_USERNAME;
const ADMIN_NOTIFICATION_EMAIL = process.env.ADMIN_NOTIFICATION_EMAIL || MAIL_USERNAME;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

let transporter = null;

/**
 * Crée ou récupère le transporteur SMTP Gmail.
 */
function getTransporter() {
  if (transporter) return transporter;

  if (!MAIL_USERNAME || !MAIL_PASSWORD) {
    console.warn('[notify] MAIL_USERNAME ou MAIL_PASSWORD manquant — e-mails désactivés.');
    return null;
  }
  if (!Number.isInteger(MAIL_PORT) || MAIL_PORT < 1 || MAIL_PORT > 65535) {
    throw new Error('MAIL_PORT doit être un port valide entre 1 et 65535.');
  }
  if (/[\r\n]/.test(MAIL_HOST) || !EMAIL_PATTERN.test(MAIL_USERNAME) || !EMAIL_PATTERN.test(MAIL_FROM)) {
    throw new Error('MAIL_HOST, MAIL_USERNAME ou MAIL_FROM_ADDRESS est invalide.');
  }

  transporter = nodemailer.createTransport({
    host: MAIL_HOST,
    port: MAIL_PORT,
    secure: MAIL_PORT === 465,
    requireTLS: MAIL_PORT !== 465,
    tls: { minVersion: 'TLSv1.2' },
    disableFileAccess: true,
    disableUrlAccess: true,
    auth: {
      user: MAIL_USERNAME,
      pass: MAIL_PASSWORD,
    },
  });

  return transporter;
}

/**
 * Envoie un e-mail via Gmail SMTP.
 */
async function sendEmail({ to, subject, html }) {
  if (typeof to !== 'string' || !EMAIL_PATTERN.test(to)) {
    return { skipped: false, error: 'INVALID_RECIPIENT' };
  }

  let smtp;
  try {
    smtp = getTransporter();
  } catch (err) {
    console.error('[notify] Configuration SMTP invalide :', err.message);
    return { skipped: false, error: 'SMTP_CONFIGURATION_INVALID' };
  }
  if (!smtp) {
    console.warn('[notify] Transporteur SMTP non configuré — e-mail non envoyé (mode dégradé).');
    return { skipped: true };
  }

  try {
    const info = await smtp.sendMail({
      from: `"BELROSE WALLY" <${MAIL_FROM}>`,
      to: to,
      subject: String(subject || '').replace(/[\r\n]+/g, ' ').slice(0, 200),
      html: html,
    });
    console.log('[notify] E-mail envoyé avec succès :', info.messageId);
    return { skipped: false, ok: true, messageId: info.messageId };
  } catch (err) {
    const code = typeof err.code === 'string' ? err.code : 'SMTP_SEND_FAILED';
    const responseCode = Number.isInteger(err.responseCode) ? err.responseCode : undefined;
    console.error(`[notify] Échec SMTP (${code}${responseCode ? `, réponse ${responseCode}` : ''}).`);
    return { skipped: false, error: code };
  }
}

async function sendSms({ to, message }) {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;
  if (!accountSid || !authToken || !from) {
    console.warn('[notify] Configuration Twilio absente — SMS non envoyé.');
    return { skipped: true };
  }

  try {
    const body = new URLSearchParams({ To: to, From: from, Body: message });
    const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body
    });
    if (!response.ok) {
      console.error(`[notify] Échec envoi SMS Twilio (HTTP ${response.status}).`);
      return { skipped: false, error: `Twilio HTTP ${response.status}` };
    }
    return { skipped: false, ok: true };
  } catch (err) {
    const code = typeof err.code === 'string' ? err.code : 'SMS_SEND_FAILED';
    console.error(`[notify] Échec envoi SMS Twilio (${code}).`);
    return { skipped: false, error: code };
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Notifie l'admin et (si un e-mail client est fourni) le client, après une commande.
 */
async function notifyNewOrder(order) {
  const itemsHtml = order.items
    .map((it) => `<li>${Number(it.qty) || 0} × ${escapeHtml(it.name)} — ${(Number(it.price) * Number(it.qty)).toLocaleString('fr-FR')} FCFA</li>`)
    .join('');

  const adminHtml = `
    <h2>Nouvelle commande BELROSE WALLY</h2>
    <p><strong>Client :</strong> ${escapeHtml(order.client_name)}</p>
    <p><strong>Téléphone / WhatsApp :</strong> ${escapeHtml(order.client_phone)}</p>
    <p><strong>Quartier de livraison :</strong> ${escapeHtml(order.client_address)}</p>
    <ul>${itemsHtml}</ul>
    <p><strong>Total :</strong> ${order.total.toLocaleString('fr-FR')} FCFA (paiement à la livraison)</p>
  `;

  const tasks = [];

  if (ADMIN_NOTIFICATION_EMAIL) {
    tasks.push(
      sendEmail({
        to: ADMIN_NOTIFICATION_EMAIL,
        subject: `Nouvelle commande — ${order.client_name}`,
        html: adminHtml,
      })
    );
  }

  if (order.client_email) {
    tasks.push(
      sendEmail({
        to: order.client_email,
        subject: 'Confirmation de votre commande — BELROSE WALLY',
        html: `
          <h2>Merci pour votre commande, ${escapeHtml(order.client_name)} !</h2>
          <p>Nous avons bien reçu votre commande. Elle sera livrée à l'adresse indiquée
          (${escapeHtml(order.client_address)}) avec paiement à la livraison.</p>
          <ul>${itemsHtml}</ul>
          <p><strong>Total : ${order.total.toLocaleString('fr-FR')} FCFA</strong></p>
        `,
      })
    );
  }

  const results = await Promise.allSettled(tasks);
  const failures = results.filter(result =>
    result.status === 'rejected' || result.value.skipped || result.value.error
  );
  if (failures.length > 0) {
    console.warn(`[notify] ${failures.length} notification(s) de commande non envoyée(s).`);
  }
}

module.exports = { notifyNewOrder, sendEmail, sendSms };
