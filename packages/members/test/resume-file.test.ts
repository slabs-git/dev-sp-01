import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { MAX_RESUME_BYTES, parseResume, resumeText } from "../src/index.js";

/** A minimal one-page PDF; each line is [x, y, text]. */
function pdf(lines: [number, number, string][]): Uint8Array {
  const stream = lines.map(([x, y, t]) => `BT /F1 11 Tf ${x} ${y} Td (${t}) Tj ET`).join("\n");
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return strToU8(out);
}

/** A minimal .docx with one paragraph per entry; list items get numbering. */
function docx(paras: { text: string; list?: boolean }[]): Uint8Array {
  const body = paras
    .map(
      (p) =>
        `<w:p>${p.list ? '<w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>' : ""}${p.text
          .split("\t")
          .map(
            (t, i) =>
              `${i ? "<w:r><w:tab/></w:r>" : ""}<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`,
          )
          .join("")}</w:p>`,
    )
    .join("");
  return zipSync({
    "[Content_Types].xml": strToU8("<Types/>"),
    "word/document.xml": strToU8(
      `<?xml version="1.0"?><w:document xmlns:w="x"><w:body>${body}</w:body></w:document>`,
    ),
  });
}

describe("resume files", () => {
  it("reads a PDF, keeping columns on one line apart", async () => {
    const file = pdf([
      [72, 720, "EXPERIENCE"],
      [72, 700, "Staff Engineer, Initech"],
      [420, 700, "Jan 2020 - Present"],
      [72, 684, "- Cut AWS costs by 30% with Terraform"],
      [72, 668, "Engineer, Initrode"],
      [420, 668, "2016 - 2019"],
    ]);
    const r = await resumeText(file);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.text.split("\n")[1]).toMatch(/^Staff Engineer, Initech {3}Jan 2020 - Present$/);
    expect(parseResume(r.text).blocks).toMatchObject([
      {
        title: "Staff Engineer",
        org: "Initech",
        start: "2020-01",
        end: "",
        outcomes: ["Cut AWS costs by 30% with Terraform"],
        skills: ["AWS", "Terraform"],
      },
      { title: "Engineer", org: "Initrode", start: "2016-01", end: "2019-12" },
    ]);
  });

  it("reads a Word file, with list items as bullets", async () => {
    const r = await resumeText(
      docx([
        { text: "Experience" },
        { text: "Nurse, St. Mary&apos;s Hospital\tMay 2018 – Present" },
        { text: "Led triage for a 30-bed ER &amp; trained 6 new nurses", list: true },
      ]),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(parseResume(r.text).blocks).toMatchObject([
      {
        title: "Nurse",
        org: "St. Mary's Hospital",
        start: "2018-05",
        outcomes: ["Led triage for a 30-bed ER & trained 6 new nurses"],
      },
    ]);
  });

  it("reads plain text", async () => {
    const r = await resumeText(strToU8("Experience\nTeacher, Lincoln High School   2012 - 2020\n"));
    expect(r).toEqual({
      ok: true,
      text: "Experience\nTeacher, Lincoln High School   2012 - 2020\n",
    });
  });

  it("explains what's wrong with files it can't use", async () => {
    const msg = async (b: Uint8Array) => {
      const r = await resumeText(b);
      return r.ok ? "" : r.message;
    };
    expect(await msg(new Uint8Array())).toMatch(/Choose/);
    expect(await msg(new Uint8Array(MAX_RESUME_BYTES + 1).fill(65))).toMatch(/over 4 MB/);
    expect(await msg(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0]))).toMatch(/PDF, Word/);
    expect(await msg(strToU8("%PDF-1.4 broken"))).toMatch(/couldn’t read that PDF/);
    expect(await msg(zipSync({ "a.txt": strToU8("hi") }))).toMatch(/couldn’t read that file/);
    expect(await msg(pdf([[72, 720, "Hi"]]))).toMatch(/scan/);
    expect(await msg(strToU8("hello"))).toMatch(/empty/);
  });
});
