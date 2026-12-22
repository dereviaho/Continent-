export const HR_JOB_FORM = "job-instruction";
export const HR_JOB_ROLES = [
  ["cook", "Кухар"], ["dishwasher", "Мийниця посуду"], ["waiter", "Офіціант"],
  ["housekeeper", "Покоївка"], ["hostess", "Хостес (ресепшіоніст)"], ["engineer", "Інженер"],
  ["director", "Директор"], ["bartender", "Бармен"], ["hotel-admin", "Адміністратор готелю"],
  ["restaurant-admin", "Адміністратор ресторану"], ["cashier", "Касир ресторану"], ["chef", "Шеф-кухар"],
] as const;
export type HrJobTemplate = { role_key: string; title: string; paragraphs: string[] };
export const isHrJobRole = (role: unknown): role is string => HR_JOB_ROLES.some(([key]) => key === role);
export function renderJobParagraphs(template: HrJobTemplate, fields: Record<string, unknown> | null) {
  const val = (key: string) => typeof fields?.[key] === "string" && fields[key].trim() ? fields[key].trim() : "________________";
  return template.paragraphs.map((paragraph) => paragraph.replace(/\{\{(employer|appointment)\}\}/g, (_, key: string) => val(key)));
}
