import dotenv from 'dotenv';

dotenv.config();

const nodeEnv = process.env.NODE_ENV || 'development';
const isDevelopment = nodeEnv === 'development';

// Normalize version to the "vX.Y" format Meta expects in the URL path.
const rawApiVersion = (process.env.META_API_VERSION || 'v27.0').trim();
const metaApiVersion = rawApiVersion.startsWith('v') ? rawApiVersion : `v${rawApiVersion}`;

if (!/^v\d+\.\d+$/.test(metaApiVersion)) {
  throw new Error(`Invalid META_API_VERSION "${rawApiVersion}". Expected format: v27.0`);
}

// Trim every value: .env files saved on Windows (CRLF/BOM) can inject
// trailing whitespace and break HMAC signatures or bearer tokens.
const clean = (value) => (typeof value === 'string' ? value.trim() : '');

const config = {
  nodeEnv,
  isDevelopment,
  port: Number(clean(process.env.PORT) || 3000),
  whatsappToken: clean(process.env.WHATSAPP_TOKEN),
  phoneNumberId: clean(process.env.PHONE_NUMBER_ID),
  verifyToken: clean(process.env.VERIFY_TOKEN),
  appSecret: clean(process.env.APP_SECRET),
  metaApiVersion
};

// Required in every environment.
const requiredEnvVars = [
  ['WHATSAPP_TOKEN', config.whatsappToken],
  ['PHONE_NUMBER_ID', config.phoneNumberId],
  ['VERIFY_TOKEN', config.verifyToken]
];
const missingEnvVars = requiredEnvVars.filter(([, value]) => !value).map(([key]) => key);

// APP_SECRET is only optional in development, where signature verification can be skipped.
// TODO: In production, always define APP_SECRET; unsigned webhooks must never be trusted.
if (!config.appSecret && !isDevelopment) {
  missingEnvVars.push('APP_SECRET');
}

if (missingEnvVars.length > 0) {
  throw new Error(`Missing required environment variables: ${missingEnvVars.join(', ')}`);
}

if (!Number.isInteger(config.port) || config.port <= 0) {
  throw new Error(`Invalid PORT "${process.env.PORT}".`);
}

// Signature verification is skipped ONLY in development without APP_SECRET.
config.skipSignatureVerification = isDevelopment && !config.appSecret;

// Meta App Secrets are 32 hex characters. A different shape usually means the
// wrong credential was pasted (App ID, WABA ID, phone number ID...), which
// makes every webhook signature fail with "Invalid signature".
if (config.appSecret && !/^[a-f0-9]{32}$/i.test(config.appSecret)) {
  console.warn(
    `[config] APP_SECRET has length ${config.appSecret.length} and does not look like a Meta App Secret ` +
      '(expected 32 hex characters from App settings > Basic).'
  );
}

export { config };
