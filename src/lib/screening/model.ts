/**
 * The model that checks whether details mean something. It is kept apart from the models that may write a
 * proposal (see generation/models.ts), so ANTHROPIC_MODEL can never select it for writing.
 * It is the cheapest current Claude model. Price for prompts of up to 100,000 tokens, in tenths of a millionth of a
 * US dollar per token. The limits below keep every prompt well under that size.
 * Source, checked 2 January 2027: https://platform.claude.com/docs/en/about-claude/pricing
 */
export const SCREENING_MODEL = "claude-haiku-5-5";
const price = { input: 1, output: 5 };

/** Room for four short decisions and the model's own brief thinking. */
export const SCREENING_MAX_TOKENS = 2_048;
/** One call, never repeated by the app. Migration 0011 treats a check as lost after 60 seconds. */
export const SCREENING_SECONDS = 20;

/** In whole millionths of a dollar, rounded up so that a cost is never understated. */
export const screeningCost = (inputTokens: number, outputTokens: number) => Math.ceil((inputTokens * price.input + outputTokens * price.output) / 10);
/** The most one check can cost. Text never has more tokens than bytes; 2,000 more covers what the API adds. */
export const largestScreeningCost = (prompt: string) => screeningCost(Buffer.byteLength(prompt) + 2_000, SCREENING_MAX_TOKENS);
