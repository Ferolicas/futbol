// Conversión de un importe en unidades mayores (35.60) a la unidad mínima que
// espera Stripe. https://docs.stripe.com/currencies

// Sin decimales: el importe se envía tal cual.
const ZERO_DECIMAL_CURRENCIES = new Set([
  'BIF','CLP','DJF','GNF','JPY','KMF','KRW','MGA','PYG','RWF','VND','VUV','XAF','XOF','XPF',
]);

// Tres decimales: la unidad mínima es la milésima y Stripe exige que el último
// dígito sea 0. Multiplicar por 100 aquí cobraba la DÉCIMA parte del precio.
const THREE_DECIMAL_CURRENCIES = new Set(['BHD', 'JOD', 'KWD', 'OMR', 'TND']);

// Se representan con dos decimales pero Stripe solo admite unidades enteras
// (importe divisible entre 100).
const WHOLE_UNIT_TWO_DECIMAL_CURRENCIES = new Set(['HUF', 'ISK', 'TWD', 'UGX']);

export function toStripeMinorUnits(amount, currency) {
  const code = String(currency || '').toUpperCase();
  const value = Number(amount);
  if (!/^[A-Z]{3}$/.test(code)) throw new Error('Invalid currency');
  if (!Number.isFinite(value) || value <= 0) throw new Error('Invalid amount');
  if (ZERO_DECIMAL_CURRENCIES.has(code)) return Math.round(value);
  if (THREE_DECIMAL_CURRENCIES.has(code)) return Math.round(value * 100) * 10;
  if (WHOLE_UNIT_TWO_DECIMAL_CURRENCIES.has(code)) return Math.round(value) * 100;
  return Math.round(value * 100);
}
