/**
 * Bounded in-memory idempotency cache: messageId -> first-seen timestamp.
 * Protects against Meta retrying the same delivery (and duplicate events in
 * the same payload) while keeping memory usage capped.
 *
 * TODO: Replace with a persistent store (Supabase/PostgreSQL unique constraint
 * on message_id, or Redis SETNX + TTL) so retries are also deduplicated across
 * restarts and multiple instances.
 */
export function createIdempotencyCache({ ttlMs = 10 * 60 * 1000, maxEntries = 2000 } = {}) {
  const seen = new Map();

  function pruneExpired(now) {
    for (const [messageId, seenAt] of seen) {
      // Map preserves insertion order by first-seen time.
      if (now - seenAt <= ttlMs) break;
      seen.delete(messageId);
    }
  }

  return {
    /**
     * Returns true when the messageId was already processed (duplicate).
     * Otherwise records it and returns false.
     */
    checkAndRecord(messageId, now = Date.now()) {
      if (!messageId) return false;

      pruneExpired(now);

      if (seen.has(messageId)) {
        return true;
      }

      seen.set(messageId, now);

      if (seen.size > maxEntries) {
        seen.delete(seen.keys().next().value);
      }
      return false;
    },
    size() {
      return seen.size;
    }
  };
}
