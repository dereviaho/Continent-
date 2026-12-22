import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import { HR_JOB_FORM, renderJobParagraphs, type HrJobTemplate } from "./hr-job-instruction";
import { HR_FORMS } from "./hr-preview";

const clean = (s: string) => Array.from(s).filter((c) => {
  const n = c.codePointAt(0)!;
  return n === 9 || n === 10 || n === 13 || (n >= 32 && n !== 0xfffe && n !== 0xffff && (n < 0xd800 || n > 0xdfff));
}).join("");

// The supplied personnel forms use prose rather than a label/value printout.
function personnelParagraphs(formKey: string, fields: Record<string, unknown> | null): Paragraph[] | null {
  if (!["hiring-order", "dismissal-order", "hiring-application", "dismissal-application"].includes(formKey)) return null;
  const raw = (key: string) => typeof fields?.[key] === "string" ? clean(fields[key]).trim() : "";
  const val = (key: string, fallback = "") => raw(key) || fallback || "________________";
  const date = (key: string) => {
    const value = raw(key);
    return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.split("-").reverse().join(".") : value || "«___» __________ 20__";
  };
  const p = (text: string, alignment: typeof AlignmentType[keyof typeof AlignmentType] = AlignmentType.LEFT, bold = false) =>
    new Paragraph({ alignment, spacing: { after: 180 }, children: [new TextRun({ text, bold })] });
  const center = (t: string) => p(t, AlignmentType.CENTER, true);
  const right = (t: string) => p(t, AlignmentType.RIGHT);
  const hiring = formKey.startsWith("hiring");
  const caption = p(fields ? "Робоча чернетка. Не підписаний документ." : "Порожня робоча форма.", AlignmentType.CENTER);
  if (formKey.endsWith("application")) {
    const children = [
      caption, right("Директору " + val("employer")), right(val("director")),
      right(val("nameGenitive", raw("name"))), right(val("registeredAddress")), right("Телефон: " + val("phone")),
      center("ЗАЯВА"),
      p(hiring
        ? `Прошу прийняти мене на посаду ${val("positionGenitive", raw("position"))} з ${date("startDate")} року, ${val("employmentType", "за основним місцем роботи")}.`
        : `Прошу звільнити мене з посади ${val("positionGenitive", raw("position"))} з ${date("endDate")} року, ${val("reason", "за власним бажанням")}.`),
    ];
    if (hiring) {
      children.push(p("До заяви додаю такі документи:"));
      for (let i = 1; i <= 5; i++) children.push(p(`${i}. ${val("attachment" + i)}`));
    }
    children.push(p(`${date("date")} року                         Підпис _________________`));
    return children;
  }
  const name = val("nameAccusative", raw("name"));
  const shortName = val("nameShortGenitive", raw("name"));
  const position = val("positionGenitive", raw("position"));
  const children = [caption, p(val("employer"), AlignmentType.CENTER, true),
    ...(raw("companyCode") ? [p("Код ЄДРПОУ: " + raw("companyCode"))] : []),
    p(`м. ${val("city")}                                      ${date("date")} року`),
    center("НАКАЗ № " + val("number")),
    p(`Про ${hiring ? "прийняття на роботу" : "звільнення"} ${shortName}`, AlignmentType.LEFT, true)];
  if (hiring) {
    children.push(p("НАКАЗУЮ:", AlignmentType.LEFT, true),
      p(`${name} прийняти на посаду ${position} (КП ${val("occupationCode")}) ${val("employer")} з ${date("startDate")} року з оплатою праці ${val("salary", "згідно зі штатним розписом")}.`));
    for (const [k, label] of [["employmentType","Вид роботи"],["contractPeriod","Строк договору"],["schedule","Режим роботи"],["allowances","Доплати"],["probation","Випробування"]]) {
      if (raw(k)) children.push(p(label + ": " + raw(k)));
    }
  } else {
    children.push(p(`1. Звільнити ${name} з посади ${position} ${val("employer")} з ${date("endDate")} року, ${val("reason")}, згідно з ${val("legalBasis")}.`),
      p("2. Бухгалтерії провести остаточний розрахунок із працівником." + (raw("unusedLeaveDays") ? ` Компенсація за ${raw("unusedLeaveDays")} календарних днів невикористаної щорічної основної відпустки за період з ${date("leaveFrom")} по ${date("leaveTo")}.` : "") + (raw("settlement") ? " " + raw("settlement") : "")));
  }
  for (const [k, label] of [["personnel", "Табельний номер"], ["department", "Підрозділ"]]) if (raw(k)) children.push(p(label + ": " + raw(k)));
  children.push(p("Підстава: " + val("basis", `заява ${shortName} від ${date("basisDate")} року.`)),
    p(`${val("signatory", "Директор")}                         _________________`),
    p(hiring ? "З наказом, правилами внутрішнього трудового розпорядку, посадовою інструкцією, шкідливими і небезпечними умовами праці на робочому місці ознайомлений(на)." : "З наказом ознайомлений(а)."),
    p(`_________________                         ${val("nameShort", raw("name"))}`),
    p("Дата ознайомлення: " + date("ackDate")));
  return children;
}

function jobInstructionParagraphs(template: HrJobTemplate, fields: Record<string, unknown> | null) {
  const value = (key: string) => typeof fields?.[key] === "string" ? clean(fields[key]).trim() || "____________" : "____________";
  const para = (text: string, bold = false, alignment: typeof AlignmentType[keyof typeof AlignmentType] = AlignmentType.LEFT) =>
    new Paragraph({ alignment, spacing: { after: 125 }, children: [new TextRun({ text: clean(text), bold })] });
  const isDirector = template.role_key === "director";
  return [
    para(value("employer"), true, AlignmentType.CENTER),
    para(isDirector ? `ЗАТВЕРДЖЕНО рішенням зборів учасників • протокол № ${value("protocolNumber")} від ${value("protocolDate")} • Голова зборів: ${value("signatory")}` : `ЗАТВЕРДЖУЮ • Директор: ${value("signatory")} • ${value("date")}`, false, AlignmentType.RIGHT),
    para("ПОСАДОВА ІНСТРУКЦІЯ — " + template.title.toUpperCase(), true, AlignmentType.CENTER),
    para(`№ ${value("number")} • ${value("city")} • ${value("date")}`),
    para(`Працівник: ${value("name")} • Підрозділ: ${value("department")}`),
    para("Робоча чернетка. Не підписаний документ.", false, AlignmentType.CENTER),
    ...renderJobParagraphs(template, fields).map((paragraph) => para(paragraph, /^[IІVX]+\./.test(paragraph))),
    para(`З інструкцією ознайомлений(а): ${value("name")}   Підпис __________   Дата ${value("ackDate")}`),
  ];
}

export async function makeHrDocx(formKey: string, fields: Record<string, unknown> | null, jobTemplate?: HrJobTemplate) {
  const form = HR_FORMS.find((entry) => entry.id === formKey);
  if (!form) throw new Error("unknown form");
  const caption = fields ? "Робоча чернетка • не підписаний документ" : "Порожня робоча форма • не оригінал бланка";
  const personnel = formKey === HR_JOB_FORM && jobTemplate ? jobInstructionParagraphs(jobTemplate, fields) : personnelParagraphs(formKey, fields);
  const children: Paragraph[] = personnel ?? [
    new Paragraph({ text: form.title.replace(" · ", " — "), heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: [new TextRun({ text: caption.replace(" • ", ". "), italics: true, size: 20 })] }),
  ];
  if (!personnel) for (const [key, label] of form.fields) {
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
