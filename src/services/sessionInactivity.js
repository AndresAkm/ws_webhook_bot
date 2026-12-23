import { config } from '../config/env.js';
import { sendTextMessage } from './whatsapp.js';
import { readDatabase } from '../store/jsonDb.js';
import {
  getSession,
  clearSession,
  markSessionActivity,
  markReminderSent
} from '../store/sessionStore.js';
import { STATES } from '../handlers/flowConfig.js';
import { routeStart } from '../handlers/startRouter.js';
import { sendResumePrompt } from '../handlers/backNavigation.js';
import { redactString } from '../utils/redact.js';

const timers = new Map();

const REMINDER_TEXT =
  '¿Sigues ahí? Para continuar, elige una opción de las que te muestro o responde la última pregunta. ' +
  'Si no recibimos respuesta, cerraremos esta conversación por inactividad.';

const CLOSE_TEXT =
  'Cerramos esta conversación por inactividad. Volvemos al inicio para que puedas retomar cuando quieras.';

const UNTRACKABLE_STATES = new Set([
  STATES.CRISIS_ESCALATED,
  STATES.HUMAN_HANDOFF,
  STATES.WAITING_DAVID_MATCH,
  STATES.WEB_FORM_PENDING
]);

function isTrackable(session) {
  return Boolean(session?.state && !UNTRACKABLE_STATES.has(session.state));
}

function logError(action, from, error) {
  console.error(`[inactivity] ${action} failed`, {
    from,
    message: redactString(error?.message ?? String(error)),
    code: error?.code,
    status: error?.status
  });
}

function cancelTimerEntry(entry) {
  if (!entry) return;
  if (entry.reminderTimer) clearTimeout(entry.reminderTimer);
  if (entry.closeTimer) clearTimeout(entry.closeTimer);
}

function scheduleTimeout(callback, delay) {
  const timer = setTimeout(callback, Math.max(0, delay));
  timer.unref?.();
  return timer;
}

export function cancelInactivityTimer(from) {
  if (!from) return;
  const entry = timers.get(from);
  if (entry) cancelTimerEntry(entry);
  timers.delete(from);
}

async function sendReminder(from, expectedActivityAt) {
  const session = getSession(from);
  if (!isTrackable(session) || session.reminderSentAt) return;
  if ((session.lastActivityAt ?? null) !== expectedActivityAt) return;

  markReminderSent(from);
  console.log('[inactivity] Reminder sent', { from, state: session.state });

  try {
    await sendTextMessage(from, REMINDER_TEXT);
    await sendResumePrompt(from, session);
  } catch (error) {
    logError('Reminder send', from, error);
  }
}

async function closeInactiveSession(from, expectedActivityAt) {
  cancelInactivityTimer(from);

  const session = getSession(from);
  if (!isTrackable(session)) return;
  if ((session.lastActivityAt ?? null) !== expectedActivityAt) return;

  console.log('[inactivity] Session closed due to inactivity', {
    from,
    previousState: session.state
  });

  try {
    await sendTextMessage(from, CLOSE_TEXT);
  } catch (error) {
    logError('Close notification', from, error);
  }

  try {
    clearSession(from);
    await routeStart(from);
  } catch (error) {
    logError('Reset after inactivity', from, error);
  }
}

function scheduleSessionTimers(from, session, now = Date.now()) {
  cancelInactivityTimer(from);
  if (!isTrackable(session)) return;

  const parsedActivity = Date.parse(session.lastActivityAt ?? '');
  const baseTime = Number.isFinite(parsedActivity) ? parsedActivity : now;
  const reminderAt = baseTime + config.sessionInactivityReminderMs;
  const closeAt = baseTime + config.sessionInactivityCloseMs;
  const expectedActivityAt = session.lastActivityAt ?? null;
  const entry = { reminderTimer: null, closeTimer: null };
  timers.set(from, entry);

  const stillCurrent = () => {
    const current = getSession(from);
    return (
      isTrackable(current) &&
      (current.lastActivityAt ?? null) === expectedActivityAt
    );
  };

  const runReminder = () => {
    if (!stillCurrent()) return;
    void sendReminder(from, expectedActivityAt);
  };

  const runClose = () => {
    if (!stillCurrent()) return;
    void closeInactiveSession(from, expectedActivityAt);
  };

  if (now >= closeAt) {
    entry.closeTimer = scheduleTimeout(runClose, 0);
    return;
  }

  if (!session.reminderSentAt) {
    entry.reminderTimer = scheduleTimeout(runReminder, reminderAt - now);
  }
  entry.closeTimer = scheduleTimeout(runClose, closeAt - now);
}

export function armInactivityTimer(from) {
  if (!from) return;
  cancelInactivityTimer(from);

  const session = getSession(from);
  if (!isTrackable(session)) return;

  const touched = markSessionActivity(from);
  if (!touched) return;
  scheduleSessionTimers(from, touched, Date.now());
}

export function startInactivityScheduler() {
  const db = readDatabase();
  const now = Date.now();

  for (const [from, session] of Object.entries(db.sessions ?? {})) {
    if (!isTrackable(session) || !session.lastActivityAt) continue;
    scheduleSessionTimers(from, session, now);
  }

  return timers.size;
}

export function stopInactivityScheduler() {
  for (const from of [...timers.keys()]) {
    cancelInactivityTimer(from);
  }
}
