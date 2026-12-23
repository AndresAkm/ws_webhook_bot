import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import { config } from '../config/env.js';
import { sendTemplateMessage, sendTextMessage } from '../services/whatsapp.js';
import {
  ensureB2BWaitlistEntry,
  findB2BWaitlistByPhone,
  findPatientsByPhone
} from '../store/mockHub.js';
import { consumeFormToken } from '../store/formTokenStore.js';
import {
  getSession,
  setSession
} from '../store/sessionStore.js';
import { STATES } from '../handlers/flowConfig.js';
import { redactString } from '../utils/redact.js';

const router = express.Router();

function normalizePhone(value) {
  return String(value ?? '').replace(/\D/g, '');
}

function isAuthorized(req) {
  if (!config.internalApiToken) return true;

  const supplied = Buffer.from(req.get('x-internal-token') ?? '', 'utf8');
  const expected = Buffer.from(config.internalApiToken, 'utf8');
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function requireInternal(req, res, next) {
  if (isAuthorized(req)) return next();
  return res.status(403).json({ error: 'Token interno inválido.' });
}

// POST /api/internal/b2b-trigger
// Simula el registro de un paciente por parte de una empresa y envía la
// plantilla Utility aprobada por Meta (sin ventana de 24h abierta).
router.post('/b2b-trigger', requireInternal, async (req, res) => {
  const body = req.body ?? {};
  const telefono = normalizePhone(body.telefono ?? body.waId ?? body.phone);
  const nombre = typeof body.nombre_completo === 'string' ? body.nombre_completo.trim() : null;
  const empresa = typeof body.empresa === 'string' ? body.empresa.trim() : null;
  const companyId = typeof body.company_id === 'string' ? body.company_id.trim() : null;

  if (!/^\d{10,15}$/.test(telefono)) {
    return res.status(400).json({ error: 'telefono inválido (10 a 15 dígitos).' });
  }

  ensureB2BWaitlistEntry({
    telefono,
    nombre_completo: nombre,
    empresa,
    company_id: companyId,
    correo: typeof body.correo === 'string' ? body.correo.trim() : null
  });

  const templateName = config.whatsappTemplateB2bInit;

  try {
    const result = await sendTemplateMessage(
      telefono,
      templateName,
      config.whatsappTemplateLang,
      [nombre ?? 'hola', empresa ?? 'tu empresa']
    );
    return res.json({
      ok: true,
      sent: true,
      template: templateName,
      messageId: result?.messages?.[0]?.id ?? null
    });
  } catch (error) {
    // Fallback: if the template is not approved yet in Meta, keep a log for
    // operations instead of crashing the internal integration.
    console.warn('[internal] No se pudo enviar la plantilla B2B; fallback registrado', {
      template: templateName,
      waId: telefono,
      code: error?.code,
      message: redactString(error?.message ?? String(error))
    });
    console.log(
      `[internal] FALLBACK B2B INIT -> ${telefono}: plantilla "${templateName}" no disponible/aprobada en Meta.`
    );
    return res.status(202).json({
      ok: true,
      sent: false,
      template: templateName,
      fallbackLogged: true,
      warning:
        'La plantilla no está aprobada o el envío falló. Se registró el fallback en logs para operación.'
    });
  }
});

// POST /api/internal/form-completed
// El backend privado de la web notifica que el usuario terminó el formulario.
// Solo recibe el token de un solo uso; NUNCA recibe ni registra respuestas clínicas.
router.post('/form-completed', requireInternal, async (req, res) => {
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  if (!token) {
    return res.status(400).json({ error: 'token requerido.' });
  }

  const outcome = consumeFormToken(token);

  if (outcome.status === 'not_found') {
    return res.status(404).json({ error: 'Token no encontrado.' });
  }
  if (outcome.status === 'used') {
    return res.status(409).json({ error: 'Token ya utilizado.' });
  }
  if (outcome.status === 'expired') {
    return res.status(410).json({ error: 'Token expirado.' });
  }

  const record = outcome.record;
  const mostRecentPatient = findPatientsByPhone(record.waId)[0] ?? null;
  const waitlist = findB2BWaitlistByPhone(record.waId);
  const nombre =
    record.nombre ||
    mostRecentPatient?.nombre_completo ||
    waitlist?.nombre_completo ||
    null;

  const currentSession = getSession(record.waId);
  setSession(record.waId, {
    state: STATES.WAITING_DAVID_MATCH,
    data: {
      ...(currentSession?.data ?? {}),
      activePatientId:
        record.patientId ?? currentSession?.data?.activePatientId ?? null,
      tipoProceso: record.tipoProceso,
      formCompletedAt: new Date().toISOString()
    }
  });

  const greeting = nombre ? `¡Gracias, ${nombre}!` : '¡Gracias!';
  const confirmation =
    `${greeting} Ya recibimos tu formulario. ` +
    'Estamos confirmando el terapeuta ideal para ti y te escribo por aquí apenas esté listo.';

  let messageSent = false;
  try {
    await sendTextMessage(record.waId, confirmation);
    messageSent = true;
  } catch (error) {
    console.error('[internal] No se pudo enviar confirmación de formulario', {
      waId: record.waId,
      message: redactString(error?.message ?? String(error)),
      code: error?.code,
      status: error?.status
    });
  }

  // Notificación simulada a David Velásquez (sin respuestas clínicas).
  console.log('[david] Formulario completado; notificación simulada para David Velásquez', {
    waId: record.waId,
    tipoProceso: record.tipoProceso,
    patientId: record.patientId ?? null,
    formTokenUsedAt: new Date().toISOString()
  });

  return res.json({
    ok: true,
    waId: record.waId,
    tipoProceso: record.tipoProceso,
    patientId: record.patientId ?? null,
    messageSent,
    notification: 'David Velásquez notificado (simulado)'
  });
});

export default router;
