// Small files made in memory for the tests. Nothing here is real client information.
import PDFDocument from "pdfkit";
import { zipSync, strToU8 } from "fflate";

export const text = (value: string) => new TextEncoder().encode(value);

export function pdf(lines: string[], options: { userPassword?: string } = {}): Promise<Uint8Array> {
  const document = new PDFDocument({ pdfVersion: "1.7", ...options });
  const chunks: Uint8Array[] = [];
  document.on("data", (chunk: Uint8Array) => chunks.push(chunk));
  const done = new Promise<Uint8Array>((resolve) => document.on("end", () => resolve(new Uint8Array(Buffer.concat(chunks)))));
  lines.forEach((line, index) => document.text(line, 50, 50 + index * 20));
  // With no lines this is a page holding only a shape, like a scan without readable text.
  if (lines.length === 0) document.rect(40, 40, 200, 200).fill("#888");
  document.end();
  return done;
}

const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function docx(paragraphs: string[], extra: Record<string, Uint8Array> = {}): Uint8Array {
  const body = paragraphs.map((line) => `<w:p><w:r><w:t xml:space="preserve">${escape(line)}</w:t></w:r></w:p>`).join("");
  return zipSync({
    "[Content_Types].xml": strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
    "word/document.xml": strToU8(`<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`),
    ...extra,
  });
}
