import { config } from '../config/env.js';
import {
  sendTextMessage,
  sendInteractiveButtons,
  sendInteractiveList
} from '../services/whatsapp.js';
import {
  STATES,
  CONTINUE_PARTICULAR_OPTIONS,
  PAYMENT_METHOD_OPTIONS
} from './flowConfig.js';
import {
  getSession,
  updateSession,
  clearSession
} from '../store/sessionStore.js';
import {
  findPatientById,
  findPatientsByPhone,
  getPatientCupoStatus,
  createParticularProcess
} from '../store/mockHub.js';
import { readChoice } from './interaction.js';
import { sendProcessSelector } from './processSelector.js';

export const PATIENT_STATES = new Set([
  STATES.PATIENT_MENU,
  STATES.ASK_CONTINUE_PARTICULAR,
  STATES.AWAITING_SCHEDULE_REQUEST,
  STATES.PATIENT_PAYMENT_MENU
]);

const MAX_ROW_TITLE = 24;

function formatCOP(amount) {
  const numeric = Number(amount);
  return Number.isFinite(numeric) ? `$${numeric.toLocaleString('es-CO')}` : '-';
}

function getPatientMenuOptions(patient, activeCount) {
  const options = [
    { id: 'patient_cupo', title: 'Ver saldo / Agendar' },
    { id: 'patient_reschedule', title: 'Reprogramar/Cancelar' }
  ];

  if (patient.tipo_paciente === 'particular') {
    options.push({ id: 'patient_pay', title: 'Pagar cita' });
  }
  if (activeCount > 1) {
    options.push({ id: 'patient_switch', title: 'Cambiar proceso' });
  }

  options.push({ id: 'human_handoff', title: 'Hablar con persona' });
  return options.map((option) => ({
    ...option,
    title: option.title.slice(0, MAX_ROW_TITLE)
  }));
}

function patientProcessLabel(patient) {
  if (patient.tipo_paciente === 'colaborador') {
    return `Convenio empresarial (${patient.empresa ?? patient.company_id ?? 'empresa'})`;
  }
  return 'Proceso particular';
}

export async function enterPatientMenu(from, patient, { prefix = '' } = {}) {
  const current = getSession(from);
  const phonePatients = findPatientsByPhone(from).filter(
    (item) => item.estado_proceso === 'activo'
  );
  const options = getPatientMenuOptions(patient, phonePatients.length);

  updateSession(from, {
    state: STATES.PATIENT_MENU,
    data: {
      ...(current?.data ?? {}),
      flowType: 'FLOW_1_PATIENT',
      activePatientId: patient.id,
      tipoProceso: patient.tipo_paciente
    }
  });

  const greeting = patient.nombre_completo ? `Hola, ${patient.nombre_completo}.` : 'Hola.';
  const body =
    `${prefix}${greeting}\n\n` +
    `Proceso activo: *${patientProcessLabel(patient)}*.\n` +
    '¿Qué te gustaría hacer?';

  await sendInteractiveList({
    to: from,
    bodyText: body,
    buttonText: 'Elegir opción',
    header: 'Menú de paciente',
    footer: 'Mindora - Atención administrativa',
    sections: [
      {
        title: 'Opciones disponibles',
        rows: options
      }
    ]
  });
}

async function sendPaymentMenu(from, patient) {
  const base = Number(patient.valor_cita) || 150000;
  const wompiTotal = base + config.wompiFeeCop;

  updateSession(from, { state: STATES.PATIENT_PAYMENT_MENU });

  await sendInteractiveList({
    to: from,
    bodyText:
      'Elige cómo quieres pagar tu cita particular. Los totales ya están calculados:',
    buttonText: 'Ver pagos',
    header: 'Pagar cita',
    footer: 'Mindora - Pago seguro',
    sections: [
      {
        title: 'Métodos de pago',
        rows: [
          {
            id: 'pay_bre_b',
            title: 'Llave Bre-B',
            description: `Total: ${formatCOP(base)} COP`
          },
          {
            id: 'pay_transfer',
            title: 'Transferencia',
            description: `Total: ${formatCOP(base)} COP · datos de pago`
          },
          {
            id: 'pay_wompi',
            title: 'Wompi',
            description: `Total: ${formatCOP(wompiTotal)} COP (incluye $6.500)`
          }
        ]
      }
    ]
  });
}

function buildCupoSummary(patient, status) {
  return [
    '*Tu saldo de sesiones*',
    `- Proceso: ${patientProcessLabel(patient)}`,
    `- Tipo: ${status.tipo}`,
    `- Cupo total del periodo: ${status.cupo_total}`,
    `- Ejecutadas en el periodo: ${status.ejecutadas_periodo}`,
    `- Ejecutadas en total: ${status.ejecutadas_total}`,
    `- Restantes: ${status.restantes}`,
    `- Excedente: ${status.excedente}`,
    `- Periodo: ${status.periodo_label}`,
    `- Fuente: ${status.fuente}`
  ].join('\n');
}

async function handleCupo(from, patient) {
  const status = getPatientCupoStatus(patient.id);
  if (!status) {
    await sendTextMessage(from, 'No pudimos consultar tu saldo en este momento. Inténtalo de nuevo.');
    await enterPatientMenu(from, patient);
    return;
  }

  const summary = buildCupoSummary(patient, status);

  if (patient.tipo_paciente === 'colaborador' && status.restantes === 0) {
    await sendTextMessage(
      from,
      `${summary}\n\n` +
        'No tienes cupos disponibles con tu convenio para este periodo, así que no podemos agendar por convenio. ' +
        'Puedes continuar como particular y pagar tu sesión por tu cuenta.'
    );
    updateSession(from, { state: STATES.ASK_CONTINUE_PARTICULAR });
    await sendInteractiveButtons(
      from,
      '¿Quieres continuar como particular?',
      CONTINUE_PARTICULAR_OPTIONS.map(({ id, title }) => ({ id, title })),
      { header: 'Cupo agotado', footer: 'Mindora' }
    );
    return;
  }

  if (patient.tipo_paciente === 'particular') {
    await sendTextMessage(
      from,
      `${summary}\n\nTu proceso es particular y se paga por sesión, así que puedes agendar sin depender de cupo de convenio.`
    );
  } else {
    await sendTextMessage(
      from,
      `${summary}\n\nTienes cupo disponible en tu convenio. ` +
        'Cuéntame tu preferencia de día y hora para tu cita (por ejemplo: martes en la tarde).'
    );
  }

  updateSession(from, { state: STATES.AWAITING_SCHEDULE_REQUEST });
}

async function handleContinueParticular(from, message, session, currentPatient) {
  const choice = await readChoice(from, message, CONTINUE_PARTICULAR_OPTIONS, async () => {
    await sendInteractiveButtons(
      from,
      '¿Quieres continuar como particular?',
      CONTINUE_PARTICULAR_OPTIONS.map(({ id, title }) => ({ id, title })),
      { header: 'Cupo agotado', footer: 'Mindora' }
    );
  });
  if (!choice) return;

  if (choice.id === 'back') {
    await enterPatientMenu(from, currentPatient);
    return;
  }

  const existingParticular = findPatientsByPhone(from).find(
    (item) => item.estado_proceso === 'activo' && item.tipo_paciente === 'particular'
  );

  const particular =
    existingParticular ??
    createParticularProcess({
      telefono: from,
      nombre_completo: currentPatient?.nombre_completo,
      tipo_terapia: currentPatient?.tipo_terapia,
      modalidad: currentPatient?.modalidad
    });

  if (!particular) {
    await sendTextMessage(from, 'No pudimos crear tu proceso particular en este momento. Inténtalo de nuevo.');
    await enterPatientMenu(from, currentPatient);
    return;
  }

  console.log('[patient] Particular process selected', {
    waId: from,
    patientId: particular.id,
    created: !existingParticular
  });

  updateSession(from, {
    state: STATES.PATIENT_MENU,
    data: {
      ...(session.data ?? {}),
      activePatientId: particular.id,
      tipoProceso: 'particular'
    }
  });

  await enterPatientMenu(from, particular, {
    prefix:
      'Listo, continuamos con tu proceso particular. Desde aquí puedes pagar tu cita o revisar la disponibilidad.\n\n'
  });
}

async function handleSchedulePreference(from, message, patient) {
  if (message?.type !== 'text') {
    await sendTextMessage(
      from,
      'Cuando puedas, respóndeme con un mensaje de texto con tu preferencia de día y hora.'
    );
    return;
  }

  const answer = String(message.text?.body ?? '').trim();
  if (!answer) {
    await sendTextMessage(from, 'Cuéntame tu preferencia de día y hora para tu cita.');
    return;
  }

  updateSession(from, {
    data: {
      ...(getSession(from)?.data ?? {}),
      scheduleRequestedAt: new Date().toISOString()
    }
  });
  console.log('[patient] Schedule preference registered', { waId: from, patientId: patient.id });

  await sendTextMessage(
    from,
    '¡Gracias! Registramos tu preferencia de horario. El equipo de Mindora te confirmará la cita por este medio.'
  );
  await enterPatientMenu(from, patient, { prefix: '¿Quieres hacer algo más?\n\n' });
}

async function handlePaymentChoice(from, message, patient) {
  const choice = await readChoice(from, message, PAYMENT_METHOD_OPTIONS, () =>
    sendPaymentMenu(from, patient)
  );
  if (!choice) return;

  const base = Number(patient.valor_cita) || 150000;
  const wompiTotal = base + config.wompiFeeCop;

  if (choice.id === 'pay_bre_b') {
    await sendTextMessage(
      from,
      `*Pago con Llave Bre-B*\n\n` +
        `Total a pagar: ${formatCOP(base)} COP\n` +
        `Llave Bre-B: ${config.breBKey}\n\n` +
        'Cuando completes el pago, envía por este chat la imagen o PDF del comprobante.'
    );
  } else if (choice.id === 'pay_transfer') {
    await sendTextMessage(
      from,
      `*Transferencia bancaria*\n\n` +
        `Total a transferir: ${formatCOP(base)} COP\n` +
        `Datos de transferencia: ${config.webTransferPageUrl}\n\n` +
        'Cuando completes la transferencia, envía por este chat la imagen o PDF del comprobante.'
    );
  } else if (choice.id === 'pay_wompi') {
    await sendTextMessage(
      from,
      `*Pago con Wompi*\n\n` +
        `Total a pagar: ${formatCOP(wompiTotal)} COP\n` +
        `Incluye recargo Wompi de ${formatCOP(config.wompiFeeCop)} COP.\n` +
        `Enlace de pago: ${config.wompiPaymentLink}\n\n` +
        'Cuando completes el pago, envía por este chat la imagen o PDF del comprobante.'
    );
  }

  await enterPatientMenu(from, patient, { prefix: '¿Quieres hacer algo más?\n\n' });
}

export async function handlePatientFlow(from, message, session, text) {
  const patient = findPatientById(session.data?.activePatientId);
  if (!patient) {
    clearSession(from);
    await sendTextMessage(
      from,
      'No encontramos tu proceso activo. Escribe *MENU* para volver a iniciar.'
    );
    return;
  }

  switch (session.state) {
    case STATES.PATIENT_MENU: {
      const activeCount = findPatientsByPhone(from).filter(
        (item) => item.estado_proceso === 'activo'
      ).length;
      const options = getPatientMenuOptions(patient, activeCount);

      const choice = await readChoice(from, message, options, () =>
        enterPatientMenu(from, patient, { prefix: '' })
      );
      if (!choice) return;

      if (choice.id === 'patient_cupo') {
        await handleCupo(from, patient);
        return;
      }

      if (choice.id === 'patient_reschedule') {
        await sendTextMessage(
          from,
          'Puedes reprogramar o cancelar tu cita hasta 12 horas antes. ' +
            'Si cancelas con menos de 12 horas de anticipación, se cobrará el 50% del valor de la cita.'
        );
        await enterPatientMenu(from, patient, { prefix: '¿Quieres hacer algo más?\n\n' });
        return;
      }

      if (choice.id === 'patient_pay') {
        if (patient.tipo_paciente !== 'particular') {
          await sendTextMessage(
            from,
            'El pago en línea aplica solo para procesos particulares. Tu proceso actual es por convenio empresarial.'
          );
          await enterPatientMenu(from, patient, { prefix: '¿Quieres hacer algo más?\n\n' });
          return;
        }
        await sendPaymentMenu(from, patient);
        return;
      }

      if (choice.id === 'patient_switch') {
        const activePatients = findPatientsByPhone(from).filter(
          (item) => item.estado_proceso === 'activo'
        );
        await sendProcessSelector(from, activePatients);
        return;
      }

      return;
    }

    case STATES.ASK_CONTINUE_PARTICULAR: {
      await handleContinueParticular(from, message, session, patient);
      return;
    }

    case STATES.AWAITING_SCHEDULE_REQUEST: {
      await handleSchedulePreference(from, message, patient);
      return;
    }

    case STATES.PATIENT_PAYMENT_MENU: {
      await handlePaymentChoice(from, message, patient);
      return;
    }

    default:
      return;
  }
}

export async function resumePatientState(from, session) {
  const patient = findPatientById(session?.data?.activePatientId);
  if (!patient) return false;

  if (session.state === STATES.PATIENT_PAYMENT_MENU) {
    await sendPaymentMenu(from, patient);
    return true;
  }
  if (session.state === STATES.ASK_CONTINUE_PARTICULAR) {
    await sendInteractiveButtons(
      from,
      '¿Quieres continuar como particular?',
      CONTINUE_PARTICULAR_OPTIONS.map(({ id, title }) => ({ id, title })),
      { header: 'Cupo agotado', footer: 'Mindora' }
    );
    return true;
  }
  if (session.state === STATES.AWAITING_SCHEDULE_REQUEST) {
    await sendTextMessage(
      from,
      'Cuéntame tu preferencia de día y hora para tu cita (por ejemplo: martes en la tarde).'
    );
    return true;
  }

  await enterPatientMenu(from, patient);
  return true;
}
