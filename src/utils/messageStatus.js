// Meta delivery status ordering. Webhooks can arrive out of order
// (e.g. "read" before "sent"), so consumers must never move a message
// backwards when persisting its state.
//
// TODO: When the database is connected (Supabase/PostgreSQL), replace the
// in-memory tracker below with an atomic update guarded by this hierarchy,
// e.g. `UPDATE messages SET status = $1 WHERE id = $2 AND status_rank < $3`.

export const STATUS_RANK = Object.freeze({
  sent: 1,
  delivered: 2,
  read: 3
});

// Terminal statuses are not part of the ordering; once a message fails or is
// deleted it should not move to sent/delivered/read.
const TERMINAL_STATUSES = new Set(['failed', 'deleted']);

export function getStatusRank(status) {
  return STATUS_RANK[status] ?? 0;
}

/**
 * Decides whether an incoming status should replace the stored one.
 * @param {string|undefined|null} currentStatus
 * @param {string} incomingStatus
 * @returns {boolean}
 */
export function shouldApplyStatus(currentStatus, incomingStatus) {
  if (!incomingStatus) return false;
  if (TERMINAL_STATUSES.has(currentStatus)) return false;
  if (TERMINAL_STATUSES.has(incomingStatus)) return true;
  if (!currentStatus) return true;

  const currentRank = getStatusRank(currentStatus);
  const incomingRank = getStatusRank(incomingStatus);

  // Unknown statuses only apply if we have nothing better yet.
  if (incomingRank === 0) return currentRank === 0 && currentStatus !== incomingStatus;

  return incomingRank > currentRank;
}

/**
 * Small bounded in-memory tracker so logs can show "previous -> incoming".
 * TODO: Replace with the database-backed status column in production.
 */
export function createStatusTracker(maxEntries = 1000) {
  const latestByMessageId = new Map();

  return {
    get(messageId) {
      return latestByMessageId.get(messageId) ?? null;
    },
    set(messageId, status) {
      if (!messageId) return;
      // Refresh insertion order so the oldest entry is evicted first.
      latestByMessageId.delete(messageId);
      latestByMessageId.set(messageId, status);
      if (latestByMessageId.size > maxEntries) {
        latestByMessageId.delete(latestByMessageId.keys().next().value);
      }
    },
    size() {
      return latestByMessageId.size;
    }
  };
}
