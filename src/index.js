import express from 'express';
import { fileURLToPath } from 'node:url';
import { config } from './config/env.js';
import webhookRoutes from './routes/webhook.js';
import adminRoutes from './routes/admin.js';
import internalRoutes from './routes/internal.js';
import demoRoutes from './routes/demo.js';
import formRoutes from './routes/forms.js';
import { checkCredentials } from './services/whatsapp.js';
import { ensureDatabase, DB_FILE } from './store/jsonDb.js';
import { startInactivityScheduler } from './services/sessionInactivity.js';
import { redactString, summarizeForLog } from './utils/redact.js';

const SOLICITUD_PAGE = fileURLToPath(new URL('../public/solicitud.html', import.meta.url));
const FORM_PAGE = fileURLToPath(new URL('../public/formulario.html', import.meta.url));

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
app.use('/admin', adminRoutes);
app.use('/api/internal', internalRoutes);
app.use('/api/forms', formRoutes);
app.use('/demo', demoRoutes);

// Front page: starts the guided WhatsApp flow via wa.me
app.get('/solicitud', (req, res) => {
  res.sendFile(SOLICITUD_PAGE);
});

// Private web form (Match questionnaire). The real private backend stores the
// clinical answers; the WhatsApp bot only receives the form-completed token.
app.get('/formulario', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(FORM_PAGE);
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
  try {
    ensureDatabase();
    console.log(`[server] JSON database ready: ${DB_FILE}`);
    const activeTimers = startInactivityScheduler();
    console.log(`[server] Session inactivity scheduler started (${activeTimers} active)`);
  } catch (error) {
    console.error('[server] JSON database error', {
      message: redactString(error.message)
    });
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
