import { apiRoute, dbError, parseJson } from "@/lib/api";
import { createClient } from "@/lib/supabase/server";
import { restaurantSchema } from "@/lib/validation/restaurant";

/** Ресторани додаються без зміни коду — лише керівник. */
export const POST = apiRoute({ capability: "manageRestaurants" }, async (req, { session }) => {
  const body = await parseJson(req, restaurantSchema);
  const supabase = await createClient();
  const { data, error } = await supabase.from("restaurants").insert({ ...body, organization_id: session.organizationId }).select("id").single();
  if (error) dbError(error);
  return { id: data!.id };
});
