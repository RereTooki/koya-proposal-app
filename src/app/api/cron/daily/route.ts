import { timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";

const reply = (status: number, body: object) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

/** Once a day, from Vercel's scheduler, which sends CRON_SECRET. Safe to run any number of times. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim() ?? "";
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const wanted = Buffer.from(`Bearer ${secret}`);
  if (secret.length < 16 || given.length !== wanted.length || !timingSafeEqual(given, wanted)) return reply(401, { error: "Refused" });
  const { data, error } = await createAdminClient().rpc("run_maintenance");
  if (error) {
    console.error("maintenance failed", error.code || "no response");
    return reply(500, { error: "Maintenance failed" });
  }
  return reply(200, { changed: data });
}
