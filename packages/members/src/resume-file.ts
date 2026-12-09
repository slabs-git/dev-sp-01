/**
 * Plain text from an uploaded resume: PDF, Word (.docx) or plain text. Everything happens in memory;
 * the file is never written anywhere.
 */
import { strFromU8, unzipSync } from "fflate";
import { extractTextItems } from "unpdf";

/** Uploads over this are refused (Vercel's request body limit is 4.5 MB). */
export const MAX_RESUME_BYTES = 4 * 1024 * 1024;
const MAX_PAGES = 10;
const MAX_TEXT = 60_000;

export type ResumeKind = "pdf" | "docx" | "text";
export type ResumeText = { ok: true; text: string } | { ok: false; message: string };

/** Recognise the file by its first bytes, not its name or the browser's type. */
export function resumeKind(bytes: Uint8Array): ResumeKind | undefined {
  const head = String.fromCharCode(...bytes.subarray(0, 5));
  if (head === "%PDF-") return "pdf";
  if (head.startsWith("PK\u0003\u0004")) return "docx";
  // Text: no NUL bytes in the first few KB.
  if (bytes.length > 0 && !bytes.subarray(0, 4096).includes(0)) return "text";
  return undefined;
}

/** Rebuild lines from positioned PDF text, keeping a wide gap between columns visible as spaces. */
async function pdfText(bytes: Uint8Array): Promise<string> {
  const { items, totalPages } = await extractTextItems(bytes);
  const pages: string[] = [];
  for (const page of items.slice(0, Math.min(totalPages, MAX_PAGES))) {
    const rows: { y: number; size: number; parts: { x: number; w: number; s: string }[] }[] = [];
    for (const it of page) {
      if (!it.str.trim()) continue;
      const size = it.fontSize || it.height || 10;
      const row = rows.find((r) => Math.abs(r.y - it.y) <= Math.max(2, size * 0.4));
      if (row) row.parts.push({ x: it.x, w: it.width, s: it.str });
      else rows.push({ y: it.y, size, parts: [{ x: it.x, w: it.width, s: it.str }] });
    }
    rows.sort((a, b) => b.y - a.y);
    pages.push(
      rows
        .map((r) => {
          r.parts.sort((a, b) => a.x - b.x);
          let line = "";
          let right = -Infinity;
          for (const p of r.parts) {
            const gap = p.x - right;
            if (line) line += gap > r.size * 2 ? "   " : gap > r.size * 0.15 ? " " : "";
            line += p.s;
            right = p.x + p.w;
          }
          return line.replace(/[^\S\n]{4,}/g, "   ");
        })
        .join("\n"),
    );
  }
  return pages.join("\n");
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};
const decode = (s: string) =>
  s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) => {
    if (e.startsWith("#x") || e.startsWith("#X"))
      return String.fromCodePoint(parseInt(e.slice(2), 16));
    if (e.startsWith("#")) return String.fromCodePoint(Number(e.slice(1)));
    return ENTITIES[e] ?? m;
  });

/** The body text of a .docx: one line per paragraph, list items marked as bullets. */
function docxText(bytes: Uint8Array): string {
  const files = unzipSync(bytes, { filter: (f) => f.name === "word/document.xml" });
  const xml = files["word/document.xml"];
  if (!xml) throw new Error("not a docx");
  const doc = strFromU8(xml);
  const paragraphs = doc.match(/<w:p[\s>][\s\S]*?<\/w:p>/g) ?? [];
  return paragraphs
    .map((p) => {
      const text = (p.match(/<w:t(?:\s[^>]*)?>[^<]*<\/w:t>|<w:tab\/>|<w:br\/>/g) ?? [])
        .map((t) => (t === "<w:tab/>" ? "   " : t === "<w:br/>" ? "\n" : t.replace(/<[^>]+>/g, "")))
        .join("");
      const isList = /<w:numPr>/.test(p);
      return decode(isList && text.trim() ? `• ${text}` : text);
    })
    .join("\n");
}

/** Extract text, or a message the member can act on. */
export async function resumeText(bytes: Uint8Array): Promise<ResumeText> {
  if (bytes.length === 0) return { ok: false, message: "Choose your resume to upload." };
  if (bytes.length > MAX_RESUME_BYTES)
    return { ok: false, message: "That file is over 4 MB. Try saving a smaller PDF." };
  const kind = resumeKind(bytes);
  if (!kind) return { ok: false, message: "Use a PDF, Word (.docx) or plain text file." };
  let text: string;
  try {
    text =
      kind === "pdf"
        ? await pdfText(bytes)
        : kind === "docx"
          ? docxText(bytes)
          : new TextDecoder().decode(bytes);
  } catch {
    return {
      ok: false,
      message:
        kind === "pdf"
          ? "We couldn’t read that PDF. If it’s password protected, save a copy without the password."
          : "We couldn’t read that file. Try saving it as a PDF.",
    };
  }
  text = text.slice(0, MAX_TEXT);
  if (text.replace(/\s/g, "").length < 40) {
    return {
      ok: false,
      message:
        kind === "pdf"
          ? "That PDF has no text we can read, which usually means it’s a scan. Try the Word file or a PDF exported from it."
          : "That file looks empty.",
    };
  }
  return { ok: true, text };
}
