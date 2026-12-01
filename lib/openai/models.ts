/**
 * Which model runs which kind of work.
 *
 * Two jobs, two models: driving the VM desktop is a long loop of short,
 * mechanical decisions, so it gets the cheapest model; everything else -
 * conversation, routine drafting, tool choice - gets the better one.
 *
 * Both are overridable by environment variable, because a model id is the
 * thing most likely to change underneath this code.
 */

export type ModelTask = "vm" | "default";

/** Used when OPENAI_API_KEY is set. */
export const OPENAI_MODELS: Record<ModelTask, string> = {
  vm: process.env.VM_MODEL || "gpt-5.1-nano",
  default: process.env.AGENT_MODEL || "gpt-5.1-mini",
};

/**
 * The fallback provider.
 *
 * `deepseek-chat` supports function calling; `deepseek-reasoner` does not, so
 * it must never be used here.
 */
export const DEEPSEEK_BASE_URL = "https://api.deepseek.com/v1";
export const DEEPSEEK_TOOL_CALLING_MODEL = "deepseek-chat";

export const DEEPSEEK_MODELS: Record<ModelTask, string> = {
  vm: process.env.DEEPSEEK_MODEL || DEEPSEEK_TOOL_CALLING_MODEL,
  default: process.env.DEEPSEEK_MODEL || DEEPSEEK_TOOL_CALLING_MODEL,
};

export const hasOpenAI = () => Boolean(process.env.OPENAI_API_KEY);

/**
 * Which provider to use.
 *
 * DeepSeek unless `MODEL_PROVIDER=openai` is set explicitly. Deliberately not
 * "whichever key happens to be present": the OpenAI model ids above could not
 * be confirmed to exist, so merely adding an OpenAI key for something else
 * must not silently move every agent onto a model that may 404.
 */
export const useOpenAI = () =>
  process.env.MODEL_PROVIDER === "openai" && hasOpenAI();

/** The provider actually in use. */
export function resolveProvider() {
  if (useOpenAI()) {
    return {
      name: "openai" as const,
      apiKey: process.env.OPENAI_API_KEY as string,
      baseURL: process.env.OPENAI_BASE_URL || undefined,
      models: OPENAI_MODELS,
    };
  }

  return {
    name: "deepseek" as const,
    apiKey: process.env.DEEPSEEK_API_KEY ?? "",
    baseURL: process.env.DEEPSEEK_BASE_URL || DEEPSEEK_BASE_URL,
    models: DEEPSEEK_MODELS,
  };
}

/** The model id for a task, under whichever provider is configured. */
export function modelFor(task: ModelTask = "default"): string {
  return resolveProvider().models[task];
}
