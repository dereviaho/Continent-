import { z } from "zod";
import { HR_JOB_FORM, isHrJobRole } from "./hr-job-instruction";
import { HR_FORMS } from "./hr-preview";

const id = z.string().uuid();
const cardValues = {
  name: z.string().trim().min(2).max(200),
  position: z.string().trim().max(150),
  department: z.string().trim().max(150),
  workplace: z.union([id, z.literal("accounting"), z.literal("")]).optional(),
};

export const hrCommand = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("create"), ...cardValues }),
  z.strictObject({ action: z.literal("edit"), card: id, ...cardValues }),
  z.strictObject({ action: z.literal("draft"), card: id, form: z.string().max(30), revision: z.number().int().min(0).max(2_000_000_000),
    fields: z.record(z.string().max(64), z.string().max(2500)) }),
  z.strictObject({ action: z.literal("removePhoto"), card: id }),
  z.strictObject({ action: z.literal("deleteCard"), card: id, confirmed: z.literal(true) }),
]);
export function hrFieldsValid(formId: string, fields: Record<string, string>) {
  const form = HR_FORMS.find(({ id }) => id === formId);
  if (formId === HR_JOB_FORM && !isHrJobRole(fields.jobRole)) return false;
  if (!form || Object.keys(fields).length > form.fields.length || JSON.stringify(fields).length > 40_000) return false;
  return Object.keys(fields).every((key) => form.fields.some(([allowed]) => allowed === key));
}
export const HR_PHOTO_MAX = 4 * 1024 * 1024;
export const HR_JPEG_MAX = 512 * 1024;
export type HrCard = { id: string; name: string; position: string; department: string; restaurant_id?: string | null; is_accounting?: boolean };
export type HrRestaurant = { id: string; name: string };
export function hrWorkplace(card: HrCard) { return card.is_accounting ? "accounting" : card.restaurant_id ?? ""; }
export type HrDraft = { form_key: string; fields: Record<string, string>; revision: number; updated_at: string };


export const HR_DOC_JPEG_MAX = 2 * 1024 * 1024;
export const HR_ATTACHMENT_KEYS = [...HR_FORMS.map(({ id }) => id), "sanitary", "other"];
export const hrAttachmentInput = z.object({
  document_key: z.string().refine((value) => HR_ATTACHMENT_KEYS.includes(value)),
  title: z.string().trim().max(140),
}).refine(({ document_key, title }) => document_key !== "other" || title.length > 0);
export type HrAttachment = { id: string; document_key: string; title: string; created_at: string };
