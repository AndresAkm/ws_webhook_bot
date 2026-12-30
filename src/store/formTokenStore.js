import { randomBytes } from 'node:crypto';
import { config } from '../config/env.js';
import { readDatabase, updateDatabase } from './jsonDb.js';

function normalizeWaId(waId) {
  return String(waId ?? '').replace(/\D/g, '');
}

function asText(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function classifyToken(record, nowMs) {
  if (!record) return { status: 'not_found' };
  if (record.usedAt) return { status: 'used', record: { ...record } };
  if (!Number.isFinite(Date.parse(record.expiresAt)) || Date.parse(record.expiresAt) <= nowMs) {
    return { status: 'expired', record: { ...record } };
  }
  return { status: 'ok', record: { ...record } };
}

export function createFormToken({
  waId,
  tipoProceso,
  patientId = null,
  nombre = null,
  empresa = null,
  terapia = null,
  terapiaId = null,
  ttlMs = config.formTokenTtlMs
}) {
  const token = randomBytes(24).toString('hex');
  const now = Date.now();
  const record = {
    token,
    waId: normalizeWaId(waId),
    tipoProceso,
    patientId,
    nombre: asText(nombre),
    empresa: asText(empresa),
    terapia: asText(terapia),
    terapiaId: asText(terapiaId),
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

export function peekFormToken(rawToken) {
  const token = typeof rawToken === 'string' ? rawToken.trim() : '';
  if (!token) return { status: 'not_found' };

  const db = readDatabase();
  const record = (db.formTokens ?? []).find((item) => item.token === token);
  return classifyToken(record, Date.now());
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
