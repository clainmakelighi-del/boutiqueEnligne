function getCustomerOrderContactFields(channel, isFirebaseConnected) {
  const fields = [channel === 'email' ? 'client_email' : 'client_phone_normalized'];
  if (isFirebaseConnected) {
    fields.push(channel === 'email' ? 'clientEmail' : 'clientPhoneNormalized');
  }
  return fields;
}

module.exports = { getCustomerOrderContactFields };
