import { config } from '../config/env.js';

const MIN_SECRET_LENGTH = 6;

function configuredSecrets() {
  // verifyToken is intentionally included so it can never leak in logs either.
  return [config.whatsappToken, config.appSecret, config.verifyToken]
    .filter((value) => typeof value === 'string' && value.length >= MIN_SECRET_LENGTH)
    .sort((a, b) => b.length - a.length);
}

/**
 * Removes any configured credential from a string before it is logged.
 */
export function redactString(value) {
  if (typeof value !== 'string' || value.length === 0) return value;

  let output = value;
  for (const secret of configuredSecrets()) {
    if (output.includes(secret)) {
      output = output.split(secret).join('[REDACTED]');
    }
  }
  return output;
}

/**
 * Deep-redacts a plain object/array: sensitive keys and known secret values
 * are replaced with "[REDACTED]". Safe for Graph API error payloads.
 */
export function redact(value, depth = 0) {
  if (depth > 5) return '[truncated]';
  if (value == null) return value;
  if (typeof value === 'string') return redactString(value);
  if (typeof value !== 'object') return value;
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return `[Buffer ${value.length} bytes]`;

  if (Array.isArray(value)) {
    return value.map((item) => redact(item, depth + 1));
  }

  const output = {};
  for (const [key, item] of Object.entries(value)) {
    if (/token|secret|authorization|password/i.test(key)) {
      output[key] = '[REDACTED]';
    } else {
      output[key] = redact(item, depth + 1);
    }
  }
  return output;
}

/**
 * Produces a bounded, redacted JSON summary of an arbitrary response body
 * (e.g. error.response.data from the Graph API) suitable for logs.
 */
export function summarizeForLog(value, maxLength = 1200) {
  if (value == null) return undefined;

  try {
    if (Buffer.isBuffer(value)) return `[Buffer ${value.length} bytes]`;
    const safe = typeof value === 'string' ? redactString(value) : redact(value);
    const serialized = typeof safe === 'string' ? safe : JSON.stringify(safe);
    if (!serialized) return undefined;
    return serialized.length > maxLength
      ? `${serialized.slice(0, maxLength)}…[truncated]`
      : serialized;
  } catch {
    return '[unserializable response data]';
  }
}
