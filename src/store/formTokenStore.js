import { randomBytes } from 'node:crypto';
import { config } from '../config/env.js';
import { updateDatabase } from './jsonDb.js';

function normalizeWaId(waId) {
  return String(waId ?? '').replace(/\D/g, '');
}

export function createFormToken({
  waId,
  tipoProceso,
  patientId = null,
  nombre = null,
  ttlMs = config.formTokenTtlMs
}) {
  const token = randomBytes(24).toString('hex');
  const now = Date.now();
  const record = {
    token,
    waId: normalizeWaId(waId),
    tipoProceso,
    patientId,
    nombre,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + ttlMs).toISOString(),
    usedAt: null
  };

  updateDatabase((db) => {
    const nowMs = Date.now();
    db.formTokens = (db.formTokens ?? []).filter(
      (item) => !item.usedAt && Date.parse(item.expiresAt) > nowMs
    );
    db.formTokens.push(record);
  });

  return { ...record };
}

export function consumeFormToken(rawToken) {
  const token = typeof rawToken === 'string' ? rawToken.trim() : '';
  if (!token) return { status: 'not_found' };

  let outcome = { status: 'not_found' };

  updateDatabase((db) => {
    const record = (db.formTokens ?? []).find((item) => item.token === token);
    if (!record) {
      outcome = { status: 'not_found' };
      return;
    }
    if (record.usedAt) {
      outcome = { status: 'used', record: { ...record } };
      return;
    }
    if (!Number.isFinite(Date.parse(record.expiresAt)) || Date.parse(record.expiresAt) <= Date.now()) {
      outcome = { status: 'expired', record: { ...record } };
      return;
    }

    record.usedAt = new Date().toISOString();
    outcome = { status: 'ok', record: { ...record } };
  });

  return outcome;
}
