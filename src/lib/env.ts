import { z } from "zod";
import { modelIds } from "@/lib/generation/models";

const publicSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().trim().min(1),
});

const serverSchema = publicSchema.extend({
  SUPABASE_SECRET_KEY: z.string().trim().min(1),
});

const claudeSchema = z.object({
  // A space or line break inside a key means it was pasted wrongly.
  ANTHROPIC_API_KEY: z.string().trim().regex(/^\S+$/),
  ANTHROPIC_MODEL: z.string().trim().pipe(z.enum(modelIds)),
});

/** Names the bad variables but never includes their values. */
export class ConfigurationError extends Error {
  constructor(readonly variables: string[]) {
    super(`Missing or invalid environment variables: ${variables.join(", ")}`);
    this.name = "ConfigurationError";
  }
}

function read<T extends z.ZodType>(schema: T, source: Record<string, string | undefined>): z.infer<T> {
  const result = schema.safeParse(source);
  if (result.success) return result.data;
  throw new ConfigurationError([...new Set(result.error.issues.map((issue) => String(issue.path[0])))]);
}

/** Next.js only inlines NEXT_PUBLIC_ values that are written out in full, as here. */
export function publicEnv() {
  return read(publicSchema, {
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  });
}

export function serverEnv(source: Record<string, string | undefined> = process.env) {
  return read(serverSchema, source);
}

/** Needed only to generate text. The rest of the app works without it. */
export function claudeEnv(source: Record<string, string | undefined> = process.env) {
  return read(claudeSchema, source);
}
