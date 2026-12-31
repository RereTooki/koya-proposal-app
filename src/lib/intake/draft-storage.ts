import { z } from "zod";
import { blankValues, type Conflicts, type Values } from "./form-values";

/**
 * Keeps unsaved text in this browser tab only (sessionStorage), so it survives a refresh but
 * not closing the tab. Each entry belongs to one account and is ignored after 12 hours.
 */
const PREFIX = "proposal-draft:";
const MAX_AGE_MS = 12 * 60 * 60 * 1000;
const CHANNEL = "proposal-drafts";

export type Draft = {
  values: Values;
  /** The saved text the changes started from, and its version. A new proposal has no version. */
  base: Values;
  version: number | null;
  conflicts: Conflicts;
  submissionKey: string;
  savedAt: number;
};

const valuesSchema = z.object(Object.fromEntries(Object.keys(blankValues).map((name) => [name, z.string()]))) as unknown as z.ZodType<Values>;
const draftSchema: z.ZodType<Draft> = z.object({
  values: valuesSchema, base: valuesSchema, version: z.number().int().positive().nullable(),
  conflicts: z.record(z.string(), z.record(z.string(), z.string())), submissionKey: z.uuid(), savedAt: z.number(),
});

/** Unsaved words in one section of the proposal text. Only one section is open at a time. */
export type SectionDraft = { section: string; texts: Record<string, string>; base: Record<string, string>; version: number; savedAt: number };
const words = z.record(z.string(), z.string());
const sectionDraftSchema: z.ZodType<SectionDraft> = z.object({ section: z.string(), texts: words, base: words, version: z.number().int().positive(), savedAt: z.number() });
export const sectionDraftKey = (userId: string, proposalId: string) => `${PREFIX}${userId}:${proposalId}:text`;

export const draftKey = (userId: string, proposalId: string | null) => `${PREFIX}${userId}:${proposalId ?? "new"}`;

/** Browsers can refuse storage, for example when it is full. The form must still work. */
function attempt<T>(work: () => T): T | null {
  try {
    return work();
  } catch {
    return null;
  }
}

const isFresh = (draft: { savedAt: number }, now: number) => now - draft.savedAt < MAX_AGE_MS;
const parse = (text: string | null) => attempt(() => draftSchema.parse(JSON.parse(text ?? "")));

export function readDraft(key: string, now = Date.now()): Draft | null {
  const draft = parse(attempt(() => sessionStorage.getItem(key)));
  return draft && isFresh(draft, now) ? draft : null;
}
export function readSectionDraft(key: string, now = Date.now()): SectionDraft | null {
  const draft = attempt(() => sectionDraftSchema.parse(JSON.parse(sessionStorage.getItem(key) ?? "")));
  return draft && isFresh(draft, now) ? draft : null;
}
export const writeDraft = (key: string, draft: Draft | SectionDraft) => attempt(() => sessionStorage.setItem(key, JSON.stringify(draft)));
export const removeDraft = (key: string) => attempt(() => sessionStorage.removeItem(key));

const draftKeys = () => attempt(() => Object.keys(sessionStorage).filter((key) => key.startsWith(PREFIX))) ?? [];
export const hasDrafts = () => draftKeys().length > 0;
export const clearDrafts = () => draftKeys().forEach(removeDraft);

/** Removes text that is too old, unreadable, or left by a different account. */
export function removeStaleDrafts(userId: string, now = Date.now()) {
  for (const key of draftKeys()) if (!key.startsWith(`${PREFIX}${userId}:`) || !(readDraft(key, now) ?? readSectionDraft(key, now))) removeDraft(key);
}

/** Signing out clears every open tab, not only the one where the button was pressed. */
export function announceSignOut() {
  clearDrafts();
  attempt(() => { const channel = new BroadcastChannel(CHANNEL); channel.postMessage("signed-out"); channel.close(); });
}
export function onSignOut(listener: () => void): () => void {
  const channel = attempt(() => new BroadcastChannel(CHANNEL));
  if (channel) channel.onmessage = listener;
  return () => channel?.close();
}
