export const MAX_MESSAGE_LENGTH = 1000;
export const MAX_HISTORY_ITEMS = 6;
export const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
export const RATE_LIMIT_MAX_REQUESTS = 10;

const requestCounts = new Map();

export function allowAssistantRequest(ip, now = Date.now()) {
  let entry = requestCounts.get(ip);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };
  }
  if (entry.count >= RATE_LIMIT_MAX_REQUESTS) {
    requestCounts.set(ip, entry);
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }
  entry.count += 1;
  requestCounts.set(ip, entry);

  if (requestCounts.size > 10000) {
    for (const [key, value] of requestCounts) {
      if (value.resetAt <= now || requestCounts.size > 9000) requestCounts.delete(key);
      if (requestCounts.size <= 9000) break;
    }
  }
  return { allowed: true, retryAfterSeconds: 0 };
}
