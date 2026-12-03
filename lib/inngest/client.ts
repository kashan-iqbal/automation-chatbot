import { Inngest } from 'inngest';

// Create an Inngest client to send and receive events
export const inngest = new Inngest({
  id: 'fastnext-app',
  eventKey: process.env.INNGEST_EVENT_KEY,
});

/**
 * Whether a real event key is configured.
 *
 * The placeholder from `.env.example` is a non-empty string, so a plain
 * truthiness check passes and the failure only shows up later as a bare
 * "401 Event key not found" from Inngest - with nothing pointing at the
 * cause. Treat a placeholder as missing.
 */
export function isInngestConfigured(): boolean {
  const key = process.env.INNGEST_EVENT_KEY?.trim();

  if (!key) return false;

  return !/^(your[_-]|placeholder|changeme)|_here$/i.test(key);
}
