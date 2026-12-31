/**
 * Models the app may use, with their price in millionths of a US dollar per token.
 * That is the same number as dollars per million tokens, so costs are exact whole numbers.
 * A model missing from this list is refused, because its cost could not be recorded correctly.
 * Source, checked 31 December 2026: https://platform.claude.com/docs/en/about-claude/pricing
 */
export const modelPrices = {
  "claude-sonnet-5-6": { input: 2, output: 10 },
} as const;

export type ModelId = keyof typeof modelPrices;
export const modelIds = Object.keys(modelPrices) as [ModelId, ...ModelId[]];

/** The exact cost in millionths of a dollar. */
export const costMicros = (model: ModelId, inputTokens: number, outputTokens: number) =>
  inputTokens * modelPrices[model].input + outputTokens * modelPrices[model].output;
