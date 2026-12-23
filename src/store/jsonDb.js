import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA_DIR = fileURLToPath(new URL('../../data/', import.meta.url));
const DB_FILE = join(DATA_DIR, 'db.json');
const SEED_FILE = fileURLToPath(new URL('./db.seed.json', import.meta.url));

function normalizeDatabase(raw) {
  const db = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};

  db.users = Array.isArray(db.users) ? db.users : [];
  db.sessions =
    db.sessions && typeof db.sessions === 'object' && !Array.isArray(db.sessions)
      ? db.sessions
      : {};
  db.policyAcceptances =
    db.policyAcceptances &&
    typeof db.policyAcceptances === 'object' &&
    !Array.isArray(db.policyAcceptances)
      ? db.policyAcceptances
      : {};
  db.submissions = Array.isArray(db.submissions) ? db.submissions : [];
  db.formTokens = Array.isArray(db.formTokens) ? db.formTokens : [];

  return db;
}

function readSeed() {
  return normalizeDatabase(JSON.parse(readFileSync(SEED_FILE, 'utf8')));
}

function writeDatabase(db) {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(DB_FILE, `${JSON.stringify(db, null, 2)}\n`, 'utf8');
  return db;
}

function createDatabaseFromSeed() {
  return writeDatabase(readSeed());
}

export function readDatabase() {
  if (!existsSync(DB_FILE)) return createDatabaseFromSeed();

  let raw;
  try {
    raw = JSON.parse(readFileSync(DB_FILE, 'utf8'));
  } catch (error) {
    throw new Error(`Invalid JSON database at ${DB_FILE}: ${error.message}`);
  }

  return normalizeDatabase(raw);
}

export function updateDatabase(mutator) {
  const db = readDatabase();
  const result = mutator(db);
  writeDatabase(db);
  return result;
}

export function resetDatabase() {
  return createDatabaseFromSeed();
}

export function ensureDatabase() {
  return readDatabase();
}

export { DB_FILE };
