// Mock del backend privado de la web para las respuestas del formulario.
// Se guarda en data/private-forms.json (ignorado por git) y NUNCA se mezcla con
// las sesiones de WhatsApp ni se imprime en logs.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA_DIR = fileURLToPath(new URL('../../data/', import.meta.url));
const PRIVATE_FORMS_FILE = join(DATA_DIR, 'private-forms.json');

function normalizeStore(raw) {
  const store = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  store.submissions = Array.isArray(store.submissions) ? store.submissions : [];
  return store;
}

function readStore() {
  if (!existsSync(PRIVATE_FORMS_FILE)) return normalizeStore({});

  try {
    return normalizeStore(JSON.parse(readFileSync(PRIVATE_FORMS_FILE, 'utf8')));
  } catch (error) {
    throw new Error(`Invalid private form store at ${PRIVATE_FORMS_FILE}: ${error.message}`);
  }
}

function writeStore(store) {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(PRIVATE_FORMS_FILE, `${JSON.stringify(store, null, 2)}\n`, 'utf8');
}

export function upsertPrivateFormSubmission(record) {
  const store = readStore();
  const index = store.submissions.findIndex((item) => item.token === record.token);
  if (index >= 0) {
    store.submissions[index] = { ...store.submissions[index], ...record };
  } else {
    store.submissions.push(record);
  }
  writeStore(store);
  return { ...record };
}

export { PRIVATE_FORMS_FILE };
