import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import { config } from '../config/env.js';
import {
  parseB2BPatientInput,
  registerAndNotifyB2BPatient,
  validateB2BPhone
} from '../services/b2bRegistration.js';
import { completeFormAndNotify } from '../services/formCompletion.js';

const router = express.Router();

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
  const input = parseB2BPatientInput(req.body ?? {});

  if (!validateB2BPhone(input.telefono)) {
    return res.status(400).json({ error: 'telefono inválido (10 a 15 dígitos).' });
  }

  const result = await registerAndNotifyB2BPatient(input);
  return res.status(result.sent ? 200 : 202).json(result);
});

// POST /api/internal/form-completed
// El backend privado de la web notifica que el usuario terminó el formulario.
// Solo recibe el token de un solo uso; NUNCA recibe ni registra respuestas clínicas.
router.post('/form-completed', requireInternal, async (req, res) => {
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  if (!token) {
    return res.status(400).json({ error: 'token requerido.' });
  }

  const result = await completeFormAndNotify(token);

  if (result.status === 'not_found') {
    return res.status(404).json({ error: 'Token no encontrado.' });
  }
  if (result.status === 'used') {
    return res.status(409).json({ error: 'Token ya utilizado.' });
  }
  if (result.status === 'expired') {
    return res.status(410).json({ error: 'Token expirado.' });
  }

  return res.json({
    ok: true,
    waId: result.waId,
    tipoProceso: result.tipoProceso,
    patientId: result.patientId,
    messageSent: result.messageSent,
    notification: result.notification
  });
});

export default router;
