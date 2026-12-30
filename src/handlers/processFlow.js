import { config } from '../config/env.js';
import {
  sendTextMessage,
  sendInteractiveButtons,
  sendInteractiveList,
  sendCtaUrlButton
} from '../services/whatsapp.js';
import {
  STATES,
  POLICY_OPTIONS,
  POLICY_TEXT,
  TERAPIA_OPTIONS
} from './flowConfig.js';
import {
  getSession,
  setSession,
  updateSession,
  clearSession,
  getPolicyAcceptedAt,
  markPolicyAccepted
} from '../store/sessionStore.js';
import { createFormToken } from '../store/formTokenStore.js';
import { isValidFullName } from '../utils/validators.js';
import { getOptionLabel, normalize } from '../utils/messageText.js';
import { readChoice, readText } from './interaction.js';

export const PROCESS_STATES = new Set([
  STATES.AWAITING_POLICY,
  STATES.ASK_PROCESS_NAME,
  STATES.ASK_PROCESS_THERAPY,
  STATES.CONFIRM_FORM_DATA,
  STATES.WEB_FORM_PENDING,
  STATES.OPERATION_HANDOFF
]);

const COMPANY_HANDOFF_OPTIONS = [
  { id: 'handoff_particular', title: 'Continuar particular' },
  { id: 'human_handoff', title: 'Hablar con persona' }
];

const FORM_CONFIRM_OPTIONS = [
  {
    id: 'confirm_form_data',
    title: 'Confirmar datos',
    label: 'Confirmar datos'
  },
  {
    id: 'change_therapy',
    title: 'Cambiar terapia',
    label: 'Cambiar terapia'
  }
];

async function sendPolicyPrompt(from) {
  await sendInteractiveButtons(
    from,
    POLICY_TEXT,
    POLICY_OPTIONS.map(({ id, title }) => ({ id, title })),
    { header: 'Autorización de datos', footer: 'Mindora - VELANJO S.A.S.' }
  );
}

async function sendNamePrompt(from) {
  await sendTextMessage(
    from,
    'Para continuar, escribe tu nombre completo (nombres y apellidos), solo letras y espacios.'
  );
}

async function sendTerapiaPrompt(from) {
  await sendInteractiveList({
    to: from,
    bodyText: '¿Qué tipo de terapia te gustaría recibir? Elige una opción de la lista.',
    buttonText: 'Elegir terapia',
    header: 'Tipo de terapia',
    sections: [
      {
        title: 'Terapias disponibles',
        rows: TERAPIA_OPTIONS.map(({ id, title }) => ({ id, title }))
      }
    ]
  });
}

function buildFormConfirmationText(data) {
  const name = data?.nombre ? `, ${data.nombre}` : '';
  const proceso =
    data?.tipoProceso === 'colaborador'
      ? `Convenio empresarial${data?.empresa ? ` (${data.empresa})` : ''}`
      : 'Particular';
  return (
    `Revisa tus datos${name} antes de continuar:\n\n` +
    `- Proceso: ${proceso}\n` +
    `- Tipo de terapia: ${data?.terapia ?? 'No indicada'}\n\n` +
    'Si todo está correcto, confirma para recibir el enlace del formulario privado de un solo uso.'
  );
}

async function sendFormConfirmationPrompt(from, data) {
  await sendInteractiveButtons(
    from,
    buildFormConfirmationText(data),
    FORM_CONFIRM_OPTIONS.map(({ id, title }) => ({ id, title })),
    { header: 'Confirmar datos', footer: 'Mindora - Datos protegidos' }
  );
}

async function continueAfterPolicy(from, data) {
  if (data.nombre) {
    updateSession(from, { state: STATES.ASK_PROCESS_THERAPY, data });
    await sendTerapiaPrompt(from);
    return;
  }

  updateSession(from, { state: STATES.ASK_PROCESS_NAME, data });
  await sendNamePrompt(from);
}

export async function startProcessFlow(
  from,
  { tipoProceso, nombre = null, empresa = null, companyId = null, patientId = null, source = null }
) {
  const baseData = {
    flowType: 'FORM_MATCH_WEB',
    tipoProceso,
    nombre,
    empresa,
    companyId,
    patientId,
    source
  };

  const acceptedAt = getPolicyAcceptedAt(from);
  if (acceptedAt) {
    setSession(from, {
      state: dataNextState(nombre),
      data: { ...baseData, politicaAceptadaEn: acceptedAt }
    });
    await sendTextMessage(
      from,
      'Ya contamos con tu autorización de tratamiento de datos personales (Ley 1581 de 2012). Continuemos.'
    );
    if (nombre) await sendTerapiaPrompt(from);
    else await sendNamePrompt(from);
    return;
  }

  setSession(from, { state: STATES.AWAITING_POLICY, data: baseData });

  const intro =
    tipoProceso === 'colaborador'
      ? `Tu proceso con *${empresa ?? 'tu empresa'}* está activo. Para continuar necesitamos tu autorización de tratamiento de datos personales (Ley 1581 de 2012).`
      : 'Vamos a iniciar tu proceso particular. Para continuar necesitamos tu autorización de tratamiento de datos personales (Ley 1581 de 2012).';

  await sendTextMessage(from, intro);
  await sendPolicyPrompt(from);
}

function dataNextState(nombre) {
  return nombre ? STATES.ASK_PROCESS_THERAPY : STATES.ASK_PROCESS_NAME;
}

async function sendCompanyHandoffPrompt(from) {
  await sendInteractiveButtons(
    from,
    'Todavía no encontramos tu empresa con un convenio activo en nuestra lista de espera. ' +
      'Ya pasamos tu caso al equipo de operación de Mindora, que te contactará por este medio para validar el convenio y acompañarte.\n\n' +
      'Si prefieres no esperar, puedes continuar por tu cuenta como particular.',
    COMPANY_HANDOFF_OPTIONS,
    { header: 'Convenio no encontrado', footer: 'Mindora - Atención administrativa' }
  );
}

export async function startCompanyValidationHandoff(from) {
  const current = getSession(from);
  setSession(from, {
    state: STATES.OPERATION_HANDOFF,
    data: {
      ...(current?.data ?? {}),
      flowType: 'FLOW_2_B2B_VALIDATION',
      source: 'company',
      handoff: 'OPERATIONS'
    }
  });
  await sendCompanyHandoffPrompt(from);
}

function buildFormUrl(token) {
  const url = new URL(config.webFormBaseUrl);
  url.searchParams.set('token', token);
  return url.toString();
}

async function sendFormLink(from, data) {
  const tokenRecord = createFormToken({
    waId: from,
    tipoProceso: data.tipoProceso,
    patientId: data.patientId ?? null,
    nombre: data.nombre ?? null,
    empresa: data.empresa ?? null,
    terapia: data.terapia ?? null,
    terapiaId: data.terapiaId ?? null
  });
  const url = buildFormUrl(tokenRecord.token);

  updateSession(from, {
    state: STATES.WEB_FORM_PENDING,
    data: {
      ...data,
      formTokenExpiresAt: tokenRecord.expiresAt
    }
  });

  const greeting = data.nombre ? `¡Gracias, ${data.nombre}!` : '¡Gracias!';
  const body =
    `${greeting} Los datos clínicos y de preferencias los vamos a recibir por un formulario privado y seguro. ` +
    'Es un enlace personal de un solo uso: complétalo cuando puedas.';

  try {
    await sendCtaUrlButton(from, body, url, {
      displayText: 'Completar formulario',
      header: 'Formulario privado',
      footer: 'Mindora - Datos protegidos (Ley 1581)'
    });
  } catch (error) {
    // Fallback inside the 24h user window if CTA URL is not available.
    // Never log the URL/token in this warning.
    console.warn('[process] CTA URL failed, sending plain text link instead', {
      waId: from,
      code: error?.code,
      status: error?.status
    });
    await sendTextMessage(from, `${body}\n\n${url}`);
  }
}

function resumeProcessPrompt(from, data) {
  switch (data?.state) {
    case STATES.AWAITING_POLICY:
      return sendPolicyPrompt(from);
    case STATES.ASK_PROCESS_NAME:
      return sendNamePrompt(from);
    case STATES.ASK_PROCESS_THERAPY:
      return sendTerapiaPrompt(from);
    case STATES.CONFIRM_FORM_DATA:
      return sendFormConfirmationPrompt(from, data?.data ?? {});
    case STATES.OPERATION_HANDOFF:
      return sendCompanyHandoffPrompt(from);
    case STATES.WEB_FORM_PENDING: {
      const name = data?.data?.nombre ? `, ${data.data.nombre}` : '';
      return sendTextMessage(
        from,
        `Ya te envié el formulario privado${name}. Complétalo desde el botón del mensaje anterior. ` +
          'Si necesitas un enlace nuevo, escribe *reenviar enlace*.'
      );
    }
    default:
      return sendTextMessage(from, 'Elige una opción para continuar.');
  }
}

export async function resumeProcessState(from, session) {
  const data = session?.data ?? {};
  if (session?.state === STATES.AWAITING_POLICY) return sendPolicyPrompt(from);
  if (session?.state === STATES.ASK_PROCESS_NAME) return sendNamePrompt(from);
  if (session?.state === STATES.ASK_PROCESS_THERAPY) return sendTerapiaPrompt(from);
  if (session?.state === STATES.WEB_FORM_PENDING) {
    // Re-issue a fresh one-time link for the user if they ask to resume.
    await sendFormLink(from, data);
    return;
  }
  return resumeProcessPrompt(from, session);
}

export async function handleProcessFlow(from, message, session, text) {
  switch (session.state) {
    case STATES.AWAITING_POLICY: {
      const choice = await readChoice(from, message, POLICY_OPTIONS, () => sendPolicyPrompt(from));
      if (!choice) return;

      if (choice.id === 'reject_policy') {
        clearSession(from);
        await sendTextMessage(
          from,
          'Entendido, gracias por tu tiempo. Si más adelante quieres iniciar un proceso, ' +
            'escríbeme *MENU* o *Solicito servicio*.'
        );
        return;
      }

      const acceptedAt = markPolicyAccepted(from);
      const nextData = { ...session.data, politicaAceptadaEn: acceptedAt };
      await continueAfterPolicy(from, nextData);
      return;
    }

    case STATES.ASK_PROCESS_NAME: {
      const answer = await readText(from, message, () => sendNamePrompt(from));
      if (answer === null) return;

      if (!isValidFullName(answer)) {
        await sendTextMessage(
          from,
          'El nombre no me quedó claro. Escríbelo con nombres y apellidos, solo letras y espacios (entre 4 y 80 caracteres).'
        );
        await sendNamePrompt(from);
        return;
      }

      const nombre = answer.normalize('NFC').replace(/\s+/g, ' ').trim();
      updateSession(from, {
        state: STATES.ASK_PROCESS_THERAPY,
        data: { ...session.data, nombre }
      });
      await sendTerapiaPrompt(from);
      return;
    }

    case STATES.ASK_PROCESS_THERAPY: {
      const choice = await readChoice(from, message, TERAPIA_OPTIONS, () =>
        sendTerapiaPrompt(from)
      );
      if (!choice) return;

      const data = {
        ...session.data,
        terapia: getOptionLabel(choice),
        terapiaId: choice.id
      };
      updateSession(from, { state: STATES.CONFIRM_FORM_DATA, data });
      await sendFormConfirmationPrompt(from, data);
      return;
    }

    case STATES.CONFIRM_FORM_DATA: {
      const choice = await readChoice(from, message, FORM_CONFIRM_OPTIONS, () =>
        sendFormConfirmationPrompt(from, session.data ?? {})
      );
      if (!choice) return;

      if (choice.id === 'change_therapy') {
        updateSession(from, {
          state: STATES.ASK_PROCESS_THERAPY,
          data: { ...(session.data ?? {}), terapia: null, terapiaId: null }
        });
        await sendTerapiaPrompt(from);
        return;
      }

      if (choice.id === 'confirm_form_data') {
        await sendFormLink(from, session.data ?? {});
        return;
      }
      return;
    }

    case STATES.WEB_FORM_PENDING: {
      const command = normalize(text);
      if (command.includes('reenviar') || command.includes('enlace') || command.includes('link')) {
        await sendFormLink(from, session.data ?? {});
        return;
      }

      const name = session.data?.nombre ? `, ${session.data.nombre}` : '';
      await sendTextMessage(
        from,
        `Para continuar necesitas completar el formulario privado${name} con el enlace que te envié. ` +
          'Si quieres que te lo envíe de nuevo, escribe *reenviar enlace*.'
      );
      return;
    }

    case STATES.OPERATION_HANDOFF: {
      const choice = await readChoice(from, message, COMPANY_HANDOFF_OPTIONS, () =>
        sendCompanyHandoffPrompt(from)
      );
      if (!choice) return;

      if (choice.id === 'handoff_particular') {
        await startProcessFlow(from, {
          tipoProceso: 'particular',
          source: 'self_after_company'
        });
        return;
      }

      // human_handoff is normally handled globally in messageHandler; keep a
      // safe fallback in case this state is reached programmatically.
      const current = getSession(from);
      setSession(from, {
        state: STATES.HUMAN_HANDOFF,
        data: {
          ...(current?.data ?? {}),
          previousState: STATES.OPERATION_HANDOFF,
          humanHandoffAt: new Date().toISOString()
        }
      });
      await sendTextMessage(
        from,
        'Claro. Ya avisé a un miembro del equipo de Mindora y una persona real te atenderá por este chat lo antes posible.'
      );
      return;
    }

    default:
      return;
  }
}
