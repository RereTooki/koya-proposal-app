import { z } from "zod";
import { getCurrentUser, type CurrentUser } from "@/lib/auth";
import { generateProposal } from "@/lib/generation/generate";
import { readLatestRun } from "@/lib/generation/runs";
import { writtenSections } from "@/lib/generation/visible";
import { isSameSite } from "@/lib/same-site";
import { createUserClient } from "@/lib/supabase/server";
import { note, operation } from "@/lib/log";

/** Seconds. The longest Vercel's Hobby plan allows. Next.js needs the number itself here (see src/lib/generation/limits.ts). */
export const maxDuration = 300;

type Props = { params: Promise<{ id: string }> };

const bodySchema = z.strictObject({
  // Only compared with the real session, to notice a change of account. It grants nothing.
  userId: z.uuid(),
  requestKey: z.uuid(),
  expectedVersion: z.number().int().positive().max(1_000_000),
  replaceEdited: z.boolean().default(false),
  /** One section to write again. Left out for the whole proposal. */
  section: z.enum(writtenSections).nullable().default(null),
});

const answer = (status: number, body: object) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const refuse = (status: number, code: string, message: string) => answer(status, { ok: false, code, message });

/** Who is asking about which proposal, or the refusal to send back. */
async function identify({ params }: Props): Promise<{ user: CurrentUser; id: string } | Response> {
  let user;
  try {
    user = await getCurrentUser();
  } catch {
    return refuse(503, "unavailable", "The service is unavailable. Try again shortly.");
  }
  if (!user) return refuse(401, "NOT_AUTHENTICATED", "Your session has ended. Sign in again to continue.");
  const id = z.uuid().safeParse((await params).id);
  return id.success ? { user, id: id.data } : notFound();
}
const notFound = () => refuse(404, "NOT_FOUND", "This proposal does not exist, or you do not have access to it.");

const statusFor: Record<string, number> = {
  NOT_FOUND: 404, NOT_ALLOWED: 403, DETAILS_NEEDED: 422, DETAILS_UNCLEAR: 422, DETAILS_INCOMPLETE: 422, INSTRUCTIONS_FOUND: 422, DETAILS_CONTRADICT: 422, SCREENING_LIMIT: 429, SCREENING_FAILED: 503, TEXT_NEEDED: 422, LIMIT_HOURLY: 429, LIMIT_DAILY: 429, LIMIT_SPEND: 429, not_configured: 503, unavailable: 503, failed: 502, expired: 504,
};

/** Generates the proposal text and waits for it. Closing the browser does not lose the result: GET finds it. */
export async function POST(request: Request, props: Props) {
  return operation("generation.request", {}, () => generate(request, props));
}

async function generate(request: Request, props: Props) {
  // Next.js checks this for server actions, but not for routes.
  if (!isSameSite(request.headers)) return refuse(403, "WRONG_SITE", "This request did not come from the application.");
  const who = await identify(props);
  if (who instanceof Response) return who;

  const text = await request.text();
  let json: unknown = null;
  try {
    if (text.length <= 1_000) json = JSON.parse(text);
  } catch {}
  const body = bodySchema.safeParse(json);
  if (!body.success) return refuse(400, "INVALID_REQUEST", "The request could not be read, so nothing was generated.");
  const { userId, ...rest } = body.data;
  note({ proposalId: who.id, section: rest.section ?? "all" });
  if (userId !== who.user.id) {
    return refuse(409, "OTHER_ACCOUNT", "You are now signed in with a different account, so nothing was generated. Reload the page.");
  }

  const result = await generateProposal(await createUserClient(), who.user, { proposalId: who.id, ...rest });
  if (result.ok) return answer(result.run.status === "running" ? 202 : 200, result);
  note({ code: result.code });
  return answer(statusFor[result.code] ?? 409, result);
}

/** The latest run, for a page that was reopened. An interrupted run is closed first. */
export async function GET(_request: Request, props: Props) {
  const who = await identify(props);
  if (who instanceof Response) return who;
  try {
    const supabase = await createUserClient();
    const owned = await supabase.from("proposals").select("id").eq("id", who.id).maybeSingle();
    if (owned.error) throw owned.error;
    if (!owned.data) return notFound();
    return answer(200, { ok: true, run: await readLatestRun(supabase, who.user.id, who.id) });
  } catch {
    return refuse(503, "unavailable", "The service is unavailable. Try again shortly.");
  }
}
