import Anthropic from "@anthropic-ai/sdk";

/** Why a run failed, with what the salesperson is told. The code is stored; nothing from the provider is. */
export const failureMessages = {
  not_configured: "Text generation is not set up yet. Contact the administrator.",
  invalid_key: "Claude refused the application's key. Contact the administrator.",
  spending_limit: "The Claude account has reached its spending limit. Contact the administrator.",
  rate_limited: "Claude is receiving too many requests. Wait a minute, then try again.",
  overloaded: "Claude is busy at the moment. Wait a few minutes, then try again.",
  provider_error: "Claude had a problem and did not finish. Try again shortly.",
  connection_failed: "The application could not reach Claude. Try again shortly.",
  timed_out: "Claude took too long, so the request was stopped. Try again.",
  request_rejected: "Claude could not accept this request. Contact the administrator.",
  refused: "Claude declined to write this proposal. Check the call details for sensitive content, then try again.",
  cut_off: "Claude's reply was too long and was cut off, so it was not used. Shorten the call details, then try again.",
  wrong_structure: "Claude's reply did not have the expected sections, so it was not used. Try again.",
  incomplete_reply: "Claude's reply ended early, so it was not used. Try again.",
  unexpected_model: "The reply came from a model this application does not allow, so it was not used. Contact the administrator.",
  internal_error: "The application had a problem while generating the text. Try again shortly.",
  edited_during_generation: "The proposal was edited while the text was being written, so the generated text was discarded. Your edit was kept.",
} as const;

export type FailureCode = keyof typeof failureMessages;

export const messageFor = (code: string | null) =>
  code && Object.hasOwn(failureMessages, code) ? failureMessages[code as FailureCode] : failureMessages.internal_error;

export type CallFailure = {
  code: FailureCode;
  retry: boolean;
  /** Seconds Claude asked us to wait, when it said. */
  waitSeconds?: number;
  /** True when Claude turned the request away before writing anything, so nothing was used. */
  unused: boolean;
  requestId?: string;
};

/**
 * Turns any error from the SDK into one of our codes. The error's own text is never kept or logged.
 * replyStarted says whether Claude had begun to answer.
 */
export function classifyError(error: unknown, replyStarted: boolean): CallFailure {
  if (error instanceof Anthropic.APIConnectionTimeoutError || error instanceof Anthropic.APIUserAbortError) {
    return { code: "timed_out", retry: false, unused: false };
  }
  if (error instanceof Anthropic.APIConnectionError) return { code: "connection_failed", retry: true, unused: false };
  if (!(error instanceof Anthropic.APIError)) {
    // A reply that stopped partway is a lost connection. Before any reply, it is a mistake in this app, so trying again cannot help.
    return replyStarted ? { code: "connection_failed", retry: true, unused: false } : { code: "internal_error", retry: false, unused: false };
  }

  const { status, type } = error;
  // An error sent after the reply began has no status, and some text may have been written.
  const unused = typeof status === "number" && status !== 408 && (status < 500 || status === 529);
  const failure = (code: FailureCode, retry = false): CallFailure => {
    const wait = Number(error.headers?.get("retry-after") ?? NaN);
    return { code, retry, unused, ...(wait >= 0 && { waitSeconds: wait }), ...(error.requestID && { requestId: error.requestID }) };
  };

  const spending = status === 402 || type === "billing_error" || error.errorCode === "enforced_spend_limit_reached"
    || (status === 400 && /specified API usage limits/i.test(error.apiMessage ?? ""));
  if (spending) return failure("spending_limit");
  if (status === 401 || status === 403) return failure("invalid_key");
  if (status === 429 || type === "rate_limit_error") return failure("rate_limited", true);
  if (status === 529 || type === "overloaded_error") return failure("overloaded", true);
  if (status === 408 || status === 504 || type === "timeout_error") return failure("timed_out");
  if (status === undefined || status >= 500) return failure("provider_error", true);
  return failure("request_rejected");
}
