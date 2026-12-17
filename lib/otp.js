// lib/otp.js
// -----------------------------------------------------------------------------
// Codes OTP temporaires stockés durablement et sous forme de HMAC.
// -----------------------------------------------------------------------------

const crypto = require('crypto');
const { supabase } = require('../models/db');
const CODE_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes
const MAX_ATTEMPTS = 5;

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function getOtpId(email, purpose) {
  const cleanEmail = normalizeEmail(email);
  return purpose === 'admin-login' ? cleanEmail : `${purpose}:${cleanEmail}`;
}

function getOtpCollection(purpose) {
  return purpose.startsWith('customer-') ? 'customer_otps' : 'admin_otps';
}

function hashCode(code) {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET manquant pour le stockage OTP.');
  return crypto.createHmac('sha256', secret).update(String(code)).digest('hex');
}

/**
 * Génère un code numérique aléatoire à 6 chiffres.
 */
function generateCode() {
  return String(crypto.randomInt(100000, 1000000));
}

/**
 * Sauvegarde un code à usage unique associé à son adresse ou numéro et à son usage.
 */
async function storeOtp(email, purpose = 'admin-login') {
  const cleanEmail = normalizeEmail(email);
  const id = getOtpId(cleanEmail, purpose);
  const code = generateCode();
  const row = {
    id,
    ...(purpose.startsWith('customer-') ? { target: cleanEmail } : { email: cleanEmail }),
    purpose,
    code_hash: hashCode(code),
    attempts: 0,
    expires_at: new Date(Date.now() + CODE_EXPIRY_MS).toISOString(),
    created_at: new Date().toISOString()
  };
  const { error } = await supabase.from(getOtpCollection(purpose)).upsert(row);
  if (error) throw new Error('Impossible de stocker le code de vérification.');

  return code;
}

async function discardOtp(email, purpose, code) {
  const cleanEmail = normalizeEmail(email);
  const id = getOtpId(cleanEmail, purpose);
  const collection = getOtpCollection(purpose);
  const { data: rows, error } = await supabase
    .from(collection)
    .select('code_hash')
    .eq('id', id);
  if (error) throw new Error('Impossible de vérifier le code à supprimer.');

  const item = rows && rows[0];
  if (!item || typeof item.code_hash !== 'string') return false;

  const expectedHash = Buffer.from(item.code_hash, 'hex');
  const submittedHash = Buffer.from(hashCode(code), 'hex');
  if (expectedHash.length !== submittedHash.length
    || !crypto.timingSafeEqual(expectedHash, submittedHash)) return false;

  const { error: deleteError } = await supabase.from(collection).delete().eq('id', id);
  if (deleteError) throw new Error('Impossible de supprimer le code non envoyé.');
  return true;
}

/**
 * Vérifie si le code fourni est valide.
 */
async function verifyOtp(email, code, expectedPurpose = 'admin-login') {
  const cleanEmail = normalizeEmail(email);
  const id = getOtpId(cleanEmail, expectedPurpose);
  const { data: rows, error } = await supabase
    .from(getOtpCollection(expectedPurpose))
    .select('*')
    .eq('id', id);
  if (error) throw new Error('Impossible de vérifier le code.');

  const item = rows && rows[0];
  if (!item) return { valid: false, message: 'Aucun code trouvé. Veuillez demander un nouveau code.' };
  if (Date.now() > new Date(item.expires_at).getTime()) {
    const { error: deleteError } = await supabase.from(getOtpCollection(expectedPurpose)).delete().eq('id', id);
    if (deleteError) throw new Error('Impossible de supprimer le code expiré.');
    return { valid: false, message: 'Code expiré. Veuillez en demander un nouveau.' };
  }
  if (item.purpose !== expectedPurpose) {
    return { valid: false, message: 'Code de vérification invalide.' };
  }
  if (Number(item.attempts) >= MAX_ATTEMPTS) {
    const { error: deleteError } = await supabase.from(getOtpCollection(expectedPurpose)).delete().eq('id', id);
    if (deleteError) throw new Error('Impossible de supprimer le code après trop de tentatives.');
    return { valid: false, message: 'Trop de tentatives. Veuillez demander un nouveau code.' };
  }

  const submittedHash = hashCode(String(code || '').trim());
  const expectedHash = Buffer.from(item.code_hash, 'hex');
  const actualHash = Buffer.from(submittedHash, 'hex');
  if (expectedHash.length !== actualHash.length || !crypto.timingSafeEqual(expectedHash, actualHash)) {
    const { error: updateError } = await supabase
      .from(getOtpCollection(expectedPurpose))
      .update({ attempts: Number(item.attempts) + 1 })
      .eq('id', id);
    if (updateError) throw new Error('Impossible de mettre à jour les tentatives de vérification.');
    return { valid: false, message: 'Code de vérification incorrect.' };
  }

  const { error: deleteError } = await supabase.from(getOtpCollection(expectedPurpose)).delete().eq('id', id);
  if (deleteError) throw new Error('Impossible de consommer le code de vérification.');
  return { valid: true, purpose: item.purpose };
}

module.exports = {
  storeOtp,
  discardOtp,
  verifyOtp,
};
