// scripts/send-test-email.js
// -----------------------------------------------------------------------------
// Script pour tester la configuration SMTP Gmail.
// Usage : node scripts/send-test-email.js <votre_email_destinataire>
// -----------------------------------------------------------------------------

require('dotenv').config();
const { sendEmail } = require('../lib/notify');

const toEmail = process.argv[2] || process.env.MAIL_USERNAME;

if (!toEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
  console.error('❌ Veuillez spécifier une adresse email valide.');
  console.log('Usage : node scripts/send-test-email.js exemple@gmail.com');
  process.exit(1);
}

console.log('📡 Test d’envoi e-mail SMTP…');
console.log(`⚙️  Hôte : ${process.env.MAIL_HOST || 'smtp.gmail.com'}:${process.env.MAIL_PORT || 587}`);

async function main() {
  const result = await sendEmail({
    to: toEmail,
    subject: 'Test d’envoi e-mail — BELROSE WALLY',
    html: `
      <div style="font-family: Arial, sans-serif; padding: 20px; background-color: #f7f6f3; border-radius: 10px;">
        <h2 style="color: #ff6469;">Configuration SMTP BELROSE WALLY</h2>
        <p>Ce message confirme que l’envoi e-mail est opérationnel.</p>
        <small>Envoyé le ${new Date().toLocaleString('fr-FR')}</small>
      </div>
    `
  });

  if (result.ok) {
    console.log('🎉 E-mail envoyé avec succès.');
  } else {
    console.error(result.skipped
      ? '⚠️ SMTP non configuré. Vérifiez MAIL_USERNAME et MAIL_PASSWORD.'
      : `❌ Échec de l’envoi (${result.error}).`);
    process.exitCode = 1;
  }
}

main().catch(err => {
  console.error('❌ Erreur inattendue durant le test SMTP.');
  process.exitCode = 1;
});
