import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, type CurrentUser } from "@/lib/auth";
import { formatDateTime, statusNames } from "@/lib/format";
import { readLatestRun } from "@/lib/generation/runs";
import { isWritten, partName, partsOf, sectionTitle } from "@/lib/generation/visible";
import { checksAreCurrent, contradictionFlags, fieldName, isFieldConflict, openFieldConflicts, settleDetails } from "@/lib/checks/details";
import { readFileSet } from "@/lib/checks/files";
import { savedProblems } from "@/lib/checks/readiness";
import { summarise } from "@/lib/checks/summary";
import { asInstruction, findInstructions, instructionField, instructionMessage } from "@/lib/manipulation/detect";
import { labels, missingItems } from "@/lib/intake/validate";
import { writeAppParts } from "@/lib/generation/sections";
import { createUserClient } from "@/lib/supabase/server";
import { describeChange } from "@/lib/versions";
import { ChecksCard } from "../checks-card";
import { IntakeDetails } from "../intake-details";
import { ProposalText } from "../proposal-text";
import { TermsCard } from "../terms-card";
import { adviceFrom } from "@/lib/screening/advice";
import { GeneratePanel, GenerationProvider, NeededItems, type Needed } from "./generate-panel";
import { ConfirmTerm, DismissFlag, RefreshChecks } from "./review-tools";
import { AppSectionTools, WrittenSectionTools } from "./section-tools";
import { GenerationUsage } from "./usage";
import { getDecisions, getDeliveries, getDocuments, getHistory, getMaterials, getOwnProposal, getScreening, getSubmissions, getSubmittedContent, readProposalId, type HistoryItem } from "./data";
import { DecisionPanel, DocumentsPanel, SubmitPanel, WithdrawPanel } from "./approval-panels";
import { MaterialsPanel } from "./materials-panel";
import { DeliveryPanel } from "./delivery-panel";
import { closedStatuses, previewDelivery } from "@/lib/email/delivery";
import { emailSettings, replyAddress } from "@/lib/email/settings";

export const metadata: Metadata = { title: "Proposal" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string | string[]; from?: string | string[]; version?: string | string[] }> };

export default async function ProposalPage({ params, searchParams }: Props) {
  const user = await requireUser();
  const id = readProposalId((await params).id);
  const { saved, from, version } = await searchParams;
  const own = await getOwnProposal(id);
  if (own) return <OwnerView user={user} proposal={own} saved={Number(saved) === own.current_version} restoredFrom={Number(from) || null} />;
  if (user.role !== "approver") notFound();
  return <ApproverView id={id} version={Number(version)} />;
}

type OwnerProps = { user: CurrentUser; proposal: NonNullable<Awaited<ReturnType<typeof getOwnProposal>>>; saved: boolean; restoredFrom: number | null };

async function OwnerView({ user, proposal, saved, restoredFrom }: OwnerProps) {
  const { id, intake, status, current_version } = proposal;
  const canGenerate = user.role === "salesperson";
  // Reading it also closes a run that was interrupted. Undefined means it could not be read.
  const latest = canGenerate ? await readLatestRun(await createUserClient(), user.id, id).catch(() => undefined) : null;
  const required = (["client_name", "company_name"] as const).filter((name) => !intake[name]);
  // The answer of the last check, if these exact words have had one. It holds three decisions, which are shown apart.
  const screening = canGenerate ? await getScreening(id) : null;
  const byRule = canGenerate ? findInstructions(intake) : [];
  const aimed = [...byRule, ...(screening?.findings.instructions ?? []).map((item) => asInstruction(intake, item)).filter(({ field }) => !byRule.some((item) => item.field === field))];
  const instructions = aimed.map((item) => ({ name: `${instructionField(item.field)}, words to remove`, message: instructionMessage(item), evidence: item.quote }));
  const advice = adviceFrom(screening?.fields ?? null).filter((item) => !aimed.some(({ field }) => field === item.field)).map(({ field, message, evidence, suggestions }) => ({ name: labels[field], message, evidence, suggestions }));
  // The server makes the same check again before it starts anything.
  const needed: Needed[] = [...required.map((name) => ({ name: labels[name], message: "This is required." })),
    ...savedProblems(intake).map(({ field, message }) => ({ name: labels[field], message })), ...instructions, ...advice];
  const missing = missingItems(intake, "submit").map((item) => (item === "price" ? labels.price_type : labels[item]));
  const ids = { userId: user.id, proposalId: id };
  const [materials, decisions, documents, deliveries, fileSet] = await Promise.all([
    getMaterials(id, proposal.sources), getDecisions(id), getDocuments(id), getDeliveries(id), createUserClient().then((reader) => readFileSet(reader, id)),
  ]);
  const decision = decisions.find((item) => item.versionId === proposal.versionId);
  if (!fileSet) throw new Error("Could not load the supporting files");
  const reported = contradictionFlags(intake, screening?.findings.contradictions ?? []);
  const outdated = proposal.hasText && !checksAreCurrent(intake, fileSet.files, proposal.flags, undefined, reported);
  // Without text nothing is saved yet, apart from what was settled, so the checks are worked out now.
  const checks = settleDetails({ intake, files: fileSet.files, earlier: proposal.flags, reported });
  // A submitted or approved version is never changed, so what was found since can only be settled in a new one.
  const fixed = status === "pending_approval" || status === "approved";
  const contradictions = canGenerate ? openFieldConflicts(checks).map(({ id: found, detail }) => ({ name: `${fieldName(detail!.field)} and ${fieldName(detail!.other!.field)}`,
    message: fixed && !proposal.flags.some((flag) => flag.id === found)
      ? `These contradict each other: “${detail!.form_value}” and “${detail!.other!.value}”. This version stays as it is. To write new text, choose Edit and make one of them clearer. That saves a new version, where you can also explain why both are right.`
      : "These contradict each other. Both statements are shown under “Checks on the details and files”. Correct one of them, or explain there why both are right." })) : [];
  needed.push(...contradictions);
  // The approver is refused too, because the files are not the ones that were compared.
  const filesChanged = status === "pending_approval" && decision?.filesHash !== fileSet.fingerprint && (fileSet.attached.length > 0 || Boolean(decision?.filesHash));
  const notice = !canGenerate || !proposal.hasText ? null
    : status === "approval_withdrawn" ? { text: "The approval of this version was withdrawn. Make your corrections, or prepare the same text again as a new version. Either way it needs a new approval.", label: "Prepare a new version" }
      : filesChanged ? { text: "The supporting files changed after this was submitted, so it cannot be approved. Updating the checks withdraws the submission and saves a new version for you to review.", label: "Update the checks" }
        : outdated && !["pending_approval", "approved"].includes(status) ? { text: "Something has changed since these checks were made: the files, the calendar, or what the checks look for. Update them before submitting. This saves a new version.", label: "Update the checks" } : null;
  const approved = status === "approved" ? { versionId: proposal.versionId, version: current_version } : null;
  const recorded = writeAppParts(intake);
  const sendable = canGenerate && approved ? documents.find((item) => item.versionId === approved.versionId && item.status === "ready") : undefined;
  const open = sendable && !deliveries.some((item) => item.versionId === sendable.versionId && !closedStatuses.includes(item.status));
  const email = emailSettings();
  const preview = open && !("missing" in email) ? await previewDelivery(sendable.id, email.from, replyAddress((await (await createUserClient()).auth.getUser()).data.user?.email, email.replyTo)) : null;
  return (
    // A new key after every change, so the controls start from what the server now holds.
    <GenerationProvider key={`${current_version}-${latest?.id}-${latest?.status}`} {...ids} version={current_version} latest={latest}
      underReview={status === "pending_approval" || status === "approved"} needed={needed}>
    <div className="space-y-6">
      {saved && (
        <p role="status" className="rounded-md border border-teal-300 bg-teal-50 px-4 py-3 font-medium text-teal-950">
          Version {current_version} saved{restoredFrom && restoredFrom < current_version ? `, restored from version ${restoredFrom}` : ""}. {current_version > 1 && "Earlier versions are kept unchanged."}
        </p>
      )}
      <Heading company={intake.company_name} client={intake.client_name} status={status} version={current_version} date={`Updated ${formatDateTime(proposal.updated_at)}`}>
        <div className="flex flex-wrap items-center gap-3">
          {proposal.hasText && <a href={`/proposals/${id}/versions/${current_version}/draft`} target="_blank" rel="noopener" className="rounded-md border border-stone-300 bg-white px-4 py-2 hover:bg-stone-100">Preview draft PDF</a>}
          <Link href={`/proposals/${id}/versions`} className="rounded-md border border-stone-300 bg-white px-4 py-2 hover:bg-stone-100">Version history</Link>
          <Link href={`/proposals/${id}/edit`} className="rounded-md bg-teal-800 px-4 py-2 font-medium text-white hover:bg-teal-900">Edit</Link>
        </div>
      </Heading>
      <DecisionNotice status={status} decision={decision} />
      <DocumentsPanel proposalId={id} documents={documents.filter((item) => decisions.some((entry) => entry.versionId === item.versionId && entry.status === "approved"))}
        approved={approved} isOwner currentApprovedVersion={approved?.version ?? null} client={intake.client_name} company={intake.company_name} />
      <DeliveryPanel deliveries={deliveries} isOwner={canGenerate} unavailable={Boolean(open) && "missing" in email}
        send={preview && !("missing" in email) ? { exportId: sendable!.id, preview, localLink: email.appOrigin.startsWith("http://") } : null} />
      {canGenerate && <MaterialsPanel proposalId={id} materials={materials} />}
      {canGenerate && (
        <GeneratePanel hasText={proposal.hasText} unknown={latest === undefined} />
      )}
      {proposal.hasText && proposal.detailsChanged && (
        <p className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-amber-950">
          The call details were edited after this text was written. Timeline and Pricing follow the new details. Check the other sections, or generate again.
        </p>
      )}
      <ChecksCard flags={proposal.hasText ? proposal.flags : checks}
        tools={canGenerate ? (flag) => (proposal.hasText || isFieldConflict(flag)) && (
          <div className="mt-1 flex flex-wrap items-baseline gap-x-4">
            <Link href={`/proposals/${id}/edit`} className="underline">Correct the form</Link>
            <DismissFlag {...ids} flagId={flag.id} text={`${fieldName(flag.detail!.field)}: ${flag.text}`} about={flag.kind === "conflict" ? "conflict" : isFieldConflict(flag) ? "contradiction" : "warning"} />
          </div>
        ) : undefined}>
        {notice && (
          <div className="mt-3 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-amber-950">
            <p>{notice.text}</p>
            <RefreshChecks {...ids} label={notice.label} />
          </div>
        )}
      </ChecksCard>
      {proposal.hasText && <TermsCard terms={proposal.terms} tools={canGenerate ? (term, name) => <ConfirmTerm {...ids} term={term} name={name} /> : undefined} />}
      {proposal.hasText && (
        <ProposalText sections={proposal.sections} flags={proposal.flags} sources={proposal.sources}
          flagTools={canGenerate ? (flag) => <DismissFlag {...ids} flagId={flag.id} text={flag.text} /> : undefined}
          sectionTools={canGenerate ? (section, text) => (isWritten(section)
            ? <WrittenSectionTools {...ids} section={section} texts={Object.fromEntries(partsOf(section).map((part) => [part, proposal.sections[part] ?? ""]))}>{text}</WrittenSectionTools>
            : <AppSectionTools {...ids} section={section}>{text}</AppSectionTools>) : undefined} />
      )}
      {(status === "draft" || status === "needs_clarification") && (
        <section aria-label="Needed before submission" className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-amber-950">
          <h2 className="font-medium">{missing.length > 0 ? "Needed before submission" : "All call details are recorded"}</h2>
          {missing.length > 0 && <ul className="mt-1 list-disc pl-5">{missing.map((name) => <li key={name}>{name}</li>)}</ul>}
          <p className="mt-1 text-sm">
            {proposal.hasText ? "The price and timeline must also be confirmed, every blocking statement corrected or dismissed with a reason, and every check on the details and files settled." : "The proposal text has not been written yet. It is also needed before submission."}
          </p>
        </section>
      )}
      {canGenerate && status === "ready_for_review" && instructions.length + advice.length > 0 && (
        <section aria-label="Details to correct before submission" className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-amber-950">
          <h2 className="font-medium">This cannot be submitted yet</h2>
          <ul className="mt-1 list-disc space-y-1 pl-5"><NeededItems items={[...instructions, ...advice]} /></ul>
          <Link href={`/proposals/${id}/edit`} className="mt-2 inline-block underline">Edit the call details</Link>
        </section>
      )}
      {canGenerate && status === "ready_for_review" && !outdated && instructions.length + advice.length + contradictions.length === 0 && (
        // New ticks are needed whenever the version or the set of files is a different one.
        <SubmitPanel key={`${proposal.versionId}-${fileSet.fingerprint}`} proposalId={id} versionId={proposal.versionId} contentHash={proposal.contentHash} filesHash={fileSet.fingerprint}
          files={fileSet.attached} summary={summarise(current_version, intake, proposal.flags, fileSet.attached.map(({ filename }) => filename))} terms={proposal.terms.map((term) => ({
          id: term.id, label: term.type === "price" ? `the price. ${recorded.pricing}` : `the timeline. ${recorded.timeline}`,
        }))} />
      )}
      <IntakeDetails intake={intake} />
      {canGenerate && <GenerationUsage id={id} />}
      <History id={id} />
    </div>
    </GenerationProvider>
  );
}

async function ApproverView({ id, version }: { id: string; version: number }) {
  const submissions = await getSubmissions(id);
  const shown = submissions.find((item) => item.version_number === version) ?? submissions[0];
  if (!shown) notFound();
  const { intake, sections, flags, terms, sources, hasText, contentHash } = await getSubmittedContent(shown.version_id);
  const [decisions, documents] = await Promise.all([getDecisions(id), getDocuments(id)]);
  const decision = decisions.find((item) => item.versionId === shown.version_id);
  const deliveries = (await getDeliveries(id)).filter((item) => item.versionId === shown.version_id);
  const summary = summarise(shown.version_number, intake, flags, decision?.comparedFiles.map(({ filename, status }) => (status === "ready" ? filename : `${filename} (not readable by the app)`)) ?? []);
  return (
    <div className="space-y-6">
      <Heading company={intake.company_name} client={intake.client_name} status={shown.status} version={shown.version_number} date={`Submitted ${formatDateTime(shown.submitted_at)}`}>
        <div className="flex flex-wrap items-center gap-3">
          <a href={`/proposals/${id}/versions/${shown.version_number}/draft`} target="_blank" rel="noopener" className="rounded-md border border-stone-300 bg-white px-4 py-2 hover:bg-stone-100">Preview draft PDF</a>
          <Link href={`/proposals/${id}/versions`} className="rounded-md border border-stone-300 bg-white px-4 py-2 hover:bg-stone-100">Submitted versions</Link>
        </div>
      </Heading>
      {shown.status === "superseded" && (
        <p className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-amber-950">
          The owner has changed this proposal since submitting it, so this version can no longer be decided.
        </p>
      )}
      {submissions.length > 1 && (
        <nav aria-label="Submitted versions" className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {submissions.map((item) => (
            <Link key={item.request_id} href={`/proposals/${id}?version=${item.version_number}`} aria-current={item === shown ? "page" : undefined}
              className="text-teal-900 underline aria-[current=page]:font-semibold aria-[current=page]:no-underline">
              Version {item.version_number}: {statusNames[item.status]}
            </Link>
          ))}
        </nav>
      )}
      <DecisionNotice status={shown.status} decision={decision} />
      <DocumentsPanel proposalId={id} documents={shown.status === "approved" ? documents.filter((item) => item.versionId === shown.version_id) : []} isOwner={false} client={intake.client_name} company={intake.company_name}
        approved={shown.status === "approved" ? { versionId: shown.version_id, version: shown.version_number } : null}
        currentApprovedVersion={shown.status === "approved" ? shown.version_number : null} />
      <DeliveryPanel deliveries={deliveries} isOwner={false} unavailable={false} send={null} />
      <ChecksCard flags={flags}>
        {decision?.comparedAt && (
          <p className="mt-2 text-sm wrap-anywhere">The salesperson confirmed comparing these files with the form, {formatDateTime(decision.comparedAt)}: {summary.files.join(", ")}.</p>
        )}
      </ChecksCard>
      {hasText && <TermsCard terms={terms} />}
      {hasText && <ProposalText sections={sections} flags={flags} sources={sources} />}
      <IntakeDetails intake={intake} />
      {shown.status === "pending" && (
        <DecisionPanel requestId={shown.request_id} versionId={shown.version_id} contentHash={contentHash} summary={summary} />
      )}
      {shown.status === "approved" && (
        <WithdrawPanel requestId={shown.request_id} versionId={shown.version_id} contentHash={contentHash} version={shown.version_number}
          client={intake.client_name} company={intake.company_name} emailed={deliveries.some((item) => !closedStatuses.includes(item.status))} />
      )}
      <History id={id} />
    </div>
  );
}

function DecisionNotice({ status, decision }: { status: string; decision?: Awaited<ReturnType<typeof getDecisions>>[number] }) {
  if (status === "pending_approval") {
    return <p className="rounded-md border border-stone-300 bg-white px-4 py-3">Waiting for an approver. Changing the proposal withdraws this submission.</p>;
  }
  if (decision?.status === "withdrawn") {
    return (
      <section aria-label="Decision" className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-amber-950">
        <p className="font-medium">
          Approval of version {decision.version} withdrawn by {decision.withdrawnBy ?? "an approver"}{decision.withdrawnAt && `, ${formatDateTime(decision.withdrawnAt)}`}
        </p>
        <p className="mt-1 whitespace-pre-wrap wrap-anywhere">“{decision.withdrawalReason}”</p>
        <p className="mt-1 text-sm">It was approved by {decision.approver ?? "an approver"}{decision.decidedAt && `, ${formatDateTime(decision.decidedAt)}`}. It can no longer be made into a PDF, linked or emailed.</p>
      </section>
    );
  }
  if (!decision || (decision.status !== "approved" && decision.status !== "rejected")) return null;
  const rejected = decision.status === "rejected";
  return (
    <section aria-label="Decision" className={`rounded-md border px-4 py-3 ${rejected ? "border-red-300 bg-red-50" : "border-teal-300 bg-teal-50"}`}>
      <p className="font-medium">
        Version {decision.version} {rejected ? "rejected" : "approved"} by {decision.approver ?? "an approver"}{decision.decidedAt && `, ${formatDateTime(decision.decidedAt)}`}
      </p>
      {decision.comment && <p className="mt-1 whitespace-pre-wrap wrap-anywhere">“{decision.comment}”</p>}
      {rejected && status === "rejected" && <p className="mt-1 text-sm">Correct the proposal, then submit the new version.</p>}
    </section>
  );
}

function Heading({ company, client, status, version, date, children }: { company: string; client: string; status: string; version: number; date: string; children?: React.ReactNode }) {
  return (
    <div>
      <Link href="/dashboard" className="text-sm text-teal-900 underline">Back to dashboard</Link>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold wrap-anywhere">{company}</h1>
          <p className="text-stone-600 wrap-anywhere">For {client}</p>
        </div>
        {children}
      </div>
      <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <span className="rounded-full border border-stone-300 bg-white px-3 py-0.5 font-medium">{statusNames[status] ?? status}</span>
        <span>Version {version}</span>
        <span className="text-stone-600">{date}</span>
      </p>
    </div>
  );
}

function describe({ action, details }: HistoryItem): string {
  const version = `Version ${details.version}`;
  switch (action) {
    case "proposal.created": return "Version 1 saved: proposal created";
    case "version.saved": return `${version} saved: ${describeChange(Number(details.version), String(details.change))}`;
    case "version.restored": return `${version} saved: restored from version ${details.source_version}`;
    case "approval.requested": return `${version} submitted for approval`;
    case "approval.approved": return `${version} approved`;
    case "approval.withdrawn": return `${version}: approval withdrawn`;
    case "files.compared": return `${version}: salesperson confirmed comparing ${(details.files as { filename: string }[]).map(({ filename }) => filename).join(", ")} with the form`;
    case "checks.refreshed": return `${version} saved: checks on the details and files updated`;
    case "approval.rejected": return `${version} rejected`;
    case "sections.edited": return `${version} saved: ${(details.sections as string[]).map(partName).join(", ")} edited`;
    case "section.rebuilt": return `${version} saved: ${sectionTitle(String(details.section))} rebuilt from the call details`;
    case "term.confirmed": return `${version} saved: ${details.term} confirmed`;
    case "term.withdrawn": return `${version} saved: ${details.term} confirmation withdrawn`;
    case "flag.dismissed": return details.section === "details"
      ? `${version} saved: ${details.resolution === "form_kept" ? "form value kept" : "unusual detail explained"}. ${details.text}`
      : `${version} saved: “${details.text}” in ${partName(String(details.section))} dismissed with a reason`;
    case "screening.accept": return "Call details checked: clear enough to use";
    case "screening.clarify": return "Call details checked: more detail is needed. Nothing was generated or submitted";
    case "screening.reject": return "Call details checked: no clear business requirement was found. Nothing was generated or submitted";
    case "screening.findings": return `Found in the call details: ${[[Number(details.instructions), "text aimed at the checker"], [Number(details.contradictions), "possible contradictions"]].filter(([count]) => count).map(([count, what]) => `${what} (${count})`).join(" and ")}`;
    case "screening.failed": return "The call details could not be checked. Nothing was generated or submitted";
    case "screening.expired": return "The check of the call details was interrupted. Nothing was generated or submitted";
    case "generation.succeeded": return `Version ${Number(details.base_version) + 1} saved: ${sectionTitle(String(details.section))} regenerated`;
    case "generation.started": return details.section ? `Regenerating ${sectionTitle(String(details.section))} started` : "Text generation started";
    case "generation.failed": return "Text generation failed. Nothing was changed";
    case "generation.expired": return "Text generation was interrupted. Nothing was changed";
    case "generation.discarded": return "Generated text was discarded, because the proposal was edited first";
    case "generation.late_result": return "A late generation result was ignored";
    case "material.read": return `File read: ${details.filename}`;
    case "material.failed": return `File could not be read: ${details.filename}`;
    case "material.removed": return `File removed: ${details.filename}`;
    case "document.created": return `${version}: final PDF created`;
    case "document.failed": return `${version}: making the final PDF failed. The approval is kept`;
    case "client_link.created": return `${version}: client link created`;
    case "client_link.revoked": return "Client link withdrawn";
    case "delivery.requested": return `${version}: email to ${details.recipient} started`;
    case "delivery.retried": return `Email retried safely (attempt ${details.attempt})`;
    case "delivery.accepted": return `Email accepted by Resend, not yet confirmed delivered`;
    case "delivery.delivered": return "Email delivered";
    case "delivery.delayed": return "Email delayed";
    case "delivery.bounced": return "Email bounced";
    case "delivery.complained": return "Email reported as spam";
    case "delivery.suppressed": return "Email not sent: the address is blocked by Resend";
    case "delivery.failed": return "Email not sent";
    case "delivery.unknown": return "Email outcome unknown";
    case "delivery.verified": return `Email checked by hand and recorded as ${details.outcome}`;
    default: return action;
  }
}

async function History({ id }: { id: string }) {
  // Most changes write the usual "saved" entry and one that says more. Showing the second is enough.
  // After a whole generation, the "saved" entry says more.
  const all = (await getHistory(id)).filter((item) => item.action !== "generation.succeeded" || item.details.section);
  const explained = new Set(all.flatMap(({ action, details }) =>
    action === "generation.succeeded" ? [Number(details.base_version) + 1]
      : ["version.restored", "sections.edited", "section.rebuilt", "term.confirmed", "term.withdrawn", "flag.dismissed", "checks.refreshed"].includes(action) ? [Number(details.version)] : []));
  const items = all.filter((item) => item.action !== "version.saved" || !explained.has(Number(item.details.version)));
  return (
    <section aria-labelledby="history" className="rounded-md border border-stone-200 bg-white p-5 sm:p-6">
      <h2 id="history" className="text-lg font-semibold">History</h2>
      <ol className="mt-3 divide-y divide-stone-100">
        {items.map((item) => (
          <li key={item.id} className="py-2.5">
            <p>{describe(item)}</p>
            {typeof item.details.reason === "string" && ["flag.dismissed", "approval.withdrawn"].includes(item.action) && <p className="mt-0.5 whitespace-pre-wrap wrap-anywhere text-stone-700">“{item.details.reason}”</p>}
            {typeof item.details.comment === "string" && <p className="mt-0.5 whitespace-pre-wrap wrap-anywhere text-stone-700">“{item.details.comment}”</p>}
            <p className="text-sm text-stone-600">{item.actor}, {formatDateTime(item.created_at)}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
