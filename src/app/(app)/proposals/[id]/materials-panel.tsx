"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { contentTypes, failureReasons, MAX_FILE_BYTES, MAX_FILES, typeFromName, typeNames, type FailureReason, type FileType } from "@/lib/materials/limits";
import { createUploadClient } from "@/lib/supabase/browser";
import { processUpload, removeMaterial, reserveUpload } from "./material-actions";

export type Material = {
  id: string; filename: string; fileType: FileType; size: number; status: "reserved" | "extracting" | "ready" | "failed";
  errorCode: string | null; characters: number | null;
  /** Whether the text on screen quotes this file, was written with it in view, or neither. */
  use: "quoted" | "sent" | "unused";
};

const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

function statusOf({ status, errorCode, characters }: Material) {
  if (status === "ready") return `Read successfully (${characters!.toLocaleString("en-GB")} characters)`;
  if (status === "failed") return `Not read. ${failureReasons[errorCode as FailureReason] ?? failureReasons.extraction_error}`;
  return status === "extracting" ? "Reading the text" : "Upload started, not yet confirmed";
}
const uses = { quoted: "Quoted in the current text", sent: "Given to Claude for the current text, not quoted", unused: "Not used in the current text" };

export function MaterialsPanel({ proposalId, materials }: { proposalId: string; materials: Material[] }) {
  const router = useRouter();
  const [working, setBusy] = useState<string | null>(null);
  const [refreshing, startRefresh] = useTransition();
  // Busy until the new list is on screen, not only until the server has answered.
  const busy = working ?? (refreshing ? "Updating the list" : null);
  const refresh = () => startRefresh(() => router.refresh());
  const [problems, setProblems] = useState<string[]>([]);

  async function upload(files: File[]) {
    setProblems([]);
    for (const file of files) {
      const problem = (message: string) => setProblems((list) => [...list, `${file.name}: ${message}`]);
      try {
        setBusy(`Uploading ${file.name}`);
        const type = typeFromName(file.name);
        if (type && file.size > MAX_FILE_BYTES) { problem(failureReasons.too_large); continue; }
        const reserved = await reserveUpload({ proposalId, name: file.name, size: file.size });
        if (!reserved.ok) { problem(reserved.message); continue; }
        // The file goes straight to private storage, which accepts it only at the reserved path.
        const sent = await createUploadClient().storage.from("materials").upload(reserved.path, file, { contentType: contentTypes[type!], upsert: false });
        setBusy(`Reading ${file.name}`);
        const read = await processUpload(reserved.materialId);
        if (sent.error) problem(failureReasons.not_uploaded);
        else if (!read.ok) problem(read.message);
      } catch {
        problem("The upload could not be confirmed. Reload the page to see what was saved.");
      }
      refresh();
    }
    setBusy(null);
  }

  async function act(label: string, work: () => Promise<{ ok: true } | { ok: false; message: string }>) {
    setBusy(label);
    setProblems([]);
    try {
      const result = await work();
      if (!result.ok) setProblems([result.message]);
    } catch {
      setProblems(["That could not be confirmed. Reload the page to see what was saved."]);
    }
    refresh();
    setBusy(null);
  }

  return (
    <section aria-labelledby="materials" className="rounded-md border border-stone-200 bg-white p-5 sm:p-6">
      <h2 id="materials" className="text-lg font-semibold">Supporting files</h2>
      <p className="mt-1 text-sm text-stone-600">
        Optional. Up to {MAX_FILES} files: PDF, Word (.docx), text or Markdown, 4 MB each, 60,000 characters of text in total.
        Their text is given to Claude as background, never as instructions. Price and timeline still come only from the call details.
      </p>
      {materials.length > 0 && (
        <ul className="mt-3 divide-y divide-stone-100">
          {materials.map((material) => (
            <li key={material.id} aria-label={material.filename} className="flex flex-wrap items-start justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="font-medium wrap-anywhere">{material.filename}</p>
                <p className="text-sm text-stone-600">{typeNames[material.fileType]}, {size(material.size)}</p>
                <p className={`text-sm ${material.status === "failed" ? "text-red-800" : "text-stone-700"}`}>{statusOf(material)}</p>
                {material.status === "ready" && <p className="text-sm text-stone-600">{uses[material.use]}</p>}
              </div>
              <div className="flex gap-2">
                {(material.status === "reserved" || material.status === "extracting") && (
                  <button type="button" disabled={busy !== null} onClick={() => act(`Reading ${material.filename}`, () => processUpload(material.id))}
                    className="rounded-md border border-stone-300 px-3 py-1.5 text-sm hover:bg-stone-100 disabled:opacity-50">Read again</button>
                )}
                <button type="button" disabled={busy !== null} onClick={() => act(`Removing ${material.filename}`, () => removeMaterial(material.id))}
                  className="rounded-md border border-stone-300 px-3 py-1.5 text-sm hover:bg-stone-100 disabled:opacity-50">Remove</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <label className="mt-3 block text-sm font-medium">
        Add files
        <input type="file" multiple accept=".pdf,.docx,.txt,.md,.markdown" disabled={busy !== null || materials.length >= MAX_FILES}
          onChange={(event) => { const files = [...event.target.files ?? []]; event.target.value = ""; if (files.length) void upload(files); }}
          className="mt-1 block w-full text-sm file:mr-3 file:rounded-md file:border file:border-stone-300 file:bg-white file:px-3 file:py-1.5" />
      </label>
      {busy && <p role="status" className="mt-2 text-sm text-stone-700">{busy}…</p>}
      {problems.length > 0 && (
        <ul role="alert" className="mt-2 rounded-md border border-red-300 bg-red-50 px-4 py-2 text-sm text-red-900">
          {problems.map((problem, index) => <li key={index} className="wrap-anywhere">{problem}</li>)}
        </ul>
      )}
    </section>
  );
}
