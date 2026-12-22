import { timingSafeEqual } from 'node:crypto';
import { config } from '../config/env.js';
import {
  sendTextMessage,
  sendInteractiveButtons,
  sendInteractiveList,
  markAsRead
} from '../services/whatsapp.js';
import { isWithinBusinessHours, BUSINESS_HOURS_LABEL } from '../utils/businessHours.js';
import { createIdempotencyCache } from '../utils/idempotency.js';
import { createStatusTracker, shouldApplyStatus } from '../utils/messageStatus.js';
import { redactString, summarizeForLog } from '../utils/redact.js';
import {
  isValidFullName,
  isValidDocumentNumber,
  isValidBirthDate,
  isValidPhone,
  isValidEmail
} from '../utils/validators.js';
import {
  getSession,
  setSession,
  updateSession,
  clearSession,
  saveSubmission
} from '../store/sessionStore.js';

// ---------------------------------------------------------------------------
// Crisis detection guardrail (PLACEHOLDER)
// TODO: Replace this keyword guardrail with a supervised classifier / LLM check
// backed by Mindora's approved knowledge base. This must never be used as
// clinical triage: it only escalates to a human + emergency guidance.
// ---------------------------------------------------------------------------
const CRISIS_PATTERNS = [
  /suicid/,
  /quitarme la vida/,
  /quiero morir/,
  /no quiero vivir/,
  /no quiero seguir viviendo/,
  /acabar con (mi vida|todo)/,
  /autolesi/,
  /cortarme/,
  /lastimarme/,
  /matarme/,
  /desaparecer para siempre/
];

function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function detectCrisis(text) {
  const normalized = normalize(text);
  if (!normalized) return false;
  return CRISIS_PATTERNS.some((pattern) => pattern.test(normalized));
}

function buildCrisisResponse(withinHours) {
  if (withinHours) {
    return (
      'Gracias por confiarnos lo que sientes. Tu bienestar es lo más importante.\n\n' +
      'En este momento hay un miembro del equipo de Mindora disponible y vamos a contactarte lo antes posible.\n\n' +
      'Si sientes que estás en peligro inmediato, por favor llama ahora al 123 (líneas de emergencia en Colombia) ' +
      'o a la Línea 106 de atención en salud mental. No estás solo/a.'
    );
  }

  return (
    'Gracias por confiarnos lo que sientes. Tu bienestar es lo más importante.\n\n' +
    'Nuestro horario de atención es ' +
    BUSINESS_HOURS_LABEL +
    '. Tu mensaje quedó registrado como prioritario y te contactaremos al abrir.\n\n' +
    'Si sientes que estás en peligro inmediato, por favor no esperes: llama ahora al 123 ' +
    '(líneas de emergencia en Colombia) o a la Línea 106 de atención en salud mental.'
  );
}

// Idempotency: Meta retries deliveries, so repeated messageIds are ignored.
// TTL + max size bounded; replace with DB/Redis for multi-instance production.
const idempotencyCache = createIdempotencyCache({ ttlMs: 10 * 60 * 1000, maxEntries: 2000 });

function isDuplicate(messageId) {
  return idempotencyCache.checkAndRecord(messageId);
}

// Tracks the latest delivery status per message to avoid regressions
// (e.g. a late "sent" arriving after "read").
const statusTracker = createStatusTracker(1000);

// "Probar" button in Meta Developers sends webhooks with this fixed fake ID.
const META_SAMPLE_PHONE_NUMBER_ID = '123456123';

// ---------------------------------------------------------------------------
// "Datos Personales" guided form: states and options
// ---------------------------------------------------------------------------
const STATES = Object.freeze({
  START: 'START',
  AWAITING_POLICY: 'AWAITING_POLICY',
  ASK_CONVENIO: 'ASK_CONVENIO',
  ASK_TERAPIA: 'ASK_TERAPIA',
  ASK_NOMBRE: 'ASK_NOMBRE',
  ASK_TIPO_DOC: 'ASK_TIPO_DOC',
  ASK_NUM_DOC: 'ASK_NUM_DOC',
  ASK_FECHA_NAC: 'ASK_FECHA_NAC',
  ASK_GENERO: 'ASK_GENERO',
  ASK_CELULAR: 'ASK_CELULAR',
  ASK_CELULAR_OTRO: 'ASK_CELULAR_OTRO',
  ASK_CORREO: 'ASK_CORREO',
  ASK_PAIS: 'ASK_PAIS',
  CONFIRM_DATA: 'CONFIRM_DATA',
  SELECT_EDIT_FIELD: 'SELECT_EDIT_FIELD'
});

const POLICY_OPTIONS = [
  { id: 'accept_policy', title: 'Acepto', label: 'Acepto' },
  { id: 'reject_policy', title: 'No acepto', label: 'No acepto' }
];

const CONVENIO_OPTIONS = [
  { id: 'convenio_empresarial', title: 'Convenio Empresarial', label: 'Convenio Empresarial' },
  { id: 'convenio_particular', title: 'Convenio Particular', label: 'Convenio Particular' },
  { id: 'programa_aurora', title: 'Programa Aurora', label: 'Programa Aurora' }
];

const TERAPIA_OPTIONS = [
  { id: 'terapia_individual', title: 'Terapia Individual', label: 'Terapia Individual' },
  { id: 'terapia_pareja', title: 'Terapia de Pareja', label: 'Terapia de Pareja' },
  { id: 'terapia_familia', title: 'Terapia de Familia', label: 'Terapia de Familia' },
  {
    id: 'terapia_ninos_adolescentes',
    title: 'Niños y Adolescentes',
    description: 'Datos del acompañante o pariente',
    label: 'Terapia para Niños y Adolescentes'
  }
];

const TIPO_DOC_OPTIONS = [
  { id: 'doc_cedula', title: 'Cédula', description: 'Cédula de ciudadanía', label: 'Cédula' },
  {
    id: 'doc_ce',
    title: 'Cédula de Extranjería',
    description: 'Cédula de extranjería',
    label: 'Cédula de Extranjería'
  },
  { id: 'doc_pasaporte', title: 'Pasaporte', description: 'Pasaporte', label: 'Pasaporte' }
];

const GENERO_OPTIONS = [
  { id: 'genero_femenino', title: 'Femenino', label: 'Femenino' },
  { id: 'genero_masculino', title: 'Masculino', label: 'Masculino' },
  { id: 'genero_no_binario', title: 'No Binario', label: 'No Binario' }
];

const CELULAR_OPTIONS = [
  { id: 'use_current_phone', title: 'Usar este número', label: 'Usar este número' },
  { id: 'use_other_phone', title: 'Otro número', label: 'Otro número' }
];

const PAIS_OPTIONS = [
  { id: 'pais_colombia', title: 'Colombia', label: 'Colombia' },
  { id: 'pais_mexico', title: 'México', label: 'México' },
  { id: 'pais_espana', title: 'España', label: 'España' },
  { id: 'pais_estados_unidos', title: 'Estados Unidos', label: 'Estados Unidos' },
  { id: 'pais_andorra', title: 'Andorra', label: 'Andorra' },
  { id: 'pais_argentina', title: 'Argentina', label: 'Argentina' },
  { id: 'pais_chile', title: 'Chile', label: 'Chile' },
  { id: 'pais_peru', title: 'Perú', label: 'Perú' },
  { id: 'pais_venezuela', title: 'Venezuela', label: 'Venezuela' },
  { id: 'pais_ecuador', title: 'Ecuador', label: 'Ecuador' }
];

const CONFIRM_OPTIONS = [
  { id: 'confirm_data', title: 'Confirmar datos', label: 'Confirmar datos' },
  { id: 'restart_form', title: 'Corregir', label: 'Corregir' }
];

const POLICY_TEXT =
  'Autorización para el tratamiento de datos personales\n\n' +
  'Mindora (VELANJO S.A.S.), en cumplimiento de la Ley 1581 de 2012 y sus decretos reglamentarios, ' +
  'solicita tu autorización previa, expresa e informada para tratar tus datos personales con la finalidad ' +
  'de gestionar solicitudes, agendamiento y atención administrativa en salud mental.\n\n' +
  'Autorizas de forma libre y voluntaria el tratamiento de tus datos. Como titular puedes conocer, ' +
  'actualizar, rectificar y suprimir tu información, así como revocar esta autorización escribiendo ' +
  'a nuestro canal de atención.\n\n' +
  '¿Aceptas la autorización de tratamiento de datos personales?';

const START_TRIGGER_PATTERN = /\b(solicito servicio|hola|buenas|buenos dias|buenas tardes|buenas noches|hey)\b/;

function isStartTrigger(text) {
  return START_TRIGGER_PATTERN.test(normalize(text));
}

function withPrefix(prefix, message) {
  return prefix ? `${prefix} ${message}` : message;
}

function getInteractiveReply(message) {
  if (message?.type !== 'interactive') return null;
  const interactive = message.interactive ?? {};
  return interactive.button_reply ?? interactive.list_reply ?? null;
}

// ---------------------------------------------------------------------------
// Guided form prompts
// ---------------------------------------------------------------------------
async function sendStartPrompt(from) {
  await sendInteractiveButtons(
    from,
    '¡Hola! Te saluda Mindora. Para iniciar tu solicitud de servicio pulsa el botón *Iniciar solicitud* ' +
      'y te guiaremos paso a paso.',
    [{ id: 'start_service', title: 'Iniciar solicitud' }],
    { header: 'Mindora', footer: 'Atención administrativa, no clínica' }
  );
}

async function sendPolicyPrompt(from) {
  await sendInteractiveButtons(
    from,
    POLICY_TEXT,
    POLICY_OPTIONS.map(({ id, title }) => ({ id, title })),
    { header: 'Autorización de datos', footer: 'Mindora - VELANJO S.A.S.' }
  );
}

async function sendConvenioPrompt(from) {
  await sendInteractiveButtons(
    from,
    '¿A qué convenio o programa corresponde tu solicitud? Selecciona una opción.',
    CONVENIO_OPTIONS.map(({ id, title }) => ({ id, title })),
    { header: 'Convenio', footer: 'Mindora' }
  );
}

async function sendTerapiaPrompt(from) {
  await sendInteractiveList({
    to: from,
    bodyText: '¿Qué tipo de terapia buscas? Selecciona una opción de la lista.',
    buttonText: 'Elegir terapia',
    header: 'Tipo de terapia',
    sections: [
      {
        title: 'Terapias disponibles',
        rows: TERAPIA_OPTIONS.map(({ id, title, description }) => ({ id, title, description }))
      }
    ]
  });
}

// When therapy is for children/adolescents, all personal fields refer to the
// accompanying adult or relative, not to the minor.
function isGuardian(data) {
  return data?.terapiaId === 'terapia_ninos_adolescentes';
}

async function promptNombre(from, data, errorPrefix = '') {
  const question = isGuardian(data)
    ? 'Escribe el nombre completo del acompañante o pariente del niño, niña o adolescente (nombres y apellidos), solo letras y espacios.'
    : 'Escribe tu nombre completo (nombres y apellidos), solo letras y espacios.';

  await sendTextMessage(from, withPrefix(errorPrefix, question));
}

async function sendTipoDocPrompt(from, data) {
  await sendInteractiveList({
    to: from,
    bodyText: isGuardian(data)
      ? 'Selecciona el tipo de documento de identidad del acompañante o pariente.'
      : 'Selecciona tu tipo de documento de identidad.',
    buttonText: 'Elegir documento',
    header: 'Documento',
    sections: [
      {
        title: 'Tipo de documento',
        rows: TIPO_DOC_OPTIONS.map(({ id, title, description }) => ({ id, title, description }))
      }
    ]
  });
}

async function promptNumDoc(from, data, errorPrefix = '') {
  const tipoDocumento = data?.tipoDocumento || 'documento de identidad';
  const question = isGuardian(data)
    ? `Escribe el número de documento del acompañante o pariente (${tipoDocumento}).`
    : `Escribe el número de tu ${tipoDocumento}.`;

  await sendTextMessage(from, withPrefix(errorPrefix, question));
}

async function promptFechaNac(from, data, errorPrefix = '') {
  const question = isGuardian(data)
    ? 'Escribe la fecha de nacimiento del acompañante o pariente en formato DD/MM/AAAA (ejemplo: 15/08/1990).'
    : 'Escribe tu fecha de nacimiento en formato DD/MM/AAAA (ejemplo: 15/08/1990).';

  await sendTextMessage(from, withPrefix(errorPrefix, question));
}

async function sendGeneroPrompt(from, data) {
  await sendInteractiveButtons(
    from,
    isGuardian(data)
      ? '¿Cuál es el género del acompañante o pariente? Selecciona una opción.'
      : '¿Cuál es tu género? Selecciona una opción.',
    GENERO_OPTIONS.map(({ id, title }) => ({ id, title })),
    { header: 'Género', footer: 'Mindora' }
  );
}

async function sendCelularPrompt(from, data) {
  await sendInteractiveButtons(
    from,
    isGuardian(data)
      ? '¿Podemos usar este número de WhatsApp para contactar al acompañante o pariente?'
      : '¿Podemos usar este número de WhatsApp para contactarte?',
    CELULAR_OPTIONS.map(({ id, title }) => ({ id, title })),
    { header: 'Número de celular', footer: 'Mindora' }
  );
}

async function promptCelularOtro(from, data, errorPrefix = '') {
  const question = isGuardian(data)
    ? 'Escribe el número de celular del acompañante o pariente con indicativo de país (ejemplo: +573001234567).'
    : 'Escribe tu número de celular con indicativo de país (ejemplo: +573001234567).';

  await sendTextMessage(from, withPrefix(errorPrefix, question));
}

async function promptCorreo(from, data, errorPrefix = '') {
  const question = isGuardian(data)
    ? 'Escribe el correo electrónico del acompañante o pariente (ejemplo: nombre@correo.com).'
    : 'Escribe tu correo electrónico (ejemplo: nombre@correo.com).';

  await sendTextMessage(from, withPrefix(errorPrefix, question));
}

async function sendPaisPrompt(from, data) {
  await sendInteractiveList({
    to: from,
    bodyText: isGuardian(data)
      ? 'Selecciona el país del acompañante o pariente en la lista. Si no aparece, escríbelo en un mensaje de texto.'
      : 'Selecciona tu país en la lista. Si no aparece, escríbelo en un mensaje de texto.',
    buttonText: 'Elegir país',
    header: 'País',
    sections: [
      {
        title: 'Países',
        rows: PAIS_OPTIONS.map(({ id, title }) => ({ id, title }))
      }
    ]
  });
}

function buildSummary(data) {
  const lines = ['*Resumen de tu solicitud*'];

  if (isGuardian(data)) {
    lines.push('Datos del acompañante o pariente:');
  }

  lines.push(
    `- Convenio: ${data.convenio ?? '-'}`,
    `- Terapia: ${data.terapia ?? '-'}`,
    `- Nombre completo: ${data.nombre ?? '-'}`,
    `- Tipo de documento: ${data.tipoDocumento ?? '-'}`,
    `- Número de documento: ${data.numeroDocumento ?? '-'}`,
    `- Fecha de nacimiento: ${data.fechaNacimiento ?? '-'}`,
    `- Género: ${data.genero ?? '-'}`,
    `- Celular: ${data.celular ?? '-'}`,
    `- Correo electrónico: ${data.correo ?? '-'}`,
    `- País: ${data.pais ?? '-'}`,
    '',
    '¿Confirmas que los datos son correctos?'
  );

  return lines.join('\n');
}

async function sendConfirmPrompt(from, data) {
  await sendInteractiveButtons(
    from,
    buildSummary(data),
    CONFIRM_OPTIONS.map(({ id, title }) => ({ id, title })),
    { header: 'Confirmación de datos', footer: 'Mindora' }
  );
}

// ---------------------------------------------------------------------------
// Single-field correction: "Corregir" opens a list of fields with their
// current values; the user edits only the chosen field and returns to the
// summary with everything else preserved.
// ---------------------------------------------------------------------------
const EDIT_FIELDS = [
  {
    id: 'edit_convenio',
    key: 'convenio',
    title: 'Convenio',
    state: STATES.ASK_CONVENIO,
    prompt: (from) => sendConvenioPrompt(from)
  },
  {
    id: 'edit_terapia',
    key: 'terapia',
    title: 'Terapia',
    state: STATES.ASK_TERAPIA,
    prompt: (from) => sendTerapiaPrompt(from)
  },
  {
    id: 'edit_nombre',
    key: 'nombre',
    title: 'Nombre completo',
    state: STATES.ASK_NOMBRE,
    prompt: (from, data) => promptNombre(from, data)
  },
  {
    id: 'edit_tipo_documento',
    key: 'tipoDocumento',
    title: 'Tipo de documento',
    state: STATES.ASK_TIPO_DOC,
    prompt: (from, data) => sendTipoDocPrompt(from, data)
  },
  {
    id: 'edit_numero_documento',
    key: 'numeroDocumento',
    title: 'Número de documento',
    state: STATES.ASK_NUM_DOC,
    prompt: (from, data) => promptNumDoc(from, data)
  },
  {
    id: 'edit_fecha_nacimiento',
    key: 'fechaNacimiento',
    title: 'Fecha de nacimiento',
    state: STATES.ASK_FECHA_NAC,
    prompt: (from, data) => promptFechaNac(from, data)
  },
  {
    id: 'edit_genero',
    key: 'genero',
    title: 'Género',
    state: STATES.ASK_GENERO,
    prompt: (from, data) => sendGeneroPrompt(from, data)
  },
  {
    id: 'edit_celular',
    key: 'celular',
    title: 'Celular',
    state: STATES.ASK_CELULAR,
    prompt: (from, data) => sendCelularPrompt(from, data)
  },
  {
    id: 'edit_correo',
    key: 'correo',
    title: 'Correo electrónico',
    state: STATES.ASK_CORREO,
    prompt: (from, data) => promptCorreo(from, data)
  },
  {
    id: 'edit_pais',
    key: 'pais',
    title: 'País',
    state: STATES.ASK_PAIS,
    prompt: (from, data) => sendPaisPrompt(from, data)
  }
];

function currentValueDescription(value) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim() || 'Sin definir';
  const maxLength = 72 - 'Actual: '.length;
  const clipped = text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;

  return `Actual: ${clipped}`;
}

async function sendEditMenu(from, data) {
  await sendInteractiveList({
    to: from,
    bodyText:
      '¿Qué dato quieres corregir? Elige una opción de la lista. Si no necesitas cambios, escribe *volver* para regresar al resumen.',
    buttonText: 'Elegir campo',
    header: 'Corregir datos',
    sections: [
      {
        title: 'Datos de la solicitud',
        rows: EDIT_FIELDS.map((field) => ({
          id: field.id,
          title: field.title,
          description: currentValueDescription(data[field.key])
        }))
      }
    ]
  });
}

/**
 * Moves to the next form step, unless the user is editing a single field:
 * in that case it goes back to CONFIRM_DATA with the updated data.
 */
async function advanceStep(from, session, nextState, nextData, sendNextPrompt) {
  if (session.editField) {
    updateSession(from, {
      state: STATES.CONFIRM_DATA,
      data: nextData,
      editField: null
    });
    await sendConfirmPrompt(from, nextData);
    return;
  }

  updateSession(from, { state: nextState, data: nextData });
  await sendNextPrompt();
}

// ---------------------------------------------------------------------------
// Input guards: never advance state on the wrong input type or invalid choice
// ---------------------------------------------------------------------------
async function readChoice(from, message, options, resendPrompt) {
  const reply = getInteractiveReply(message);
  const selected = reply ? options.find((option) => option.id === reply.id) ?? null : null;

  if (selected) return selected;

  const reminder = reply
    ? 'Esa opción no es válida. Por favor elige una de las opciones mostradas.'
    : 'Por favor no escribas texto libre en este paso: usa los botones o la lista para elegir una opción.';

  await sendTextMessage(from, reminder);
  await resendPrompt(from);
  return null;
}

async function readText(from, message, resendPrompt) {
  if (message?.type === 'text') {
    return message.text?.body ?? '';
  }

  await sendTextMessage(from, 'Por favor responde escribiendo un mensaje de texto.');
  await resendPrompt(from);
  return null;
}

function normalizeCountry(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

function isValidCountry(text) {
  return text.length >= 2 && text.length <= 60 && /^[\p{L}\s.'-]+$/u.test(text);
}

// ---------------------------------------------------------------------------
// Webhook verification (GET)
// ---------------------------------------------------------------------------
export function handleWebhookGet(req, res) {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode !== 'subscribe' || !token) {
    return res.sendStatus(400);
  }

  const received = Buffer.from(String(token), 'utf8');
  const expected = Buffer.from(config.verifyToken, 'utf8');
  const isValid = received.length === expected.length && timingSafeEqual(received, expected);

  if (!isValid) {
    console.warn('[webhook] Verification failed: invalid verify token');
    return res.sendStatus(403);
  }

  console.log('[webhook] Verification succeeded');
  return res.status(200).send(challenge);
}

// ---------------------------------------------------------------------------
// Message reception (POST)
// ---------------------------------------------------------------------------
export function handleWebhookPost(req, res) {
  // Respond 200 immediately so Meta does not retry while we process.
  res.sendStatus(200);

  setImmediate(async () => {
    try {
      await processWebhookPayload(req.body);
    } catch (error) {
      // Never rethrow: Meta would retry the delivery.
      console.error('[webhook] Error processing payload', {
        message: redactString(error.message),
        code: error.code,
        status: error.status,
        fbtraceId: error.fbtraceId,
        responseData: summarizeForLog(error.responseData)
      });
    }
  });
}

async function processWebhookPayload(body) {
  if (!body || body.object !== 'whatsapp_business_account') return;

  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field && change.field !== 'messages') continue;

      const value = change.value ?? {};
      const phoneNumberId = value.metadata?.phone_number_id;

      if (phoneNumberId === META_SAMPLE_PHONE_NUMBER_ID && config.phoneNumberId !== META_SAMPLE_PHONE_NUMBER_ID) {
        console.log('[webhook] Ignored Meta sample test event');
        continue;
      }

      if (phoneNumberId && phoneNumberId !== config.phoneNumberId) {
        console.warn('[webhook] Ignored event for a different phone_number_id', {
          phoneNumberId
        });
        continue;
      }

      // Delivery/read statuses are not user messages: track ordering and log.
      for (const status of value.statuses ?? []) {
        handleStatusUpdate(status);
      }

      for (const message of value.messages ?? []) {
        try {
          await handleIncomingMessage(message);
        } catch (error) {
          // Isolate failures per message so one bad message does not block the batch.
          console.error('[webhook] Failed to process message', {
            messageId: message?.id,
            from: message?.from,
            type: message?.type,
            message: redactString(error.message),
            code: error.code,
            status: error.status,
            fbtraceId: error.fbtraceId,
            responseData: summarizeForLog(error.responseData)
          });
        }
      }
    }
  }
}

function handleStatusUpdate(status) {
  if (!status?.id || !status?.status) return;

  const previous = statusTracker.get(status.id);
  const applied = shouldApplyStatus(previous, status.status);

  if (applied) {
    statusTracker.set(status.id, status.status);
  }

  const logPayload = {
    messageId: status.id,
    previous,
    incoming: status.status,
    applied,
    recipient: status.recipient_id
  };

  if (!applied) {
    console.log('[webhook] Status update ignored (out-of-order or duplicate)', logPayload);
    return;
  }

  console.log('[webhook] Status update', logPayload);
  // TODO: Persist with the hierarchy guard in messageStatus.js
  // (only update when incoming rank > stored rank; terminal failed/deleted wins).
}

function getMessageText(message) {
  switch (message.type) {
    case 'text':
      return message.text?.body ?? '';
    case 'button':
      return message.button?.text ?? '';
    case 'interactive':
      return message.interactive?.button_reply?.title ?? message.interactive?.list_reply?.title ?? '';
    default:
      return message.caption ?? '';
  }
}

async function handleIncomingMessage(message) {
  const from = message.from;
  const messageId = message.id;

  if (!from) return;

  if (isDuplicate(messageId)) {
    console.log('[webhook] Duplicate message ignored', { messageId });
    return;
  }

  console.log('[webhook] Incoming message', {
    messageId,
    from,
    type: message.type
  });

  const text = getMessageText(message);

  // 1) Crisis guardrail runs before any other step.
  if (detectCrisis(text)) {
    console.warn('[webhook] Crisis guardrail triggered', { messageId, from });
    // TODO: Create a priority record in the database and notify the on-call team.
    await sendTextMessage(from, buildCrisisResponse(isWithinBusinessHours()));
    await safeMarkAsRead(messageId);
    return;
  }

  await safeMarkAsRead(messageId);

  // 2) Global commands: clear the session and start over.
  const command = normalize(text);
  if (command === 'reiniciar' || command === 'cancelar') {
    clearSession(from);
    setSession(from, { state: STATES.START, data: {} });
    await sendTextMessage(from, 'Listo, cancelamos el proceso actual y reiniciamos tu solicitud.');
    await sendStartPrompt(from);
    return;
  }

  // 3) Global "Iniciar solicitud" button: always begin a fresh form at the policy step.
  const interactiveReply = getInteractiveReply(message);
  if (interactiveReply?.id === 'start_service') {
    clearSession(from);
    setSession(from, { state: STATES.AWAITING_POLICY, data: {} });
    await sendPolicyPrompt(from);
    return;
  }

  const session = getSession(from);

  if (!session) {
    if (message.type === 'text' && isStartTrigger(text)) {
      setSession(from, { state: STATES.START, data: {} });
      await sendStartPrompt(from);
      return;
    }

    if (message.type === 'image' || message.type === 'document') {
      await handleReceiptMessage(message);
      return;
    }

    if (message.type === 'interactive') {
      await sendTextMessage(
        from,
        'Tu sesión no está activa. Escribe *Solicito servicio* para iniciar una nueva solicitud.'
      );
      return;
    }

    await sendTextMessage(
      from,
      'Gracias por escribirnos. Para iniciar tu solicitud escribe *Solicito servicio*. ' +
        `Nuestro horario de atención es ${BUSINESS_HOURS_LABEL}.`
    );
    return;
  }

  // 4) Guided flow state machine.
  switch (session.state) {
    case STATES.START: {
      await sendTextMessage(from, 'Para comenzar, pulsa el botón *Iniciar solicitud*.');
      await sendStartPrompt(from);
      return;
    }

    case STATES.AWAITING_POLICY: {
      const choice = await readChoice(from, message, POLICY_OPTIONS, sendPolicyPrompt);
      if (!choice) return;

      if (choice.id === 'reject_policy') {
        clearSession(from);
        await sendTextMessage(
          from,
          'Entendido. Gracias por comunicarte con Mindora. Si deseas iniciar una solicitud más adelante, ' +
            'escribe *Solicito servicio*.'
        );
        return;
      }

      updateSession(from, {
        state: STATES.ASK_CONVENIO,
        data: { ...session.data, politicaAceptadaEn: new Date().toISOString() }
      });
      await sendConvenioPrompt(from);
      return;
    }

    case STATES.ASK_CONVENIO: {
      const choice = await readChoice(from, message, CONVENIO_OPTIONS, () =>
        sendConvenioPrompt(from)
      );
      if (!choice) return;

      const nextData = { ...session.data, convenio: choice.label };
      await advanceStep(from, session, STATES.ASK_TERAPIA, nextData, () =>
        sendTerapiaPrompt(from)
      );
      return;
    }

    case STATES.ASK_TERAPIA: {
      const choice = await readChoice(from, message, TERAPIA_OPTIONS, () =>
        sendTerapiaPrompt(from)
      );
      if (!choice) return;

      const nextData = { ...session.data, terapia: choice.label, terapiaId: choice.id };
      await advanceStep(from, session, STATES.ASK_NOMBRE, nextData, () =>
        promptNombre(from, nextData)
      );
      return;
    }

    case STATES.ASK_NOMBRE: {
      const answer = await readText(from, message, () => promptNombre(from, session.data));
      if (answer === null) return;

      if (!isValidFullName(answer)) {
        await promptNombre(
          from,
          session.data,
          'Nombre no válido. Debe tener al menos 2 palabras, solo letras y espacios, entre 4 y 80 caracteres.'
        );
        return;
      }

      const nombre = answer.normalize('NFC').replace(/\s+/g, ' ').trim();
      const nextData = { ...session.data, nombre };
      await advanceStep(from, session, STATES.ASK_TIPO_DOC, nextData, () =>
        sendTipoDocPrompt(from, nextData)
      );
      return;
    }

    case STATES.ASK_TIPO_DOC: {
      const choice = await readChoice(from, message, TIPO_DOC_OPTIONS, () =>
        sendTipoDocPrompt(from, session.data)
      );
      if (!choice) return;

      const nextData = { ...session.data, tipoDocumento: choice.label };

      if (session.editField) {
        if (
          nextData.numeroDocumento &&
          isValidDocumentNumber(nextData.numeroDocumento, choice.label)
        ) {
          updateSession(from, {
            state: STATES.CONFIRM_DATA,
            data: nextData,
            editField: null
          });
          await sendConfirmPrompt(from, nextData);
          return;
        }

        updateSession(from, {
          state: STATES.ASK_NUM_DOC,
          data: nextData,
          editField: 'numeroDocumento'
        });
        await promptNumDoc(from, nextData);
        return;
      }

      updateSession(from, { state: STATES.ASK_NUM_DOC, data: nextData });
      await promptNumDoc(from, nextData);
      return;
    }

    case STATES.ASK_NUM_DOC: {
      const answer = await readText(from, message, () => promptNumDoc(from, session.data));
      if (answer === null) return;

      if (!isValidDocumentNumber(answer, session.data.tipoDocumento ?? '')) {
        const hint = /pasaporte/i.test(session.data.tipoDocumento ?? '')
          ? 'Debe tener entre 5 y 15 caracteres alfanuméricos.'
          : 'Debe contener entre 5 y 15 dígitos numéricos.';
        await promptNumDoc(
          from,
          session.data,
          `Número de documento no válido. ${hint}`
        );
        return;
      }

      const nextData = { ...session.data, numeroDocumento: answer.trim() };
      await advanceStep(from, session, STATES.ASK_FECHA_NAC, nextData, () =>
        promptFechaNac(from, nextData)
      );
      return;
    }

    case STATES.ASK_FECHA_NAC: {
      const answer = await readText(from, message, () => promptFechaNac(from, session.data));
      if (answer === null) return;

      if (!isValidBirthDate(answer)) {
        await promptFechaNac(
          from,
          session.data,
          'Fecha no válida. Usa el formato DD/MM/AAAA, debe ser una fecha real y la edad debe estar entre 1 y 120 años.'
        );
        return;
      }

      const nextData = { ...session.data, fechaNacimiento: answer.trim() };
      await advanceStep(from, session, STATES.ASK_GENERO, nextData, () =>
        sendGeneroPrompt(from, nextData)
      );
      return;
    }

    case STATES.ASK_GENERO: {
      const choice = await readChoice(from, message, GENERO_OPTIONS, () =>
        sendGeneroPrompt(from, session.data)
      );
      if (!choice) return;

      const nextData = { ...session.data, genero: choice.label };
      await advanceStep(from, session, STATES.ASK_CELULAR, nextData, () =>
        sendCelularPrompt(from, nextData)
      );
      return;
    }

    case STATES.ASK_CELULAR: {
      const choice = await readChoice(from, message, CELULAR_OPTIONS, () =>
        sendCelularPrompt(from, session.data)
      );
      if (!choice) return;

      if (choice.id === 'use_current_phone') {
        const nextData = { ...session.data, celular: from };
        await advanceStep(from, session, STATES.ASK_CORREO, nextData, () =>
          promptCorreo(from, nextData)
        );
        return;
      }

      updateSession(from, { state: STATES.ASK_CELULAR_OTRO });
      await promptCelularOtro(from, session.data);
      return;
    }

    case STATES.ASK_CELULAR_OTRO: {
      const answer = await readText(from, message, () =>
        promptCelularOtro(from, session.data)
      );
      if (answer === null) return;

      if (!isValidPhone(answer)) {
        await promptCelularOtro(
          from,
          session.data,
          'Número no válido. Usa entre 10 y 15 dígitos; puedes incluir el signo + al inicio.'
        );
        return;
      }

      const celular = answer.replace(/[\s().-]/g, '');
      const nextData = { ...session.data, celular };
      await advanceStep(from, session, STATES.ASK_CORREO, nextData, () =>
        promptCorreo(from, nextData)
      );
      return;
    }

    case STATES.ASK_CORREO: {
      const answer = await readText(from, message, () => promptCorreo(from, session.data));
      if (answer === null) return;

      if (!isValidEmail(answer)) {
        await promptCorreo(
          from,
          session.data,
          'Correo no válido. Escríbelo de nuevo (ejemplo: nombre@correo.com).'
        );
        return;
      }

      const nextData = { ...session.data, correo: answer.trim().toLowerCase() };
      await advanceStep(from, session, STATES.ASK_PAIS, nextData, () =>
        sendPaisPrompt(from, nextData)
      );
      return;
    }

    case STATES.ASK_PAIS: {
      // This step accepts a list reply OR free text for countries not in the list.
      const reply = getInteractiveReply(message);

      if (reply) {
        const selected = PAIS_OPTIONS.find((option) => option.id === reply.id);
        if (!selected) {
          await sendTextMessage(
            from,
            'Esa opción no es válida. Elige un país de la lista o escríbelo en un mensaje de texto.'
          );
          await sendPaisPrompt(from, session.data);
          return;
        }

        const nextData = { ...session.data, pais: selected.label };
        updateSession(from, {
          state: STATES.CONFIRM_DATA,
          data: nextData,
          editField: null
        });
        await sendConfirmPrompt(from, nextData);
        return;
      }

      if (message.type === 'text') {
        const pais = normalizeCountry(text);

        if (!isValidCountry(pais)) {
          await sendTextMessage(
            from,
            'País no válido. Escríbelo solo con letras (entre 2 y 60 caracteres), por ejemplo: Colombia.'
          );
          return;
        }

        const nextData = { ...session.data, pais };
        updateSession(from, {
          state: STATES.CONFIRM_DATA,
          data: nextData,
          editField: null
        });
        await sendConfirmPrompt(from, nextData);
        return;
      }

      await sendTextMessage(
        from,
        'Por favor selecciona un país de la lista o escríbelo en un mensaje de texto.'
      );
      await sendPaisPrompt(from, session.data);
      return;
    }

    case STATES.CONFIRM_DATA: {
      const choice = await readChoice(from, message, CONFIRM_OPTIONS, () =>
        sendConfirmPrompt(from, getSession(from)?.data ?? session.data)
      );
      if (!choice) return;

      if (choice.id === 'restart_form') {
        updateSession(from, { state: STATES.SELECT_EDIT_FIELD, editField: null });
        await sendEditMenu(from, session.data);
        return;
      }

      const recordData = {
        ...session.data,
        datosDe: isGuardian(session.data) ? 'Acompañante o pariente' : 'Persona titular'
      };

      try {
        await saveSubmission({ from, data: recordData });
      } catch (error) {
        console.error('[webhook] Failed to save submission', {
          from,
          message: redactString(error.message)
        });
        await sendTextMessage(
          from,
          'No pudimos guardar tu solicitud en este momento. Por favor intenta de nuevo en unos minutos.'
        );
        return;
      }

      clearSession(from);
      await sendTextMessage(
        from,
        '¡Gracias! Hemos recibido tu solicitud. Un miembro del equipo de Mindora se comunicará contigo ' +
          'por este medio o al correo registrado. Si necesitas iniciar otra solicitud, escribe *Solicito servicio*.'
      );
      return;
    }

    case STATES.SELECT_EDIT_FIELD: {
      const normalized = normalize(text);

      if (message.type === 'text' && (normalized === 'volver' || normalized === 'atras')) {
        updateSession(from, { state: STATES.CONFIRM_DATA, editField: null });
        await sendConfirmPrompt(from, session.data);
        return;
      }

      const reply = getInteractiveReply(message);
      const field = reply ? EDIT_FIELDS.find((item) => item.id === reply.id) ?? null : null;

      if (!field) {
        await sendTextMessage(
          from,
          'Por favor elige el dato que quieres corregir usando la lista, o escribe *volver* para regresar al resumen.'
        );
        await sendEditMenu(from, session.data);
        return;
      }

      updateSession(from, { state: field.state, editField: field.key });
      await field.prompt(from, session.data);
      return;
    }

    default: {
      clearSession(from);
      await sendStartPrompt(from);
      return;
    }
  }
}

async function safeMarkAsRead(messageId) {
  try {
    await markAsRead(messageId);
  } catch (error) {
    // Read receipts are cosmetic: never break the flow because of them.
    console.warn('[webhook] Could not mark message as read', {
      messageId,
      message: redactString(error.message),
      code: error.code,
      status: error.status,
      fbtraceId: error.fbtraceId,
      responseData: summarizeForLog(error.responseData)
    });
  }
}

async function handleReceiptMessage(message) {
  const from = message.from;
  const media = message.image ?? message.document ?? {};

  console.log('[webhook] Payment receipt received', {
    messageId: message.id,
    from,
    mediaId: media.id,
    mimeType: media.mime_type,
    filename: media.filename
  });

  // TODO: Download the media with downloadMedia(media.id), store it in object
  // storage and validate it with the Wompi / payment-receipt validator.
  await sendTextMessage(
    from,
    '¡Gracias! Recibimos tu comprobante y quedó en revisión. ' +
      'Te confirmaremos por este medio cuando sea validado.'
  );
}
