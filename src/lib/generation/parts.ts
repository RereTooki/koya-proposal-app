/** Written by Claude. Proposed Solution is two parts: the scope and the approach. */
export const claudeParts = ["introduction", "project_scope", "recommended_approach", "deliverables", "next_steps"] as const;
/** Written by this app, so a price or date can never be changed by a model. */
export const appParts = ["timeline", "pricing"] as const;

export type ClaudePart = (typeof claudeParts)[number];
export type Part = ClaudePart | (typeof appParts)[number];

/** Characters. The API accepts a length limit but does not enforce it, so it is checked here. */
export const partLimits: Record<ClaudePart, number> = {
  introduction: 3000, project_scope: 5000, recommended_approach: 5000, deliverables: 5000, next_steps: 3000,
};
