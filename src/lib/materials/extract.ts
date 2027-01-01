import "server-only";
import { unzipSync } from "fflate";
import { extractText, getDocumentProxy } from "unpdf";
import { hasUsableText } from "@/lib/intake/quality";
import { MAX_FILE_BYTES, MAX_TEXT_CHARACTERS, type FailureReason, type FileType } from "./limits";

export type Extraction = { ok: true; text: string } | { ok: false; reason: FailureReason };

const MAX_PAGES = 100;
const MAX_ZIP_ENTRIES = 1_000;
const MAX_UNPACKED_BYTES = 20 * 1024 * 1024;
const MAX_XML_BYTES = 8 * 1024 * 1024;
const PDF_TIMEOUT_MS = 30_000;
/** Fewer letters and digits than this is a scanned page with a stray mark, not a readable file. */
const MIN_PDF_CHARACTERS = 20;

const fail = (reason: FailureReason): Extraction => ({ ok: false, reason });
const startsWith = (bytes: Uint8Array, ...values: number[]) => values.every((value, index) => bytes[index] === value);

/** Reads the text of a file, judging it by what it contains and not only by its name. */
export async function extractMaterial(bytes: Uint8Array, type: FileType): Promise<Extraction> {
  if (bytes.length === 0) return fail("empty");
  if (bytes.length > MAX_FILE_BYTES) return fail("too_large");
  const result = type === "pdf" ? await readPdf(bytes) : type === "docx" ? readDocx(bytes) : readPlain(bytes);
  if (!result.ok) return result;
  const text = tidy(result.text);
  if (!text) return fail("no_text");
  // Refused whole, never cut.
  if (text.length > MAX_TEXT_CHARACTERS) return fail("text_limit");
  if (!hasUsableText(text)) return fail("no_words");
  return { ok: true, text };
}

function tidy(text: string): string {
  return text.toWellFormed().replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

async function readPdf(bytes: Uint8Array): Promise<Extraction> {
  if (!Buffer.from(bytes.subarray(0, 1024)).includes("%PDF-")) return fail("wrong_content");
  let timer: NodeJS.Timeout | undefined;
  const work = async (): Promise<Extraction> => {
    // A copy, because the reader takes the buffer it is given.
    const pdf = await getDocumentProxy(new Uint8Array(bytes), { verbosity: 0 });
    try {
      if (pdf.numPages > MAX_PAGES) return fail("too_many_pages");
      const { text } = await extractText(pdf, { mergePages: false });
      const joined = text.join("\n\n");
      return (joined.match(/[\p{L}\p{N}]/gu)?.length ?? 0) < MIN_PDF_CHARACTERS ? fail("no_text") : { ok: true, text: joined };
    } finally {
      await pdf.loadingTask.destroy();
    }
  };
  try {
    return await Promise.race([work(), new Promise<Extraction>((resolve) => { timer = setTimeout(() => resolve(fail("corrupt")), PDF_TIMEOUT_MS); })]);
  } catch (error) {
    return fail(error instanceof Error && error.name === "PasswordException" ? "password" : "corrupt");
  } finally {
    clearTimeout(timer);
  }
}

function readDocx(bytes: Uint8Array): Extraction {
  // A Word file with a password is not a zip: it is the older container format.
  if (startsWith(bytes, 0xd0, 0xcf, 0x11, 0xe0)) return fail("password");
  if (!startsWith(bytes, 0x50, 0x4b, 0x03, 0x04)) return fail("wrong_content");
  let entries = 0;
  let unpacked = 0;
  let unsafe = false;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      // Every entry is counted before anything is unpacked. Only the text of the document is opened,
      // into a buffer of the size it declares, so a file that lies cannot grow past it.
      filter: (file) => {
        entries += 1;
        unpacked += file.originalSize;
        if (entries > MAX_ZIP_ENTRIES || unpacked > MAX_UNPACKED_BYTES) unsafe = true;
        if (file.name !== "word/document.xml") return false;
        if (file.originalSize > MAX_XML_BYTES) unsafe = true;
        return !unsafe;
      },
    });
  } catch {
    return fail("corrupt");
  }
  if (unsafe) return fail("unsafe_archive");
  const xml = files["word/document.xml"];
  if (!xml) return fail("wrong_content");
  let source: string;
  try {
    source = new TextDecoder("utf-8", { fatal: true }).decode(xml);
  } catch {
    return fail("corrupt");
  }
  if (/<!DOCTYPE|<!ENTITY/i.test(source) || !/<\/w:document>\s*$/.test(source)) return fail("corrupt");
  return { ok: true, text: textOfDocument(source) };
}

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (text: string) => text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (whole, name: string) => {
  if (name[0] !== "#") return entities[name.toLowerCase()] ?? whole;
  const code = name[1]?.toLowerCase() === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1));
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
});

/** The words of each paragraph, in order. Nothing else in the file is read or run. */
function textOfDocument(xml: string): string {
  const out: string[] = [];
  for (const match of xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(tab|br|cr)(?:\s[^>]*)?\/>|<\/w:p>/g)) {
    out.push(match[1] !== undefined ? decode(match[1]) : match[2] === "tab" ? "\t" : "\n");
  }
  return out.join("");
}

function readPlain(bytes: Uint8Array): Extraction {
  // Known binary formats are refused even when they happen to decode.
  if (startsWith(bytes, 0x50, 0x4b, 0x03, 0x04) || startsWith(bytes, 0x25, 0x50, 0x44, 0x46) || startsWith(bytes, 0xd0, 0xcf, 0x11, 0xe0)) return fail("wrong_content");
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return fail("wrong_content");
  }
  return text.includes("\0") ? fail("wrong_content") : { ok: true, text };
}
