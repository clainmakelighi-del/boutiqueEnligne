const { supabase, isFirebaseConnected } = require('../../models/db');
const { verifyCustomerRequest } = require('../../lib/auth');

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Méthode non autorisée.' });
  }

  const customer = verifyCustomerRequest(req);
  if (!customer) {
    return res.status(401).json({ error: 'Veuillez vous connecter pour consulter vos commandes.' });
  }

  const field = customer.channel === 'email' ? 'client_email' : 'client_phone_normalized';
  const value = customer.channel === 'email' ? customer.email : customer.phone;
  const contactFields = [field];
  if (isFirebaseConnected) {
    contactFields.push(customer.channel === 'email' ? 'clientEmail' : 'clientPhoneNormalized');
  }
  const columns = 'id,items,total,status,created_at,payment_method'
    + (isFirebaseConnected ? ',createdAt,paymentMethod' : '');

  try {
    const matchingOrders = [];
    for (const contactField of contactFields) {
      const { data, error } = await supabase
        .from('orders')
        .select(columns)
        .eq(contactField, value);

      if (error) {
        console.error('[customer/orders] Erreur de lecture des commandes :', error);
        return res.status(503).json({ error: 'Impossible de charger vos commandes.' });
      }
      matchingOrders.push(...(data || []));
    }

    const uniqueOrders = [...new Map(matchingOrders.map(order => [String(order.id), order])).values()];
    const orders = uniqueOrders
      .map(order => ({
        ...order,
        created_at: order.created_at || order.createdAt,
        payment_method: order.payment_method || order.paymentMethod
      }))
      .sort((left, right) =>
        new Date(right.created_at).getTime() - new Date(left.created_at).getTime()
      );
    return res.status(200).json({ orders });
  } catch (err) {
    console.error('[customer/orders] Erreur inattendue :', err);
    return res.status(500).json({ error: 'Erreur serveur.' });
  }
};
