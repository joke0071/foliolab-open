import { requireThat } from './http.js';

const check = ok => requireThat(ok, 'invalid_output');
const object = properties => ({
  type: 'object', additionalProperties: false, properties, required: Object.keys(properties)
});
const text = { type: ['string', 'null'] };
const number = {
  anyOf: [object({
    raw: { type: 'string' }, exact: text,
    state: { type: 'string', enum: ['exact', 'rounded', 'unclear'] }
  }), { type: 'null' }]
};
const types = ['etf', 'crypto', 'flex', 'fixed', 'total', null];
const fields = {
  provider: text, account: text, type: { ...text, enum: types }, name: text,
  isin: text, symbol: text, network: text, quantity: number, price: number,
  currency: text, reported: number, reportedCurrency: text, date: text,
  rate: number, startDate: text, maturityDate: text
};
const row = object({
  box: { type: 'array', minItems: 4, maxItems: 4,
    items: { type: 'integer', minimum: 0, maximum: 1000 } },
  ...fields,
  uncertain: { type: 'array', items: { type: 'string', enum: Object.keys(fields) } }
});
const coverage = ['complete', 'partial', 'unknown'];

export function schema(image) {
  return object({
    version: { type: 'integer', enum: [1] }, image: { type: 'integer', enum: [image] },
    coverage: { type: 'string', enum: coverage },
    rows: { type: 'array', maxItems: 32, items: row }
  });
}

export function only(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k));
}

function decimal(value, uncertain) {
  check(only(value, number.anyOf[0].required));
  const { raw, exact, state } = value;
  check(typeof raw === 'string' && raw.length <= 64);
  const simple = /^([0-9]+)(?:[.,]([0-9]+))?$/.exec(raw);
  const grouped = /^([1-9][0-9]{0,2}(?:\.[0-9]{3})+)(?:,([0-9]+))?$/.exec(raw)
    || /^([1-9][0-9]{0,2}(?:,[0-9]{3})+)(?:\.([0-9]+))?$/.exec(raw);
  check(simple || grouped);
  if (state === 'unclear') {
    check(exact === null && uncertain);
    return;
  }
  check(!(simple && grouped) && (state === 'exact' || (state === 'rounded' && uncertain)));
  const [, whole, decimal = ''] = simple || grouped;
  const integer = whole.replace(/[.,]/g, '').replace(/^0+(?=\d)/, '');
  const fraction = decimal.replace(/0+$/, '');
  check(integer.length <= 32 && fraction.length <= 18);
  check(exact === integer + (fraction ? '.' + fraction : ''));
}

function calendar(day) {
  if (day === null) return;
  check(typeof day === 'string' && /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(day)
    && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day);
}

// Reject the whole proposal rather than rewriting a possibly sensitive value.
// These are conservative filters, not evidence that a label appears in the image.
const account = /^(?:Depot|Wallet|Konto|Flex|Festgeld|Vertrag)(?: [A-Z])?$/i;
const contact = /[<>@]|:\/\/|www\.|(?:straße|strasse|str\.|street|road|avenue|weg|platz)\s*\d/iu;
const identifier = /(?:\p{Nd}[\p{Z}\p{P}]*){6}|[a-z0-9]{24,}|0x[a-f0-9]{8,}/iu;
const confidential = /\b(?:iban|bic|pin|passwort|password|seed|private[ _-]?key|api[ _-]?key|bearer)\b/i;

function checkLabel(key, value, max, uncertain) {
  if (value === null) return;
  check(!uncertain.includes(key) && typeof value === 'string' && value.trim()
    && [...value].length <= max && !/[\p{C}\p{Zl}\p{Zp}]/u.test(value));
  if (key === 'account') return check(account.test(value));
  const normalized = value.normalize('NFKC');
  check(!contact.test(normalized) && !identifier.test(normalized) && !confidential.test(normalized));
}

function validateRow(r) {
  check(only(r, row.required) && types.includes(r.type));
  const { box, uncertain, type } = r;
  check(Array.isArray(box) && box.length === 4 && box[0] < box[2] && box[1] < box[3]
    && box.every(n => Number.isInteger(n) && n >= 0 && n <= 1000));
  check(Array.isArray(uncertain) && uncertain.length <= Object.keys(fields).length
    && new Set(uncertain).size === uncertain.length && uncertain.every(k => typeof k === 'string' && Object.hasOwn(fields, k)));
  for (const [k, max] of Object.entries({ provider: 60, account: 100, name: 110, symbol: 32, network: 60 })) {
    checkLabel(k, r[k], max, uncertain);
  }
  for (const k of ['quantity', 'price', 'reported', 'rate']) {
    if (r[k] !== null) decimal(r[k], uncertain.includes(k));
  }
  for (const k of ['currency', 'reportedCurrency']) {
    check(r[k] === null || (typeof r[k] === 'string' && /^[A-Z]{3}$/.test(r[k])));
  }
  for (const k of ['date', 'startDate', 'maturityDate']) calendar(r[k]);
  check(r.isin === null || (type === 'etf' && !uncertain.includes('isin') && typeof r.isin === 'string' && /^[A-Z]{2}[A-Z0-9]{9}\d$/.test(r.isin)));
  check(type === 'crypto' || r.network === null);
  check(type === 'crypto' || type === 'etf' || r.symbol === null);
  check(type === 'fixed' || type === 'flex' || r.rate === null);
  check(type === 'fixed' || (r.startDate === null && r.maturityDate === null));
  if (type === 'total') {
    check(r.reported !== null && r.name === null && r.quantity === null && r.price === null && r.currency === null);
  }
}

export function validate(value, image) {
  check(only(value, schema(image).required) && value.version === 1 && value.image === image
    && coverage.includes(value.coverage) && Array.isArray(value.rows) && value.rows.length <= 32);
  value.rows.forEach(validateRow);
  check(new TextEncoder().encode(JSON.stringify(value)).length <= 65_536);
  return value;
}
