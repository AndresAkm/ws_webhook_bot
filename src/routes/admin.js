import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { config } from '../config/env.js';
import {
  REQUEST_STATUSES,
  REQUEST_STATUS_LABELS,
  isValidRequestStatus,
  buildRequestStatusMessage
} from '../config/requestStatuses.js';
import { readDatabase, updateDatabase } from '../store/jsonDb.js';
import { sendTextMessage } from '../services/whatsapp.js';
import { redactString } from '../utils/redact.js';

const router = express.Router();
const ADMIN_PAGE_FILE = fileURLToPath(new URL('../../public/admin-estados.html', import.meta.url));

function normalizeWaId(waId) {
  return String(waId ?? '').replace(/\D/g, '');
}

function getAdminToken(req) {
  const headerToken = req.get('x-admin-token');
  if (typeof headerToken === 'string' && headerToken.trim()) return headerToken.trim();
  return typeof req.query.token === 'string' ? req.query.token.trim() : '';
}

function isAuthorized(req) {
  if (!config.adminToken) return config.isDevelopment;

  const supplied = Buffer.from(getAdminToken(req), 'utf8');
  const expected = Buffer.from(config.adminToken, 'utf8');
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function requireAdmin(req, res, next) {
  res.set('Cache-Control', 'no-store');
  if (isAuthorized(req)) return next();

  const error = config.adminToken
    ? 'Token de administración inválido. Revisa ADMIN_TOKEN.'
    : 'El panel está deshabilitado en producción. Configura ADMIN_TOKEN para usarlo.';
  return res.status(403).json({ error });
}

function findSession(db, waId) {
  const normalized = normalizeWaId(waId);
  if (!normalized) return null;

  for (const [key, session] of Object.entries(db.sessions ?? {})) {
    if (normalizeWaId(key) === normalized) return session;
  }
  return null;
}

function serializeUser(db, user) {
  const status = user.request?.status ?? 'PENDING_REVIEW';
  return {
    waId: String(user.waId ?? ''),
    name: user.name ?? null,
    userType: user.userType ?? null,
    request: {
      id: user.request?.id ?? null,
      status,
      label: REQUEST_STATUS_LABELS[status] ?? status,
      submittedAt: user.request?.submittedAt ?? null
    },
    sessionState: findSession(db, user.waId)?.state ?? null
  };
}

router.get('/', (req, res) => {
  res.redirect('/admin/estados');
});

router.get('/estados', (req, res) => {
  res.sendFile(ADMIN_PAGE_FILE);
});

router.get('/api/estados', requireAdmin, (req, res) => {
  const db = readDatabase();
  const users = db.users
    .filter((user) => user?.request && typeof user.request === 'object')
    .map((user) => serializeUser(db, user))
    .sort((a, b) => {
      const byName = String(a.name ?? '').localeCompare(String(b.name ?? ''), 'es');
      return byName || a.waId.localeCompare(b.waId);
    });

  res.json({ statuses: REQUEST_STATUSES, users });
});

router.patch('/api/estados/:waId', requireAdmin, async (req, res) => {
  const status = typeof req.body?.status === 'string' ? req.body.status.trim() : '';
  if (!isValidRequestStatus(status)) {
    return res.status(400).json({
      error: 'Estado de solicitud inválido.',
      allowed: REQUEST_STATUSES.map(({ id }) => id)
    });
  }

  const normalized = normalizeWaId(req.params.waId);
  if (!normalized) {
    return res.status(400).json({ error: 'Número de usuario inválido.' });
  }

  try {
    let outcome = null;
    updateDatabase((db) => {
      const user = db.users.find((item) => normalizeWaId(item.waId) === normalized);
      if (!user) {
        outcome = { httpStatus: 404, error: 'Usuario no encontrado.' };
        return;
      }
      if (!user.request || typeof user.request !== 'object') {
        outcome = { httpStatus: 400, error: 'El usuario no tiene una solicitud registrada.' };
        return;
      }

      const changed = user.request.status !== status;
      user.request.status = status;

      const session = findSession(db, user.waId);
      if (session?.data && session.data.requestId === user.request.id) {
        session.data.requestStatus = status;
      }

      outcome = { ok: true, changed, user: serializeUser(db, user) };
    });

    if (!outcome?.ok) {
      return res
        .status(outcome?.httpStatus ?? 500)
        .json({ error: outcome?.error ?? 'Error interno.' });
    }

    if (!outcome.changed) {
      return res.json({
        ok: true,
        changed: false,
        messageSent: false,
        user: outcome.user,
        message: `El estado ya era «${REQUEST_STATUS_LABELS[status]}». No se envió ningún mensaje.`
      });
    }

    let messageSent = false;
    try {
      const notification = buildRequestStatusMessage(outcome.user, status);
      if (!notification) throw new Error('No hay mensaje configurado para este estado.');
      await sendTextMessage(outcome.user.waId, notification);
      messageSent = true;
    } catch (error) {
      console.error('[admin] Failed to send request status WhatsApp message', {
        waId: outcome.user.waId,
        status,
        message: redactString(error instanceof Error ? error.message : String(error))
      });
    }

    return res.json({
      ok: true,
      changed: true,
      messageSent,
      user: outcome.user,
      message: messageSent
        ? `Estado actualizado a «${REQUEST_STATUS_LABELS[status]}». Se envió un mensaje de WhatsApp al usuario.`
        : `Estado actualizado a «${REQUEST_STATUS_LABELS[status]}», pero no se pudo enviar el mensaje de WhatsApp al usuario.`,
      warning: messageSent
        ? undefined
        : 'Revisa la conexión o el token de WhatsApp en el servidor.'
    });
  } catch (error) {
    console.error('[admin] Request status update failed', {
      message: redactString(error instanceof Error ? error.message : String(error))
    });
    return res.status(500).json({ error: 'No se pudo actualizar el estado de la solicitud.' });
  }
});

export default router;
