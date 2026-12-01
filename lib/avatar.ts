/**
 * DiceBear avatars for Orbit agents.
 * https://api.dicebear.com/11.x/bottts/svg?seed=<seed>
 */
const DICEBEAR_BASE = "https://api.dicebear.com/11.x/bottts/svg";

/** Build the avatar URL for a given seed. */
export const agentAvatarUrl = (seed: string) =>
  `${DICEBEAR_BASE}?seed=${encodeURIComponent(seed)}`;

/** Random 8-character seed, e.g. "qjszzxjv". */
export const randomAvatarSeed = () =>
  Math.random().toString(36).slice(2, 10).padEnd(8, "x");
