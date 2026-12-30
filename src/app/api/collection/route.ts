import {getCollectionAccess} from "@/lib/collection-access";
import { apiRoute, ApiError, dbError, parseJson } from "@/lib/api";
import { collectionSchema, collectionAmountsWithTotals, amountSchema, collectionRowAppliesTo, CANTEEN_ONLY_KEYS, isCanteenCollection } from "@/lib/cash-collection";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const POST = apiRoute({ capability: "manageCollection", rateLimit: { limit: 120, windowSec: 300, key: "collection" } }, async (req, { session }) => {
  if(!(await getCollectionAccess()).edit)throw new ApiError(403,"forbidden");
  const body = await parseJson(req, collectionSchema);
  if (session.role === "restaurant_admin" && !session.restaurantIds.includes(body.restaurantId)) throw new ApiError(403, "forbidden");
  const db = await createClient();
  const { data: restaurant, error: readError } = await ((session.role === "hr_editor" || session.role === "collection_editor") ? createAdminClient() : db).from("restaurants").select("id,name").eq("organization_id", session.organizationId)
    .eq("id", body.restaurantId).eq("is_archived", false).maybeSingle();
  if (readError) dbError(readError);
  if (!restaurant) throw new ApiError(404, "not_found");
  if (CANTEEN_ONLY_KEYS.some(key=>key in body.amounts&&!collectionRowAppliesTo(key,restaurant.name)))throw new ApiError(422,"validation_error");
  if (isCanteenCollection(restaurant.name)&&(Object.keys(body.amounts).some(key=>!collectionRowAppliesTo(key,restaurant.name))||body.banquetPrepayments?.length||Object.keys(body.expenseComments??{}).length))throw new ApiError(422,"validation_error");
  let banquetEntries=body.banquetPrepayments;
  if(banquetEntries===undefined&&body.version!==null&&!isCanteenCollection(restaurant.name)){
    const old=await db.from("cash_collection_reports").select("banquet_prepayments").eq("organization_id",session.organizationId).eq("restaurant_id",body.restaurantId).eq("report_date",body.reportDate).eq("version",body.version).maybeSingle();
    if(old.error)dbError(old.error);
    if(!old.data)throw new ApiError(409,"version_conflict");
    banquetEntries=old.data.banquet_prepayments??[];
  }
  const calculated = collectionAmountsWithTotals(body.amounts, restaurant.name,banquetEntries,body.reportDate);
  if (!Object.values(calculated).every(v=>amountSchema.safeParse(v).success)) throw new ApiError(422,"validation_error");
  const values = { amounts: calculated, note: body.note, ...(body.expenseComments === undefined ? {} : {expense_comments:body.expenseComments}), ...(body.banquetPrepayments === undefined ? {} : { banquet_prepayments: body.banquetPrepayments }) };
  const result = body.version === null
    ? await db.from("cash_collection_reports").insert({ organization_id: session.organizationId, restaurant_id: body.restaurantId, report_date: body.reportDate, ...values }).select("version,updated_at").single()
    : await db.from("cash_collection_reports").update(values).eq("organization_id", session.organizationId).eq("restaurant_id", body.restaurantId)
      .eq("report_date", body.reportDate).eq("version", body.version).select("version,updated_at").maybeSingle();
  if (result.error?.code === "23505" || (!result.error && !result.data)) throw new ApiError(409, "version_conflict");
  if (result.error) dbError(result.error);
  return result.data;
});
