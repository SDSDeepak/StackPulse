// SHA-256 dedupe hashing + AES-256-GCM encryption for scratch voucher codes
const crypto = require('crypto');
const config = require('./config');

let KEY;
if (config.VOUCHER_AES_KEY_HEX && config.VOUCHER_AES_KEY_HEX.length === 64) {
  KEY = Buffer.from(config.VOUCHER_AES_KEY_HEX, 'hex');
} else {
  // Dev fallback: derive a stable key from the admin password. Set VOUCHER_AES_KEY_HEX in production.
  KEY = crypto.createHash('sha256').update('stackpulse-dev-key:' + config.ADMIN_PASSWORD).digest();
  if (process.env.NODE_ENV === 'production') console.warn('[crypto] WARNING: VOUCHER_AES_KEY_HEX not set — using derived dev key.');
}

const normalizeCode = (code) => String(code || '').trim().toUpperCase();
const hashCode = (code) => crypto.createHash('sha256').update(normalizeCode(code)).digest('hex');

function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const enc = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return [iv.toString('base64'), c.getAuthTag().toString('base64'), enc.toString('base64')].join('.');
}
function decrypt(payload) {
  const [iv, tag, enc] = String(payload).split('.').map((s) => Buffer.from(s, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', KEY, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
}
const safeEqual = (a, b) => {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
};
module.exports = { normalizeCode, hashCode, encrypt, decrypt, safeEqual, randomId: (n = 16) => crypto.randomBytes(n).toString('hex') };
