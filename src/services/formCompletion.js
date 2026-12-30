import { sendTextMessage } from './whatsapp.js';
import { findB2BWaitlistByPhone, findPatientsByPhone } from '../store/mockHub.js';
import { consumeFormToken } from '../store/formTokenStore.js';
import { getSession, setSession } from '../store/sessionStore.js';
import { STATES } from '../handlers/flowConfig.js';
import { redactString } from '../utils/redact.js';

// Consumes the one-time token, moves the WhatsApp session to WAITING_DAVID_MATCH
// and notifies the user. Only receives the token: never clinical answers.
export async function completeFormAndNotify(rawToken) {
  const outcome = consumeFormToken(rawToken);

  if (outcome.status !== 'ok') {
    return { status: outcome.status };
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

  return {
    status: 'ok',
    waId: record.waId,
    tipoProceso: record.tipoProceso,
    patientId: record.patientId ?? null,
    messageSent,
    notification: 'David Velásquez notificado (simulado)'
  };
}
