import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../config/env.js';

/**
 * Validates the `X-Hub-Signature-256` header sent by Meta on POST requests.
 * Meta never sends this header on the GET verification request, so this
 * middleware must only be mounted on POST /webhook.
 *
 * The HMAC is computed over the exact raw bytes received (req.rawBody Buffer),
 * never over JSON.stringify(req.body).
 */
export function verifySignature(req, res, next) {
  if (config.skipSignatureVerification) {
    console.warn('[verifySignature] Skipping signature check (development without APP_SECRET)');
    return next();
  }

  const signature = req.headers['x-hub-signature-256'];

  if (!signature) {
    return res.status(401).json({ error: 'Missing X-Hub-Signature-256 header' });
  }

  if (!Buffer.isBuffer(req.rawBody)) {
    console.error('[verifySignature] req.rawBody is missing or not a Buffer', {
      rawBodyType: typeof req.rawBody,
      hasContentType: req.headers['content-type'],
      contentLength: req.headers['content-length']
    });
    return res.status(400).json({ error: 'Raw body unavailable for signature verification' });
  }

  const expectedSignature = `sha256=${createHmac('sha256', config.appSecret)
    .update(req.rawBody)
    .digest('hex')}`;

  const received = Buffer.from(String(signature).trim(), 'utf8');
  const expected = Buffer.from(expectedSignature, 'utf8');

  // timingSafeEqual throws on length mismatch, so compare lengths first.
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    // Temporary diagnostic log: never prints APP_SECRET or the full signature.
    console.warn('[verifySignature] Invalid signature received', {
      rawBodyPresent: Buffer.isBuffer(req.rawBody),
      rawBodyLength: req.rawBody.length,
      headerPresent: true,
      headerLength: received.length,
      headerPrefix: String(signature).slice(0, 12),
      appSecretLength: config.appSecret ? config.appSecret.length : 0,
      contentType: req.headers['content-type'],
      path: req.originalUrl,
      method: req.method
    });
    return res.status(401).json({ error: 'Invalid signature' });
  }

  return next();
}
