import {
  sendTextMessage,
  sendInteractiveButtons
} from '../services/whatsapp.js';
import { STATES, USER_SOURCE_OPTIONS } from './flowConfig.js';
import {
  getSession,
  setSession,
  updateSession,
  clearSession
} from '../store/sessionStore.js';
import {
  findPatientsByPhone,
  findB2BWaitlistByPhone
} from '../store/mockHub.js';
import { sendProcessSelector, resolveProcessChoice } from './processSelector.js';
import { enterPatientMenu } from './patientFlow.js';
import {
  startProcessFlow,
  startCompanyValidationHandoff
} from './processFlow.js';
import { readChoice } from './interaction.js';
import { normalize } from '../utils/messageText.js';

export async function sendUserSourcePrompt(from) {
  await sendInteractiveButtons(
    from,
    '¡Hola! Qué gusto que escribas a Mindora. Para orientarte de la mejor manera, ' +
      '¿vienes por parte de una empresa (convenio) o por cuenta propia?',
    USER_SOURCE_OPTIONS.map(({ id, title }) => ({ id, title })),
    { header: 'Mindora', footer: 'Atención administrativa, no clínica' }
  );
}

export async function routeStart(from, { text = '' } = {}) {
  const activePatients = findPatientsByPhone(from).filter(
    (patient) => patient.estado_proceso === 'activo'
  );

  if (activePatients.length >= 2) {
    await sendProcessSelector(from, activePatients);
    return;
  }

  if (activePatients.length === 1) {
    const patient = activePatients[0];
    setSession(from, {
      state: STATES.PATIENT_MENU,
      data: {
        flowType: 'FLOW_1_PATIENT',
        activePatientId: patient.id,
        tipoProceso: patient.tipo_paciente
      }
    });
    await enterPatientMenu(from, patient);
    return;
  }

  const waitlistEntry = findB2BWaitlistByPhone(from);
  if (waitlistEntry) {
    await startProcessFlow(from, {
      tipoProceso: 'colaborador',
      nombre: waitlistEntry.nombre_completo ?? null,
      empresa: waitlistEntry.empresa ?? null,
      companyId: waitlistEntry.company_id ?? null,
      source: 'b2b_waitlist'
    });
    return;
  }

  const normalizedText = normalize(text);
  if (/\b(particular|cuenta propia)\b/.test(normalizedText)) {
    await startProcessFlow(from, {
      tipoProceso: 'particular',
      source: 'self_web'
    });
    return;
  }

  if (/\b(empresa|convenio|colaborador)\b/.test(normalizedText)) {
    await startCompanyValidationHandoff(from);
    return;
  }

  setSession(from, {
    state: STATES.ASK_USER_SOURCE,
    data: { flowType: 'NEW_USER' }
  });
  await sendUserSourcePrompt(from);
}

export async function handleAskUserSource(from, message, session) {
  const choice = await readChoice(from, message, USER_SOURCE_OPTIONS, () =>
    sendUserSourcePrompt(from)
  );
  if (!choice) return;

  if (choice.id === 'source_company') {
    await startCompanyValidationHandoff(from);
    return;
  }

  await startProcessFlow(from, {
    tipoProceso: 'particular',
    source: 'self'
  });
}

export async function handleProcessSelection(from, message, session) {
  const ids = Array.isArray(session.data?.processIds) ? session.data.processIds : [];
  const activePatients = findPatientsByPhone(from).filter(
    (patient) => patient.estado_proceso === 'activo' && ids.includes(patient.id)
  );

  if (activePatients.length === 0) {
    clearSession(from);
    await routeStart(from);
    return;
  }

  const selected = resolveProcessChoice(message, activePatients);
  if (!selected) {
    await sendTextMessage(from, 'Elige uno de los procesos de la lista para continuar.');
    await sendProcessSelector(from, activePatients);
    return;
  }

  const current = getSession(from);
  updateSession(from, {
    state: STATES.PATIENT_MENU,
    data: {
      ...(current?.data ?? {}),
      activePatientId: selected.id,
      tipoProceso: selected.tipo_paciente
    }
  });
  await enterPatientMenu(from, selected);
}
