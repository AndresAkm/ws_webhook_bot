import express from 'express';
import { peekFormToken } from '../store/formTokenStore.js';
import { upsertPrivateFormSubmission } from '../store/privateFormStore.js';
import {
  datosDeLabel,
  isMinorTherapy,
  validatePersonalData
} from '../forms/personalDataSchema.js';
import { scoreMatchFocus, validateMatchForm } from '../forms/matchFormSchema.js';
import { completeFormAndNotify } from '../services/formCompletion.js';
import { redactString } from '../utils/redact.js';

const router = express.Router();

const TOKEN_ERRORS = Object.freeze({
  not_found: { status: 404, error: 'Token no encontrado.' },
  used: { status: 409, error: 'Token ya utilizado.' },
  expired: { status: 410, error: 'Token expirado.' }
});

function tokenErrorResponse(res, status) {
  const descriptor = TOKEN_ERRORS[status] ?? { status: 400, error: 'Token inválido.' };
  return res.status(descriptor.status).json({ error: descriptor.error, status });
}

// GET /api/forms/context?token=...
// Lets the web page validate the one-time token on load and prefill safe data.
router.get('/context', (req, res) => {
  const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  if (!token) return res.status(400).json({ error: 'token requerido.' });

  const outcome = peekFormToken(token);
  if (outcome.status !== 'ok') return tokenErrorResponse(res, outcome.status);

  const record = outcome.record;
  const esNinosAdolescentes = isMinorTherapy(record.terapiaId, record.terapia);

  return res.json({
    valid: true,
    expiresAt: record.expiresAt,
    nombre: record.nombre,
    tipoProceso: record.tipoProceso,
    empresa: record.empresa,
    terapia: record.terapia,
    terapiaId: record.terapiaId,
    celular: record.waId,
    esNinosAdolescentes,
    datosDe: datosDeLabel(esNinosAdolescentes)
  });
});

// POST /api/forms/submit
// Mock del backend privado de la web: valida datos personales + cuestionario
// de match, guarda las respuestas en el store privado (fuera de logs/sesiones
// de WhatsApp) y avisa al bot con el token de un solo uso.
router.post('/submit', async (req, res) => {
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  if (!token) return res.status(400).json({ error: 'token requerido.' });

  const outcome = peekFormToken(token);
  if (outcome.status !== 'ok') return tokenErrorResponse(res, outcome.status);

  const record = outcome.record;
  const esNinosAdolescentes = isMinorTherapy(record.terapiaId, record.terapia);

  const personalResult = validatePersonalData(req.body?.personal, {
    requireAdult: esNinosAdolescentes
  });
  const matchResult = validateMatchForm(req.body?.match ?? {});
  const errors = { ...personalResult.errors, ...matchResult.errors };

  if (!personalResult.valid || !matchResult.valid) {
    return res.status(400).json({
      error: 'Revisa los campos marcados antes de enviar.',
      errors
    });
  }

  const focusScore = scoreMatchFocus(req.body.match);

  try {
    upsertPrivateFormSubmission({
      token,
      waId: record.waId,
      tipoProceso: record.tipoProceso,
      patientId: record.patientId ?? null,
      nombre: personalResult.data.nombre_completo,
      empresa: record.empresa ?? null,
      terapia: record.terapia ?? null,
      terapiaId: record.terapiaId ?? null,
      esNinosAdolescentes,
      datosDe: datosDeLabel(esNinosAdolescentes),
      personal: personalResult.data,
      match: req.body.match,
      focusScore,
      submittedAt: new Date().toISOString()
    });

    const result = await completeFormAndNotify(token);
    if (result.status !== 'ok') return tokenErrorResponse(res, result.status);

    return res.json({
      ok: true,
      waId: result.waId,
      tipoProceso: result.tipoProceso,
      patientId: result.patientId,
      messageSent: result.messageSent,
      notification: result.notification
    });
  } catch (error) {
    console.error('[forms] No se pudo procesar el formulario privado', {
      message: redactString(error?.message ?? String(error))
    });
    return res.status(500).json({ error: 'No se pudo procesar el formulario. Inténtalo de nuevo.' });
  }
});

export default router;
