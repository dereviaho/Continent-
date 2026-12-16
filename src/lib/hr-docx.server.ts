import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import { HR_FORMS } from "./hr-preview";

const clean = (s: string) => Array.from(s).filter((c) => {
  const n = c.codePointAt(0)!;
  return n === 9 || n === 10 || n === 13 || (n >= 32 && n !== 0xfffe && n !== 0xffff && (n < 0xd800 || n > 0xdfff));
}).join("");

export async function makeHrDocx(formKey: string, fields: Record<string, unknown> | null) {
  const form = HR_FORMS.find((entry) => entry.id === formKey);
  if (!form) throw new Error("unknown form");
  const caption = fields ? "Робоча чернетка • не підписаний документ" : "Порожня робоча форма • не оригінал бланка";
  const children: Paragraph[] = [
    new Paragraph({ text: form.title.replace(" · ", " — "), heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: [new TextRun({ text: caption.replace(" • ", ". "), italics: true, size: 20 })] }),
  ];
  for (const [key, label] of form.fields) {
    const value = typeof fields?.[key] === "string" ? clean(fields[key]).trim() : "";
    children.push(new Paragraph({ keepNext: true, spacing: { before: 130, after: 35 }, children: [new TextRun({ text: label, bold: true })] }));
    for (const line of (value || "________________________________________________").split(/\r\n|\r|\n/)) {
      children.push(new Paragraph({ text: line, spacing: { after: 65, line: 260 }, widowControl: true }));
    }
  }
  return Packer.toBuffer(new Document({
    title: form.title,
    styles: { default: { document: { run: { font: "Times New Roman", size: 24 } },
      title: { run: { font: "Times New Roman", size: 34, color: "000000", bold: true }, paragraph: { spacing: { after: 180 }, keepNext: true } } } },
    sections: [{ properties: { page: { size: { width: 11906, height: 16838 },
      margin: { top: 1100, right: 1250, bottom: 1100, left: 1250 } } }, children }],
  }));
}
