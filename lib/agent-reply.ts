/**
 * Guards that stop a raw model envelope ever reaching the chat bubble.
 *
 * Every assistant turn is supposed to be a JSON envelope that the UI renders
 * as components. When the model mis-writes that JSON the parser cannot build
 * the envelope, and the naive fallback - show the text - puts the whole blob
 * on screen as if it were a reply.
 *
 * Deliberately dependency-free (no zod, no server imports) so the same checks
 * run in the route handler and in the browser, including over turns that were
 * stored before this existed.
 */

/** Shown when nothing readable can be recovered from a reply. */
export const UNREADABLE_REPLY =
  "I had trouble formatting that reply. Could you ask me again?";

/**
 * Whether this text is a model envelope rather than something to read.
 *
 * Checks for the envelope's own field names, so ordinary prose that merely
 * contains a brace is not swallowed.
 */
export function looksLikeEnvelope(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return false;

  return /"(type|message|suggestedTools|routine|selection|question|state)"\s*:/.test(
    trimmed
  );
}

/**
 * Pulls the human sentence out of an envelope that would not parse.
 *
 * The prose the model wrote for the user is usually intact even when the
 * structure around it is broken, so showing it beats showing nothing - the
 * turn loses its card, not its meaning.
 */
export function salvageMessage(text: string): string | null {
  const match = /"message"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(text);
  if (!match) return null;

  try {
    // Round-trips the escapes (\n, \", \\) the model wrote.
    const decoded = JSON.parse(`"${match[1]}"`);
    const trimmed = typeof decoded === "string" ? decoded.trim() : "";

    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

/**
 * What to actually render for a turn that has no structured response.
 *
 * Plain text passes through untouched; an envelope is reduced to its message,
 * or to a plain apology when even that cannot be read.
 */
export function toDisplayText(content: string): string {
  if (!looksLikeEnvelope(content)) return content;

  return salvageMessage(content) ?? UNREADABLE_REPLY;
}

/**
 * Repairs the JSON mistakes models actually make, returning each distinct
 * attempt. Nothing here guesses at meaning - these are structural fixes only.
 */
export function repairCandidates(text: string): string[] {
  const attempts: string[] = [];
  const add = (value: string) => {
    if (value !== text && !attempts.includes(value)) attempts.push(value);
  };

  // A value used as the next key: {"type":"routine":{...}} was meant to be
  // {"type":"confirmation_required","routine":{...}}. The structure is
  // restored here; `type` itself is corrected when the envelope is read.
  const keyAsValue = text.replace(
    /("[A-Za-z_]+"\s*:\s*"([A-Za-z_][A-Za-z0-9_]*)")\s*:/g,
    '$1,"$2":'
  );
  add(keyAsValue);

  // Trailing commas before a closing brace or bracket.
  const noTrailingCommas = keyAsValue.replace(/,(\s*[}\]])/g, "$1");
  add(noTrailingCommas);

  return attempts;
}
