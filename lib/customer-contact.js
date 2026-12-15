function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function normalizePhone(value) {
  const raw = String(value || '').trim();
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';

  if (digits.startsWith('241')) return `+${digits}`;
  if (digits.startsWith('0')) return `+241${digits.slice(1)}`;
  if (digits.length <= 8) return `+241${digits}`;
  return `+${digits}`;
}

function isValidPhone(value) {
  return /^\+\d{7,15}$/.test(value);
}

module.exports = { normalizeEmail, isValidEmail, normalizePhone, isValidPhone };
