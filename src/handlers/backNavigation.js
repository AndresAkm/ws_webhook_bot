import { sendTextMessage } from '../services/whatsapp.js';
import { STATES } from './flowConfig.js';
import { getSession, clearSession, updateSession } from '../store/sessionStore.js';
import { findPatientById } from '../store/mockHub.js';
import { enterPatientMenu, resumePatientState, PATIENT_STATES } from './patientFlow.js';
import { resumeProcessState, PROCESS_STATES } from './processFlow.js';
import { routeStart, sendUserSourcePrompt } from './startRouter.js';

const CRISIS_HOLDING_TEXT =
  'Estamos contigo. Un miembro del equipo de Mindora fue alertado y te contactará lo antes posible. ' +
  'Si estás en peligro inmediato, llama ahora al 123 o a la Línea 106 de atención en salud mental. ' +
  'Si deseas iniciar de nuevo la conversación, escribe *REINICIAR*.';

export async function sendResumePrompt(from, session) {
  if (!session?.state) {
    await routeStart(from);
    return;
  }

  if (session.state === STATES.CRISIS_ESCALATED) {
    await sendTextMessage(from, CRISIS_HOLDING_TEXT);
    return;
  }

  if (session.state === STATES.ASK_USER_SOURCE) {
    await sendUserSourcePrompt(from);
    return;
  }

  if (session.state === STATES.HUMAN_HANDOFF) {
    await sendTextMessage(
      from,
      'Un miembro del equipo de Mindora te atenderá por este chat lo antes posible. No necesitas escribir más por ahora.'
    );
    return;
  }

  if (session.state === STATES.WAITING_DAVID_MATCH) {
    await sendTextMessage(
      from,
      'Ya recibimos tu formulario. Estamos confirmando el terapeuta ideal para ti y te escribiremos por aquí apenas esté listo.'
    );
    return;
  }

  if (PATIENT_STATES.has(session.state)) {
    const resumed = await resumePatientState(from, session);
    if (resumed) return;
  }

  if (PROCESS_STATES.has(session.state)) {
    await resumeProcessState(from, session);
    return;
  }

  await routeStart(from);
}

export async function goBack(from) {
  const session = getSession(from);

  if (!session) {
    await sendTextMessage(
      from,
      'Aún no tenemos un paso anterior para mostrarte. Te comparto el inicio.'
    );
    await routeStart(from);
    return;
  }

  if (session.state === STATES.CRISIS_ESCALATED) {
    await sendTextMessage(from, CRISIS_HOLDING_TEXT);
    return;
  }

  if (session.state === STATES.HUMAN_HANDOFF) {
    await sendTextMessage(
      from,
      'Un miembro del equipo de Mindora te atenderá por este chat lo antes posible.'
    );
    return;
  }

  if (session.data?.activePatientId) {
    const patient = findPatientById(session.data.activePatientId);
    if (patient) {
      await enterPatientMenu(from, patient);
      return;
    }
  }

  if (session.state === STATES.ASK_PROCESS_SELECT) {
    clearSession(from);
    await routeStart(from);
    return;
  }

  if (session.state === STATES.PATIENT_PAYMENT_MENU) {
    const patient = findPatientById(session.data?.activePatientId);
    if (patient) {
      await enterPatientMenu(from, patient);
      return;
    }
  }

  if (session.state === STATES.ASK_PROCESS_THERAPY) {
    updateSession(from, { state: STATES.ASK_PROCESS_NAME });
    await resumeProcessState(from, { ...session, state: STATES.ASK_PROCESS_NAME });
    return;
  }

  if (session.state === STATES.CONFIRM_FORM_DATA) {
    updateSession(from, {
      state: STATES.ASK_PROCESS_THERAPY,
      data: { ...(session.data ?? {}), terapia: null, terapiaId: null }
    });
    await resumeProcessState(from, { ...session, state: STATES.ASK_PROCESS_THERAPY });
    return;
  }

  if (session.state === STATES.WEB_FORM_PENDING) {
    updateSession(from, { state: STATES.CONFIRM_FORM_DATA });
    await resumeProcessState(from, { ...session, state: STATES.CONFIRM_FORM_DATA });
    return;
  }

  clearSession(from);
  await routeStart(from);
}
