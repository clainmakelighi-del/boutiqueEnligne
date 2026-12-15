// Règles commandes partagées par les routes admin.

const ORDER_STATUSES = ['en_attente', 'en_preparation', 'en_livraison', 'livree', 'annulee'];
const EDITABLE_ORDER_STATUSES = [...ORDER_STATUSES, 'confirmee'];

const STATUS_LABELS = {
  en_attente: 'En attente',
  en_preparation: 'En préparation',
  confirmee: 'Confirmée',
  en_livraison: 'En livraison',
  livree: 'Livré',
  annulee: 'Annulé'
};

function dayKey(iso, timeZone = 'Africa/Libreville') {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(d);
}

function todayKey() {
  return dayKey(new Date().toISOString());
}

function isCancelled(order) {
  return (order && order.status) === 'annulee';
}

function isDelivered(order) {
  return (order && order.status) === 'livree';
}

function isActive(order) {
  return !isCancelled(order) && !isDelivered(order);
}

function matchesStatusFilter(order, status) {
  if (!status) return true;
  const current = order.status || 'en_attente';
  if (status === 'en_preparation') {
    return current === 'en_preparation' || current === 'confirmee';
  }
  return current === status;
}

function matchesQuery(order, q) {
  if (!q) return true;
  const needle = String(q).trim().toLowerCase();
  if (!needle) return true;
  const hay = [
    order.id,
    order.client_name,
    order.client_phone,
    order.client_address
  ].map(v => String(v || '').toLowerCase()).join(' ');
  const compact = hay.replace(/\s+/g, '');
  return hay.includes(needle) || compact.includes(needle.replace(/\s+/g, ''));
}

function filterOrders(orders, { status, q, from, to } = {}) {
  return (orders || []).filter(order => {
    if (!matchesStatusFilter(order, status)) return false;
    if (!matchesQuery(order, q)) return false;
    const key = dayKey(order.created_at);
    if (from && key && key < from) return false;
    if (to && key && key > to) return false;
    return true;
  });
}

function computeStats(orders) {
  const list = orders || [];
  const byStatus = {};
  ORDER_STATUSES.forEach(s => { byStatus[s] = 0; });
  let revenue = 0;
  let active = 0;
  list.forEach(order => {
    const status = order.status === 'confirmee' ? 'en_preparation' : (order.status || 'en_attente');
    if (byStatus[status] === undefined) byStatus[status] = 0;
    byStatus[status] += 1;
    if (isActive(order)) active += 1;
    if (!isCancelled(order)) revenue += Number(order.total) || 0;
  });
  return {
    total: list.length,
    active,
    revenue,
    byStatus
  };
}

function sanitizeItems(items) {
  if (!Array.isArray(items) || items.length === 0) return null;
  const clean = [];
  for (const it of items) {
    const name = String(it && it.name || '').trim();
    const qty = Number(it && it.qty);
    const price = Number(it && it.price);
    if (!name || !Number.isSafeInteger(qty) || qty <= 0 || qty > 999 || !Number.isSafeInteger(price) || price < 0) {
      return null;
    }
    const row = { name, qty, price };
    if (it.id) row.id = String(it.id);
    clean.push(row);
  }
  return clean;
}

function sanitizeOrderUpdate(body) {
  const id = body && body.id;
  if (id === undefined || id === null || String(id).trim() === '') {
    return { error: 'Référence de commande manquante.' };
  }
  const fields = sanitizeOrderFields(body, '');
  if (fields.error) return fields;

  return {
    value: {
      id,
      patch: fields.value
    }
  };
}

function sanitizeOrderCreate(body) {
  return sanitizeOrderFields(body, 'en_attente');
}

function sanitizeOrderFields(body, defaultStatus) {
  body = body || {};
  const status = String(body.status || '').trim();
  const normalizedStatus = status || defaultStatus;
  if (!EDITABLE_ORDER_STATUSES.includes(normalizedStatus)) {
    return { error: 'Statut de livraison invalide.' };
  }
  const clientName = String(body.client_name || '').trim();
  const clientPhone = String(body.client_phone || '').trim();
  const clientAddress = String(body.client_address || '').trim();
  if (!clientName || !clientPhone || !clientAddress) {
    return { error: 'Nom, téléphone et adresse sont obligatoires.' };
  }
  const items = sanitizeItems(body.items);
  if (!items) {
    return { error: 'Les articles doivent avoir un nom, un prix et une quantité valides.' };
  }
  const total = Number(body.total);
  if (!Number.isSafeInteger(total) || total <= 0 || total > 2147483647) {
    return { error: 'Le montant total doit être un nombre entier positif valide.' };
  }

  return {
    value: {
      client_name: clientName,
      client_phone: clientPhone,
      client_address: clientAddress,
      items,
      total,
      status: normalizedStatus,
      payment_method: String(body.payment_method || 'Paiement à la livraison').trim() || 'Paiement à la livraison',
      notes: String(body.notes || '').trim()
    }
  };
}

module.exports = {
  ORDER_STATUSES,
  EDITABLE_ORDER_STATUSES,
  STATUS_LABELS,
  dayKey,
  todayKey,
  isActive,
  isCancelled,
  filterOrders,
  computeStats,
  sanitizeOrderUpdate,
  sanitizeOrderCreate
};
