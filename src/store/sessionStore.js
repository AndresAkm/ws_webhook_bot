import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// In-memory sessions keyed by WhatsApp number ("from").
// Each session: { state, data, updatedAt, editField }.
// editField is set while the user is correcting a single field from the summary.
const sessions = new Map();

const DATA_DIR = fileURLToPath(new URL('../../data/', import.meta.url));
const SUBMISSIONS_FILE = join(DATA_DIR, 'submissions.json');

let writeQueue = Promise.resolve();

export function getSession(from) {
  if (!from) return undefined;
  return sessions.get(from);
}

export function setSession(from, { state = null, data = {}, editField = null } = {}) {
  if (!from) return undefined;

  const session = {
    state,
    data,
    updatedAt: new Date().toISOString(),
    editField
  };

  sessions.set(from, session);
  return session;
}

export function updateSession(from, patch = {}) {
  const current = sessions.get(from);

  return setSession(from, {
    state: patch.state !== undefined ? patch.state : current?.state ?? null,
    data: patch.data !== undefined ? patch.data : current?.data ?? {},
    editField: patch.editField !== undefined ? patch.editField : current?.editField ?? null
  });
}

export function clearSession(from) {
  return sessions.delete(from);
}

/**
 * Appends a submission to data/submissions.json, creating the folder on first
 * write. Writes are serialized so concurrent confirmations never clobber the file.
 */
export function saveSubmission(entry) {
  const record = {
    id: entry?.id || `sub_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    from: entry?.from,
    submittedAt: entry?.submittedAt || new Date().toISOString(),
    data: entry?.data ?? {}
  };

  const task = writeQueue.then(async () => {
    await mkdir(DATA_DIR, { recursive: true });

    let submissions = [];
    try {
      const raw = await readFile(SUBMISSIONS_FILE, 'utf8');
      if (raw.trim()) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          submissions = parsed;
        } else {
          console.warn('[sessionStore] submissions.json is not an array; starting a new list');
        }
      }
    } catch (error) {
      if (error.code !== 'ENOENT') {
        console.warn('[sessionStore] Could not read submissions.json; starting a new list', {
          message: error.message
        });
      }
    }

    submissions.push(record);
    await writeFile(SUBMISSIONS_FILE, `${JSON.stringify(submissions, null, 2)}\n`, 'utf8');
    return record;
  });

  // Keep the queue alive even if one write fails.
  writeQueue = task.catch(() => {});
  return task;
}

export { SUBMISSIONS_FILE };
