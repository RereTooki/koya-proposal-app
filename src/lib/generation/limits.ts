/** Seconds. Each one must be longer than the one before, so a run can never outlive its record. */
// The check of meaning comes before this budget: at most 20 seconds, or about 25 when a repeated click waits for it.
export const CLAUDE_BUDGET_SECONDS = 240;
/** The longest a function may run on Vercel's Hobby plan. The generate route repeats this number, because Next.js reads it from the file itself. */
export const FUNCTION_SECONDS = 300;
/** Set in migration 0005. */
export const RUN_EXPIRY_SECONDS = 330;

/** Enough for the longest reply the schema allows, plus the model's own thinking. */
export const MAX_OUTPUT_TOKENS = 12_000;
