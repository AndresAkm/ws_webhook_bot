import { sendInteractiveList } from '../services/whatsapp.js';
import { STATES } from './flowConfig.js';
import { getSession, setSession } from '../store/sessionStore.js';
import { getPatientCupoStatus } from '../store/mockHub.js';
import { getInteractiveReply } from '../utils/messageText.js';

const MAX_TITLE = 24;
const MAX_DESCRIPTION = 72;

function clip(value, max) {
  const text = String(value ?? '').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function getProcessTitle(patient) {
  if (patient.tipo_paciente === 'colaborador') {
    return clip(`Convenio ${patient.empresa ?? patient.company_id ?? ''}`.trim(), MAX_TITLE);
  }
  return 'Proceso particular';
}

export function getProcessDescription(patient) {
  const cupo = getPatientCupoStatus(patient.id);
  const restantes = cupo ? cupo.restantes : 0;
  if (patient.tipo_paciente === 'colaborador') {
    return clip(`Colaborador · cupo restante: ${restantes}`, MAX_DESCRIPTION);
  }
  return clip(`Particular · pago por sesión · cupo: ${restantes}`, MAX_DESCRIPTION);
}

function buildProcessOptions(patients) {
  return patients.map((patient) => ({
    id: `select_${patient.id}`,
    title: getProcessTitle(patient),
    description: getProcessDescription(patient)
  }));
}

export async function sendProcessSelector(from, patients, { prefix = '' } = {}) {
  const options = buildProcessOptions(patients);
  const current = getSession(from);

  setSession(from, {
    state: STATES.ASK_PROCESS_SELECT,
    data: {
      ...(current?.data ?? {}),
      processIds: patients.map((patient) => patient.id)
    }
  });

  await sendInteractiveList({
    to: from,
    bodyText:
      `${prefix}Tienes más de un proceso activo con Mindora. ` +
      '¿Sobre cuál de ellos quieres continuar?',
    buttonText: 'Elegir proceso',
    header: 'Tus procesos',
    footer: 'Mindora - Atención administrativa',
    sections: [
      {
        title: 'Procesos activos',
        rows: options
      }
    ]
  });

  return options;
}

export function resolveProcessChoice(message, patients) {
  const reply = getInteractiveReply(message);
  if (!reply) return null;

  const selectedId = String(reply.id ?? '').replace(/^select_/, '');
  return patients.find((patient) => patient.id === selectedId) ?? null;
}
