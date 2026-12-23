import { readDatabase, updateDatabase } from './jsonDb.js';

function sessionKey(from) {
  return String(from ?? '').trim();
}

const MAX_SESSION_HISTORY = 30;
const TRANSIENT_HISTORY_STATES = new Set(['START', 'CRISIS_ESCALATED']);

function snapshotSession(session) {
  return {
    state: session.state,
    data: session.data ?? {},
    editField: session.editField ?? null
  };
}

function buildHistory(current, nextState, patch) {
  if (patch.history !== undefined) {
    return Array.isArray(patch.history) ? patch.history.slice(-MAX_SESSION_HISTORY) : [];
  }

  const history = Array.isArray(current?.history) ? [...current.history] : [];

  if (
    current?.state &&
    nextState &&
    nextState !== current.state &&
    !TRANSIENT_HISTORY_STATES.has(current.state)
  ) {
    history.push(snapshotSession(current));
    while (history.length > MAX_SESSION_HISTORY) history.shift();
  }

  return history;
}

export function getSession(from) {
  if (!from) return undefined;
  const db = readDatabase();
  return db.sessions[sessionKey(from)];
}

export function setSession(
  from,
  {
    state = null,
    data = {},
    editField = null,
    history,
    lastActivityAt,
    reminderSentAt
  } = {}
) {
  if (!from) return undefined;

  const key = sessionKey(from);
  let session;

  updateDatabase((db) => {
    const current = db.sessions[key];
    session = {
      state,
      data,
      updatedAt: new Date().toISOString(),
      editField,
      history: buildHistory(current, state, { history }),
      lastActivityAt:
        lastActivityAt !== undefined
          ? lastActivityAt
          : current?.lastActivityAt ?? null,
      reminderSentAt:
        reminderSentAt !== undefined
          ? reminderSentAt
          : current?.reminderSentAt ?? null
    };

    db.sessions[key] = session;
  });

  return session;
}

export function updateSession(from, patch = {}) {
  if (!from) return undefined;

  const key = sessionKey(from);
  let session;

  updateDatabase((db) => {
    const current = db.sessions[key];
    const nextState = patch.state !== undefined ? patch.state : current?.state ?? null;

    session = {
      state: nextState,
      data: patch.data !== undefined ? patch.data : current?.data ?? {},
      updatedAt: new Date().toISOString(),
      editField:
        patch.editField !== undefined ? patch.editField : current?.editField ?? null,
      history: buildHistory(current, nextState, patch),
      lastActivityAt:
        patch.lastActivityAt !== undefined
          ? patch.lastActivityAt
          : current?.lastActivityAt ?? null,
      reminderSentAt:
        patch.reminderSentAt !== undefined
          ? patch.reminderSentAt
          : current?.reminderSentAt ?? null
    };

    db.sessions[key] = session;
  });

  return session;
}

export function restorePreviousSession(from) {
  if (!from) return undefined;

  const key = sessionKey(from);
  let restored;

  updateDatabase((db) => {
    const current = db.sessions[key];
    if (!current) return;

    const history = Array.isArray(current.history) ? [...current.history] : [];
    const previous = history.pop();
    if (!previous?.state) return;

    restored = {
      state: previous.state,
      data: previous.data ?? {},
      editField: previous.editField ?? null,
      updatedAt: new Date().toISOString(),
      history,
      lastActivityAt: current.lastActivityAt ?? null,
      reminderSentAt: current.reminderSentAt ?? null
    };

    db.sessions[key] = restored;
  });

  return restored;
}

export function clearSession(from) {
  if (!from) return false;

  const key = sessionKey(from);
  return updateDatabase((db) => {
    const existed = Object.prototype.hasOwnProperty.call(db.sessions, key);
    delete db.sessions[key];
    return existed;
  });
}

export function markSessionActivity(from, at = new Date().toISOString()) {
  if (!from) return undefined;

  const key = sessionKey(from);
  let session;

  updateDatabase((db) => {
    const current = db.sessions[key];
    if (!current) return;

    session = {
      ...current,
      lastActivityAt: at,
      reminderSentAt: null,
      updatedAt: new Date().toISOString()
    };
    db.sessions[key] = session;
  });

  return session;
}

export function markReminderSent(from, at = new Date().toISOString()) {
  if (!from) return undefined;

  const key = sessionKey(from);
  let session;

  updateDatabase((db) => {
    const current = db.sessions[key];
    if (!current) return;

    session = {
      ...current,
      reminderSentAt: at
    };
    db.sessions[key] = session;
  });

  return session;
}

export function getPolicyAcceptedAt(from) {
  if (!from) return null;
  const db = readDatabase();
  return db.policyAcceptances[sessionKey(from)] ?? null;
}

export function markPolicyAccepted(from, acceptedAt = new Date().toISOString()) {
  if (!from) return null;

  const key = sessionKey(from);
  updateDatabase((db) => {
    db.policyAcceptances[key] = acceptedAt;
  });
  return acceptedAt;
}
