import { timingSafeEqual } from 'node:crypto';
import { config } from '../config/env.js';
import { sendTextMessage, markAsRead } from '../services/whatsapp.js';
import { BUSINESS_HOURS_LABEL } from '../utils/businessHours.js';
import { createIdempotencyCache } from '../utils/idempotency.js';
import { createStatusTracker, shouldApplyStatus } from '../utils/messageStatus.js';
import { redactString, summarizeForLog } from '../utils/redact.js';
import {
  isCrisisMessage,
  buildCrisisResponse,
  getCrisisMode
} from '../utils/crisisDetector.js';
import {
  getSession,
  setSession,
  updateSession,
  clearSession
} from '../store/sessionStore.js';
import { findPatientById } from '../store/mockHub.js';
import {
  normalize,
  isStartTrigger,
  getInteractiveReply,
  getMessageText
} from '../utils/messageText.js';
import { STATES } from './flowConfig.js';
import {
  routeStart,
  handleAskUserSource,
  handleProcessSelection
} from './startRouter.js';
import { goBack } from './backNavigation.js';
import {
  handleProcessFlow,
  PROCESS_STATES
} from './processFlow.js';
import {
  enterPatientMenu,
  handlePatientFlow,
  PATIENT_STATES
} from './patientFlow.js';
import {
  cancelInactivityTimer,
  armInactivityTimer
} from '../services/sessionInactivity.js';

// Idempotency: Meta retries deliveries, so repeated messageIds are ignored.
const idempotencyCache = createIdempotencyCache({ ttlMs: 10 * 60 * 1000, maxEntries: 2000 });

function isDuplicate(messageId) {
  return idempotencyCache.checkAndRecord(messageId);
}

// Tracks the latest delivery status per message to avoid regressions.
const statusTracker = createStatusTracker(1000);

// "Probar" button in Meta Developers sends webhooks with this fixed fake ID.
const META_SAMPLE_PHONE_NUMBER_ID = '123456123';

const CRISIS_HOLDING_TEXT =
  'Estamos contigo. Un miembro del equipo de Mindora fue alertado y te contactará lo antes posible. ' +
  'Si estás en peligro inmediato, llama ahora al 123 o a la Línea 106 de atención en salud mental. ' +
  'Si deseas iniciar de nuevo la conversación, escribe *REINICIAR*.';

const HUMAN_HANDOFF_TEXT =
  'Claro. Ya avisé a un miembro del equipo de Mindora y una persona real te atenderá por este chat lo antes posible. ' +
  'No necesitas escribir más por ahora.';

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

      if (
        phoneNumberId === META_SAMPLE_PHONE_NUMBER_ID &&
        config.phoneNumberId !== META_SAMPLE_PHONE_NUMBER_ID
      ) {
        console.log('[webhook] Ignored Meta sample test event');
        continue;
      }

      if (phoneNumberId && phoneNumberId !== config.phoneNumberId) {
        console.warn('[webhook] Ignored event for a different phone_number_id', {
          phoneNumberId
        });
        continue;
      }

      for (const status of value.statuses ?? []) {
        handleStatusUpdate(status);
      }

      for (const message of value.messages ?? []) {
        try {
          await handleIncomingMessage(message);
        } catch (error) {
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
}

async function handleIncomingMessage(message) {
  const from = message.from;
  const messageId = message.id;

  if (!from) return;

  if (isDuplicate(messageId)) {
    console.log('[webhook] Duplicate message ignored', { messageId });
    return;
  }

  cancelInactivityTimer(from);

  try {
    await processIncomingMessage(message);
  } finally {
    try {
      armInactivityTimer(from);
    } catch (error) {
      console.error('[inactivity] Could not schedule session timer', {
        from,
        message: redactString(error.message)
      });
    }
  }
}

async function processIncomingMessage(message) {
  const from = message.from;
  const messageId = message.id;

  console.log('[webhook] Incoming message', {
    messageId,
    from,
    type: message.type
  });

  const text = getMessageText(message);

  // 1) Crisis guardrail ALWAYS runs first, regardless of conversation state.
  if (isCrisisMessage(text)) {
    const { withinHours, alertLog } = getCrisisMode();
    const currentSession = getSession(from);

    console.error(alertLog, {
      messageId,
      from,
      withinHours,
      previousState: currentSession?.state ?? null
    });

    setSession(from, {
      state: STATES.CRISIS_ESCALATED,
      data: {
        ...(currentSession?.data ?? {}),
        crisisDetectedAt: new Date().toISOString(),
        previousState: currentSession?.state ?? null
      },
      editField: null
    });

    await sendTextMessage(from, buildCrisisResponse(withinHours));
    await safeMarkAsRead(messageId);
    return;
  }

  await safeMarkAsRead(messageId);

  const command = normalize(text);
  const interactiveReply = getInteractiveReply(message);

  // 2) Global commands: reset the conversation.
  if (command === 'reiniciar' || command === 'cancelar') {
    clearSession(from);
    await sendTextMessage(from, 'Listo, reiniciamos la conversación para que empieces de nuevo.');
    await routeStart(from);
    return;
  }

  if (command === 'menu' || command === 'inicio' || command === 'menu principal') {
    clearSession(from);
    await routeStart(from);
    return;
  }

  if (interactiveReply?.id === 'start_service') {
    clearSession(from);
    await routeStart(from);
    return;
  }

  // 3) Global human handoff (button or text) from any step.
  if (
    command === 'hablar con una persona' ||
    command === 'hablar con persona' ||
    interactiveReply?.id === 'human_handoff'
  ) {
    const current = getSession(from);
    if (current?.state === STATES.CRISIS_ESCALATED) {
      await sendTextMessage(from, CRISIS_HOLDING_TEXT);
      return;
    }

    setSession(from, {
      state: STATES.HUMAN_HANDOFF,
      data: {
        ...(current?.data ?? {}),
        previousState: current?.state ?? null,
        humanHandoffAt: new Date().toISOString()
      }
    });
    console.log('[handoff] HUMAN_HANDOFF requested', {
      from,
      previousState: current?.state ?? null
    });
    await sendTextMessage(from, HUMAN_HANDOFF_TEXT);
    return;
  }

  if (
    command === 'volver' ||
    command === 'atras' ||
    command === 'regresar' ||
    interactiveReply?.id === 'back'
  ) {
    await goBack(from);
    return;
  }

  const session = getSession(from);

  if (!session) {
    if (message.type === 'text' && isStartTrigger(text)) {
      await routeStart(from, { text });
      return;
    }

    if (message.type === 'image' || message.type === 'document') {
      await handleReceiptMessage(message);
      return;
    }

    if (message.type === 'interactive') {
      await sendTextMessage(
        from,
        'Tu sesión ya no está activa. Escribe *MENU* o *Solicito servicio* y te muestro el inicio.'
      );
      return;
    }

    await sendTextMessage(
      from,
      'Gracias por escribirnos. Escribe *MENU* o *Solicito servicio* y te ayudo a iniciar. ' +
        `Nuestro horario de atención es ${BUSINESS_HOURS_LABEL}.`
    );
    return;
  }

  if (session.state === STATES.CRISIS_ESCALATED) {
    await sendTextMessage(from, CRISIS_HOLDING_TEXT);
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

  if (message.type === 'image' || message.type === 'document') {
    const receiptStates = [
      STATES.PATIENT_MENU,
      STATES.PATIENT_PAYMENT_MENU,
      STATES.AWAITING_RECEIPT
    ];

    if (receiptStates.includes(session.state)) {
      await handleReceiptMessage(message);
      const patient = findPatientById(session.data?.activePatientId);
      if (patient) {
        updateSession(from, { state: STATES.PATIENT_MENU });
        await enterPatientMenu(from, patient, { prefix: '¿Quieres hacer algo más?\n\n' });
      }
      return;
    }

    await sendTextMessage(
      from,
      'Por ahora solo puedo recibir comprobantes de pago cuando tienes un proceso de pago activo.'
    );
    return;
  }

  switch (session.state) {
    case STATES.START:
      await routeStart(from, { text });
      return;
    case STATES.ASK_PROCESS_SELECT:
      await handleProcessSelection(from, message, session);
      return;
    case STATES.ASK_USER_SOURCE:
      await handleAskUserSource(from, message, session);
      return;
    case STATES.AWAITING_RECEIPT:
      await sendTextMessage(
        from,
        'Cuando quieras, adjunta por este chat la imagen o PDF de tu comprobante de pago.'
      );
      return;
    default:
      break;
  }

  if (PROCESS_STATES.has(session.state)) {
    await handleProcessFlow(from, message, session, text);
    return;
  }

  if (PATIENT_STATES.has(session.state)) {
    await handlePatientFlow(from, message, session, text);
    return;
  }

  clearSession(from);
  await routeStart(from);
}

async function safeMarkAsRead(messageId) {
  try {
    await markAsRead(messageId);
  } catch (error) {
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

  await sendTextMessage(
    from,
    '¡Gracias! Recibimos tu comprobante y quedó en revisión. ' +
      'Te confirmaremos por este medio cuando sea validado.'
  );
}
