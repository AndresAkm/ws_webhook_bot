import express from 'express';
import { fileURLToPath } from 'node:url';
import { config } from './config/env.js';
import webhookRoutes from './routes/webhook.js';
import { checkCredentials } from './services/whatsapp.js';
import { redactString, summarizeForLog } from './utils/redact.js';

const SOLICITUD_PAGE = fileURLToPath(new URL('../public/solicitud.html', import.meta.url));

const app = express();

app.disable('x-powered-by');

// Keep the raw body: Meta's HMAC-SHA256 signature is computed over the exact bytes sent.
// Store the original Buffer (never re-serialize req.body for the HMAC).
app.use(
  express.json({
    limit: '1mb',
    verify: (req, res, buf) => {
      req.rawBody = buf;
    }
  })
);

// Routes
app.use('/webhook', webhookRoutes);

// Front page: starts the guided WhatsApp flow via wa.me
app.get('/solicitud', (req, res) => {
  res.sendFile(SOLICITUD_PAGE);
});

// Health check
app.get('/', (req, res) => {
  res.status(200).send('Mindora WhatsApp Webhook Service is running.');
});

// 404
app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Error handler (e.g. malformed JSON bodies)
app.use((err, req, res, next) => {
  console.error('[server] Unhandled request error', {
    message: redactString(err.message),
    name: err.name,
    status: err.status,
    body: err.body ? summarizeForLog(err.body, 300) : undefined
  });
  if (res.headersSent) return next(err);
  return res.status(err.status || 500).json({ error: 'Internal server error' });
});

const server = app.listen(config.port, () => {
  console.log(`[server] Mindora webhook listening on port ${config.port}`);
  console.log(`[server] Graph API version: ${config.metaApiVersion}`);
  if (config.skipSignatureVerification) {
    console.warn('[server] Signature verification is DISABLED (development without APP_SECRET)');
  }
  void checkCredentials();
});

process.on('unhandledRejection', (reason) => {
  console.error('[server] Unhandled promise rejection', {
    message: redactString(reason instanceof Error ? reason.message : String(reason))
  });
});

process.on('SIGTERM', () => {
  console.log('[server] SIGTERM received, shutting down');
  server.close(() => process.exit(0));
});

export default app;
