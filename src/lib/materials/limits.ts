// Safe to use in the browser. The database and the storage bucket enforce the same numbers.
export const MAX_FILES = 5;
export const MAX_FILE_BYTES = 4 * 1024 * 1024;
export const MAX_TEXT_CHARACTERS = 60_000;

export const fileTypes = ["pdf", "docx", "txt", "md"] as const;
export type FileType = (typeof fileTypes)[number];

export const typeNames: Record<FileType, string> = { pdf: "PDF", docx: "Word document", txt: "Text", md: "Markdown" };

export const contentTypes: Record<FileType, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
  md: "text/markdown",
};

/** The type the name claims. The content is checked separately, on the server. */
export function typeFromName(name: string): FileType | null {
  const extension = /\.([a-z]+)$/i.exec(name)?.[1]?.toLowerCase();
  return extension === "markdown" ? "md" : fileTypes.find((type) => type === extension) ?? null;
}

/** A name that is safe to store and show: no folders, control characters or extreme length. */
export function safeFilename(name: string): string {
  const cleaned = name.replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, "").split(/[\\/]/).at(-1)!.trim().normalize("NFC");
  if (cleaned.length <= 150) return cleaned;
  const end = cleaned.slice(cleaned.lastIndexOf("."));
  return `${cleaned.slice(0, 150 - end.length)}${end}`.toWellFormed();
}

export const failureReasons = {
  empty: "The file is empty.",
  too_large: "The file is larger than 4 MB.",
  wrong_content: "The content does not match the file type, or the type is not supported.",
  corrupt: "Could not be read. The file may be damaged.",
  password: "The file is protected with a password. Save a copy without one.",
  no_text: "No readable text. Scanned pages and images cannot be read.",
  no_words: "No usable words were found, so it is not given to Claude.",
  unsafe_archive: "The document unpacks to far more than its size allows, so it was not opened.",
  too_many_pages: "The PDF has more than 100 pages.",
  text_limit: "Its text would take this proposal over 60,000 characters. Remove another file or shorten this one.",
  not_uploaded: "The upload did not finish.",
  extraction_error: "Reading the file failed. Remove it and try again.",
} as const;
export type FailureReason = keyof typeof failureReasons;
