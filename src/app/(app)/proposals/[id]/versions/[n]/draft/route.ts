import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { renderProposal } from "@/lib/documents/pdf";
import { documentFrom, filenameFor } from "@/lib/documents/store";
import { createUserClient } from "@/lib/supabase/server";
import { log } from "@/lib/log";

const plain = (status: number, message: string) => new Response(message, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

/** A watermarked preview of one saved version, for people who may already read it. It is never stored. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string; n: string }> }) {
  if (!(await getCurrentUser())) return plain(401, "Sign in to see this document.");
  const { id, n } = await params;
  if (!z.uuid().safeParse(id).success || !/^[1-9]\d{0,8}$/.test(n)) return plain(404, "Not found.");
  // Row-level security decides: the owner, or an approver for a submitted version.
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("proposal_versions").select("intake, sections").eq("proposal_id", id).eq("version_number", Number(n)).maybeSingle();
  if (error) return plain(503, "The service is unavailable. Try again shortly.");
  if (!data) return plain(404, "Not found.");
  const proposal = documentFrom(data.intake, data.sections);
  if (Object.keys(proposal.sections).length === 0) return plain(409, "The proposal text has not been written yet.");
  try {
    const bytes = await renderProposal(proposal, { draft: true });
    return new Response(new Uint8Array(bytes), {
      headers: {
        "content-type": "application/pdf", "cache-control": "no-store",
        "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(`DRAFT ${filenameFor(proposal.companyName, Number(n))}`)}`,
      },
    });
  } catch {
    log("error", "document.draft_render_failed", { proposalId: id });
    return plain(500, "The preview could not be produced. Try again.");
  }
}
