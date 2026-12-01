import { z } from "zod";

import {
  UNREADABLE_REPLY,
  looksLikeEnvelope,
  repairCandidates,
  salvageMessage,
} from "@/lib/agent-reply";

/**
 * The conversation contract between the agent and the Generative UI.
 *
 * Every assistant turn is one of a few structured states rather than free
 * text, so the client can render buttons, pickers and cards instead of
 * asking the user to type answers.
 */

export const routineSchema = z.object({
  name: z.string(),
  goal: z.string(),

  // Generated for this routine only.
  instructions: z.string(),

  schedule: z.object({
    startDate: z.string(), // YYYY-MM-DD
    time: z.string(), // HH:mm
    timezone: z.string(), // America/New_York
    frequency: z.enum(["once", "daily", "weekly", "monthly"]),
    weekDays: z
      .array(z.enum(["MO", "TU", "WE", "TH", "FR", "SA", "SU"]))
      .default([]),
  }),

  tools: z
    .array(
      z.object({
        slug: z.string(),
        reason: z.string(),
      })
    )
    .default([]),
});

/**
 * A request to run one saved routine now.
 *
 * Singular by design: the agent may start one routine per turn, never a
 * batch, so "run all my routines" has to be asked again one at a time.
 */
export const runRoutineSchema = z.object({
  /** Must be an id from the routine list given in the instructions. */
  routineId: z.string(),
  /** Echoed back for the confirmation line; never trusted as the key. */
  name: z.string().default("").catch(""),
});

/** A tool the agent needs but cannot execute yet. */
export const suggestedToolSchema = z.object({
  slug: z.string(),
  reason: z.string(),
});

/** One choice in a `selection_required` turn. */
export const selectionOptionSchema = z.object({
  /** Stable id from backend data; echoed back untouched when chosen. */
  id: z.string(),
  label: z.string(),
  description: z.string().optional(),
});

export const selectionSchema = z.object({
  /** Which field is being filled, e.g. "channel" or "frequency". */
  field: z.string(),
  prompt: z.string(),
  options: z.array(selectionOptionSchema).default([]),
  /** Whether the user may type their own value instead of picking. */
  allowCustom: z.boolean().default(false),
});

/** At most one question per turn - never a questionnaire. */
export const questionSchema = z.object({
  id: z.string(),
  question: z.string(),
  /** 2-5 quick replies, rendered as buttons. */
  suggestions: z.array(z.string()).default([]),
});

/** An inferred value the agent is proceeding with, surfaced before saving. */
export const assumptionSchema = z.object({
  field: z.string(),
  // Models write arrays and numbers here as readily as strings.
  value: z.coerce.string(),
});

/**
 * Workflow state carried between turns so the agent never re-asks for
 * something it already has.
 */
export const workflowStateSchema = z.object({
  /**
   * Values gathered so far, e.g. { time: "09:00", weekDays: ["MO","TU"] }.
   * Deliberately untyped: the agent decides what belongs here, and a stray
   * array must not invalidate the whole turn.
   */
  collected: z.record(z.string(), z.unknown()).default({}),
  /** Fields still missing. */
  pending: z.array(z.string()).default([]),
  /** Defaults the agent chose rather than asked about. */
  assumptions: z.array(assumptionSchema).default([]),
  /** Short label for the current step, for debugging and resumption. */
  step: z.string().default(""),
});

export const AGENT_RESPONSE_TYPES = [
  "message",
  "connection_required",
  "selection_required",
  "clarification_required",
  "confirmation_required",
  "routine_run_requested",
  "completed",
] as const;

const EMPTY_STATE = {
  collected: {},
  pending: [],
  assumptions: [],
  step: "",
};

/**
 * Only `type` and `message` are required. Every other branch uses `.catch()`
 * so one malformed sub-object degrades that section alone instead of throwing
 * the entire turn away and falling back to raw JSON on screen.
 */
export const agentResponseSchema = z.object({
  type: z.enum(AGENT_RESPONSE_TYPES),
  /** Always present - what the user reads. */
  message: z.string(),
  /** connection_required: tools that need authorizing first. */
  suggestedTools: z.array(suggestedToolSchema).default([]).catch([]),
  /** selection_required: one picker built from real backend data. */
  selection: selectionSchema.nullable().default(null).catch(null),
  /** clarification_required: exactly one question. */
  question: questionSchema.nullable().default(null).catch(null),
  /** confirmation_required / completed: the routine being confirmed. */
  routine: routineSchema.nullable().default(null).catch(null),
  /** routine_run_requested: the saved routine to start now. */
  runRoutine: runRoutineSchema.nullable().default(null).catch(null),
  state: workflowStateSchema.default(EMPTY_STATE).catch(EMPTY_STATE),
});

export type AgentResponse = z.infer<typeof agentResponseSchema>;
export type AgentResponseType = AgentResponse["type"];
export type RoutineDraft = z.infer<typeof routineSchema>;
export type SuggestedTool = z.infer<typeof suggestedToolSchema>;
export type SelectionPrompt = z.infer<typeof selectionSchema>;
export type SelectionOption = z.infer<typeof selectionOptionSchema>;
export type AgentQuestion = z.infer<typeof questionSchema>;
export type WorkflowState = z.infer<typeof workflowStateSchema>;
export type Assumption = z.infer<typeof assumptionSchema>;

/** Used when the model returns prose instead of JSON. */
export const plainMessageResponse = (message: string): AgentResponse => ({
  type: "message",
  message,
  suggestedTools: [],
  selection: null,
  question: null,
  routine: null,
  runRoutine: null,
  state: { collected: {}, pending: [], assumptions: [], step: "" },
});

/**
 * Picks the type when the model omitted it or invented one.
 *
 * The shape of the payload is a reliable signal: a turn carrying a routine is
 * a confirmation, one carrying tools to authorise is a connection request,
 * and so on. Inferring beats discarding an otherwise complete envelope.
 */
function inferType(record: Record<string, unknown>): AgentResponseType {
  const isObject = (value: unknown) =>
    Boolean(value) && typeof value === "object" && !Array.isArray(value);

  if (isObject(record.runRoutine)) return "routine_run_requested";
  if (isObject(record.routine)) return "confirmation_required";
  if (Array.isArray(record.suggestedTools) && record.suggestedTools.length > 0) {
    return "connection_required";
  }
  if (isObject(record.selection)) return "selection_required";
  if (isObject(record.question)) return "clarification_required";

  return "message";
}

/** Replaces a missing or unrecognised `type` with one the UI can render. */
function normaliseEnvelope(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;

  const record = { ...(value as Record<string, unknown>) };
  const type = record.type;

  const isKnown =
    typeof type === "string" &&
    (AGENT_RESPONSE_TYPES as readonly string[]).includes(type);

  if (!isKnown) record.type = inferType(record);

  return record;
}

/** One parse attempt: JSON, then normalisation, then the schema. */
function tryEnvelope(candidate: string): AgentResponse | null {
  let value: unknown;

  try {
    value = JSON.parse(candidate);
  } catch {
    return null;
  }

  const parsed = agentResponseSchema.safeParse(normaliseEnvelope(value));
  return parsed.success ? parsed.data : null;
}

/**
 * Turns the model's output into an envelope the UI can render.
 *
 * Models wrap JSON in prose or code fences, and sometimes mis-write the JSON
 * itself, so this tries in order: the fenced block, the raw text, the outer
 * braces, and structural repairs of each. Only then does it give up.
 *
 * The one thing it will never do is hand the raw envelope back as the
 * message. That text is machine output; showing it to the user is worse than
 * admitting the turn could not be read.
 */
export function parseAgentResponse(raw: string): AgentResponse {
  const text = raw.trim();
  if (!text) return plainMessageResponse("");

  const sources: string[] = [];

  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) sources.push(fenced[1].trim());

  sources.push(text);

  const firstBrace = text.indexOf("{");
  const lastBrace = text.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    sources.push(text.slice(firstBrace, lastBrace + 1));
  }

  for (const source of sources) {
    const direct = tryEnvelope(source);
    if (direct) return direct;

    for (const repaired of repairCandidates(source)) {
      const fixed = tryEnvelope(repaired);

      if (fixed) {
        console.warn(
          "[agent] repaired malformed JSON from the model; type:",
          fixed.type
        );
        return fixed;
      }
    }
  }

  // Nothing parsed. Recover the prose the model wrote for the user, so the
  // turn loses its card rather than its meaning.
  const salvaged = salvageMessage(text);

  if (salvaged) {
    console.warn("[agent] unparseable envelope; salvaged the message only");
    return plainMessageResponse(salvaged);
  }

  if (looksLikeEnvelope(text)) {
    console.error("[agent] unreadable envelope, nothing to salvage:", text.slice(0, 400));
    return plainMessageResponse(UNREADABLE_REPLY);
  }

  // Genuine prose - the model answered without the envelope.
  return plainMessageResponse(text);
}
