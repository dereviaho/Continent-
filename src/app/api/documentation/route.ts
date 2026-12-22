import { getHrRestaurantOwner } from "@/lib/hr-restaurant-scope.server";
import { normalizeHrPhoto } from "@/lib/hr-photo.server";
import { z } from "zod";
import { HR_JOB_FORM, isHrJobRole } from "@/lib/hr-job-instruction";
import { loadHrJobTemplates } from "@/lib/hr-job-instruction.server";
import { HR_FORMS } from "@/lib/hr-preview";
import { ApiError, apiRoute, parseJson } from "@/lib/api";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { HR_PHOTO_MAX, hrAttachmentInput, hrCommand, hrFieldsValid } from "@/lib/hr-documents";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const guard = { capability: "viewHrPreview" } as const;
const columns = "id,name,position,department,restaurant_id,is_accounting";
const attachmentColumns = "id,document_key,title,created_at";
const draftColumns = "form_key,fields,revision,updated_at";
const privateImageHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  "Content-Type": "image/jpeg",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
};
function fail(error: { code?: string } | null): void {
  if (error) {
    if (error.code === "42501") throw new ApiError(403, "forbidden");
    if (error.code === "23503") throw new ApiError(404, "hr_card_not_found");
    throw new ApiError(500, "hr_storage_error");
  }
}
function cardId(value: unknown) {
  const id = z.string().uuid().safeParse(value);
  if (!id.success) throw new ApiError(422, "invalid_card");
  return id.data;
}

export const GET = apiRoute(guard, async (req, { session }) => {
  if (session.isDemoOrg) throw new ApiError(403, "forbidden");
  const db = await createClient();
  const org = session.organizationId;
  const restaurantScoped = session.role === "restaurant_admin";
  const ownerId = restaurantScoped ? await getHrRestaurantOwner(db, session) : session.hrOwnerId ?? session.id;
  if (!ownerId) throw new ApiError(403, "forbidden");
  const q = req.nextUrl.searchParams;
  if (q.has("download")) {
    if (!restaurantScoped && session.role !== "owner" && !(session.role === "hr_editor" && session.hrOwnerId)) throw new ApiError(403, "forbidden");
    const form = HR_FORMS.find(({ id }) => id === q.get("download"));
    if (!form) throw new ApiError(404, "hr_form_not_found");
    let fields: Record<string, unknown> | null = null;
    if (q.has("card")) {
      const { data, error } = await db.from("hr_document_drafts").select("fields")
        .eq("organization_id", org).eq("owner_id", ownerId)
        .eq("card_id", cardId(q.get("card"))).eq("form_key", form.id).maybeSingle();
      fail(error);
      if (!data) throw new ApiError(404, "hr_draft_not_found");
      fields = data.fields as Record<string, unknown>;
    }
    const jobTemplate = form.id === HR_JOB_FORM ? (await loadHrJobTemplates(org)).find((entry) => entry.role_key === fields?.jobRole) : undefined;
    if (form.id === HR_JOB_FORM && !jobTemplate) throw new ApiError(422, "hr_invalid_fields");
    const format = q.get("format") ?? "docx";
    if (format !== "docx" && format !== "xlsx") throw new ApiError(422, "hr_invalid_format");
    const bytes = format === "xlsx"
      ? await (await import("@/lib/hr-xlsx.server")).makeHrXlsx(form.id, fields, jobTemplate)
      : await (await import("@/lib/hr-docx.server")).makeHrDocx(form.id, fields, jobTemplate);
    return new Response(new Uint8Array(bytes), { headers: {
      "Content-Type": format === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="continent-${form.id}-${fields ? "draft" : "template"}.${format}"`,
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
    }});
  }
  if (q.has("attachment")) {
    const { data, error } = await db.from("hr_document_attachments").select("jpeg")
      .eq("organization_id", org).eq("owner_id", ownerId)
      .eq("id", cardId(q.get("attachment"))).maybeSingle();
    fail(error);
    if (!data || typeof data.jpeg !== "string" || !/^\\x[\da-f]+$/i.test(data.jpeg)) {
      return new Response(null, { status: 404, headers: privateImageHeaders });
    }
    return new Response(new Uint8Array(Buffer.from(data.jpeg.slice(2), "hex")), { headers: privateImageHeaders });
  }
  if (q.has("photo")) {
    const { data, error } = await db.from("hr_employee_photos").select("jpeg").eq("organization_id", org)
      .eq("card_id", cardId(q.get("photo"))).maybeSingle();
    fail(error);
    if (!data || typeof data.jpeg !== "string" || !/^\\x[\da-f]+$/i.test(data.jpeg)) {
      return new Response(null, { status: 404, headers: privateImageHeaders });
    }
    const jpeg = Buffer.from(data.jpeg.slice(2), "hex");
    return new Response(new Uint8Array(jpeg), { headers: privateImageHeaders });
  }
  if (q.has("card")) {
    const id = cardId(q.get("card"));
    const [card, drafts, photo, attachments] = await Promise.all([
      db.from("hr_employee_cards").select("id").eq("organization_id", org).eq("id", id).maybeSingle(),
      db.from("hr_document_drafts").select(draftColumns).eq("organization_id", org).eq("card_id", id),
      db.from("hr_employee_photos").select("card_id").eq("organization_id", org).eq("card_id", id).maybeSingle(),
      db.from("hr_document_attachments").select(attachmentColumns).eq("organization_id", org)
        .eq("owner_id", ownerId).eq("card_id", id).order("created_at").order("id"),
    ]);
    for (const result of [card, drafts, photo, attachments]) fail(result.error);
    if (!card.data) throw new ApiError(404, "hr_card_not_found");
    return { drafts: drafts.data ?? [], hasPhoto: Boolean(photo.data), attachments: attachments.data ?? [] };
  }
  const [cards, restaurants] = await Promise.all([
    db.from("hr_employee_cards").select(columns).eq("organization_id", org).order("name").order("id").range(0, 999),
    (session.role === "hr_editor" ? createAdminClient() : db).from("restaurants").select("id,name").eq("organization_id", org).order("name"),
  ]);
  fail(cards.error);
  fail(restaurants.error);
  return { cards: cards.data ?? [], restaurants: restaurants.data ?? [] };
});

export const POST = apiRoute({ ...guard, rateLimit: { key: "hr-write", limit: 80, windowSec: 300 } }, async (req, { session }) => {
  if (session.isDemoOrg) throw new ApiError(403, "forbidden");
  const db = await createClient();
  const org = session.organizationId;
  const restaurantScoped = session.role === "restaurant_admin";
  const ownerId = restaurantScoped ? await getHrRestaurantOwner(db, session) : session.hrOwnerId ?? session.id;
  if (!ownerId) throw new ApiError(403, "forbidden");
  if (req.headers.get("content-type")?.startsWith("multipart/form-data")) {
    const length = Number(req.headers.get("content-length") || 0);
    if (length > HR_PHOTO_MAX + 32 * 1024) throw new ApiError(413, "hr_photo_too_large");
    const form = await req.formData().catch(() => { throw new ApiError(422, "hr_invalid_photo"); });
    const id = cardId(form.get("card"));
    const file = form.get("photo");
    if (!(file instanceof File) || !file.size) throw new ApiError(422, "hr_invalid_photo");
    if (file.size > HR_PHOTO_MAX) throw new ApiError(413, "hr_photo_too_large");
    const isAttachment = form.has("document_key");
    const details = isAttachment ? hrAttachmentInput.safeParse({
      document_key: form.get("document_key"), title: form.get("title") ?? "",
    }) : null;
    if (details && !details.success) throw new ApiError(422, "hr_invalid_attachment");
    let jpeg: Buffer;
    try {
      jpeg = await normalizeHrPhoto(Buffer.from(await file.arrayBuffer()), isAttachment);
    } catch {
      throw new ApiError(422, "hr_invalid_photo");
    }
    if (details?.success) {
      const { data, error } = await db.from("hr_document_attachments").insert({
        organization_id: org, owner_id: ownerId, card_id: id,
        ...details.data, jpeg: "\\x" + jpeg.toString("hex"),
      }).select(attachmentColumns).single();
      fail(error);
      return { attachment: data };
    }
    const { error } = await db.from("hr_employee_photos").upsert({
      organization_id: org, owner_id: ownerId, card_id: id, jpeg: "\\x" + jpeg.toString("hex"),
    }, { onConflict: "organization_id,card_id" });
    fail(error);
    return { ok: true };
  }
  const body = await parseJson(req, hrCommand);
  if (body.action === "create" || body.action === "edit") {
    const restaurant = body.workplace && body.workplace !== "accounting" ? body.workplace : null;
    // Admins cannot assign to accounting, unassigned, or another restaurant.
    if (restaurantScoped && (!restaurant || !session.restaurantIds.includes(restaurant))) throw new ApiError(403, "forbidden");
    if (restaurant) {
      const { data, error } = await (session.role === "hr_editor" ? createAdminClient() : db).from("restaurants").select("id").eq("organization_id", org).eq("id", restaurant).maybeSingle();
      fail(error);
      if (!data) throw new ApiError(422, "hr_invalid_workplace");
    }
    const values = { name: body.name, position: body.position, department: body.department,
      ...(body.workplace !== undefined && { restaurant_id: restaurant, is_accounting: body.workplace === "accounting" }) };
    const op = body.action === "create"
      ? db.from("hr_employee_cards").insert({ ...values, organization_id: org, owner_id: ownerId })
      : db.from("hr_employee_cards").update(values).eq("organization_id", org).eq("id", body.card);
    const { data, error } = await op.select(columns).maybeSingle();
    fail(error);
    if (!data) throw new ApiError(404, "hr_card_not_found");
    return { card: data };
  }
  if (body.action === "deleteCard") {
    if (session.role !== "owner") throw new ApiError(403, "forbidden");
    const { data, error } = await db.from("hr_employee_cards").delete().eq("organization_id", org)
      .eq("id", body.card).select("id").maybeSingle();
    fail(error);
    if (!data) throw new ApiError(404, "hr_card_not_found");
    return { ok: true };
  }
  if (body.action === "removePhoto") {
    if (session.role !== "owner") throw new ApiError(403, "forbidden");
    const { error } = await db.from("hr_employee_photos").delete().eq("organization_id", org).eq("card_id", body.card);
    fail(error);
    return { ok: true };
  }
  if (!hrFieldsValid(body.form, body.fields)) throw new ApiError(422, "hr_invalid_fields");
  if (body.form === HR_JOB_FORM && (!isHrJobRole(body.fields.jobRole) || !(await loadHrJobTemplates(org)).some((entry) => entry.role_key === body.fields.jobRole))) throw new ApiError(422, "hr_invalid_fields");
  const op = body.revision === 0
    ? db.from("hr_document_drafts").insert({ organization_id: org, owner_id: ownerId, card_id: body.card, form_key: body.form, fields: body.fields })
    : db.from("hr_document_drafts").update({ fields: body.fields, revision: body.revision + 1 })
      .eq("organization_id", org).eq("card_id", body.card).eq("form_key", body.form).eq("revision", body.revision);
  const { data, error } = await op.select(draftColumns).maybeSingle();
  if (error?.code === "23505") throw new ApiError(409, "hr_conflict");
  fail(error);
  if (!data) throw new ApiError(409, "hr_conflict");
  return { draft: data };
});
