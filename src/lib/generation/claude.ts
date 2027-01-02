import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { classifyError, type CallFailure, type FailureCode } from "./failures";
import { MAX_OUTPUT_TOKENS } from "./limits";
import { costMicros, type ModelId } from "./models";
import { outputSchema, readDocumentReply, readReply } from "./schema";
import type { ClaudePart, ClaudeText } from "./sections";
import type { Evidence } from "./sources";

export type Usage = { inputTokens: number; outputTokens: number; costMicros: number };
export type CallResult = { usage?: Usage; requestId?: string } & ({ ok: true; text: Partial<ClaudeText>; evidence?: Evidence } | ({ ok: false } & CallFailure));

export type ClaudeSettings = { apiKey: string; model: ModelId; baseURL?: string };

/**
 * Only a pretend server on this computer may replace the real one. Any other address in the
 * environment is ignored, so client details and the key cannot be sent somewhere else.
 */
export function claudeAddress(override: string | undefined): string {
  return override && /^http:\/\/(127\.0\.0\.1|localhost):\d+\/?$/.test(override) ? override : "https://api.anthropic.com";
}

/** The SDK's own logging could print client text, so it is off whatever the environment says. */
export const claudeClient = (settings: Omit<ClaudeSettings, "model">, timeoutMs: number) =>
  new Anthropic({ apiKey: settings.apiKey, authToken: null, baseURL: claudeAddress(settings.baseURL), maxRetries: 0, timeout: timeoutMs, logLevel: "off" });

/** One call. Retries are decided by the caller, which knows how much time is left. */
export async function callClaude(settings: ClaudeSettings, system: string, user: string, parts: readonly ClaudePart[], timeLeftMs: number, withDocuments = false): Promise<CallResult> {
  // The SDK refuses a fraction of a millisecond.
  const budgetMs = Math.max(Math.floor(timeLeftMs), 1);
  let replyStarted = false;
  const client = claudeClient(settings, budgetMs);
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), budgetMs);
  try {
    // Streaming keeps the connection active while Claude writes. Nothing is used until it ends.
    const stream = client.messages.stream({
      model: settings.model,
      max_tokens: MAX_OUTPUT_TOKENS,
      system,
      messages: [{ role: "user", content: user }],
      output_config: { effort: "medium", format: { type: "json_schema", schema: outputSchema(parts, withDocuments) } },
    }, { signal: stop.signal });
    stream.on("connect", () => { replyStarted = true; });
    return readMessage(await stream.finalMessage(), settings.model, parts, withDocuments, stream.request_id ?? undefined);
  } catch (error) {
    if (stop.signal.aborted) return { ok: false, code: "timed_out", retry: false, unused: false };
    return { ok: false, ...classifyError(error, replyStarted) };
  } finally {
    clearTimeout(timer);
  }
}

function readMessage(message: Anthropic.Message, model: ModelId, parts: readonly ClaudePart[], withDocuments: boolean, requestId?: string): CallResult {
  const { input_tokens, output_tokens, cache_creation_input_tokens, cache_read_input_tokens } = message.usage;
  // This app never uses the cache, which has other prices. If it appears, the cost is not known.
  const priced = message.model === model && !cache_creation_input_tokens && !cache_read_input_tokens;
  const known = {
    ...(requestId && { requestId }),
    ...(priced && { usage: { inputTokens: input_tokens, outputTokens: output_tokens, costMicros: costMicros(model, input_tokens, output_tokens) } }),
  };
  const failed = (code: FailureCode): CallResult => ({ ok: false, code, retry: false, unused: false, ...known });

  if (message.model !== model) return failed("unexpected_model");
  switch (message.stop_reason) {
    case "end_turn": break;
    case "refusal": return failed("refused");
    case "max_tokens":
    case "model_context_window_exceeded": return failed("cut_off");
    case "schema_enforcement_failed": return failed("wrong_structure");
    default: return failed("incomplete_reply");
  }
  const written = message.content.flatMap((block) => (block.type === "text" ? block.text : [])).join("");
  if (withDocuments) {
    const reply = readDocumentReply(written, parts);
    return reply ? { ok: true, ...reply, ...known } : failed("wrong_structure");
  }
  const text = readReply(written, parts);
  return text ? { ok: true, text, ...known } : failed("wrong_structure");
}
