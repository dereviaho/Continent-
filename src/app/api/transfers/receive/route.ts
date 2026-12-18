import { ApiError, apiRoute, parseJson } from "@/lib/api";
import { createClient } from "@/lib/supabase/server";
import { receiveTransferInput } from "@/lib/transfer-input";

export const POST = apiRoute({ capability: "confirmInvoices", rateLimit: { limit: 60, windowSec: 300, key: "stock-transfer-receive" } },
  async (request) => {
    const body = await parseJson(request, receiveTransferInput);
    const db = await createClient();
    const { data, error } = await db.rpc("receive_stock_transfer", { p_id: body.id, p_actual: body.actual_quantities });
    if (error?.code === "42501") throw new ApiError(403, "forbidden");
    if (error?.code === "P0002") throw new ApiError(404, "transfer_not_found");
    if (error?.code === "22023") throw new ApiError(422, "transfer_quantity_mismatch");
    if (error) throw error;
    if (typeof data !== "string") throw new ApiError(500, "internal_error");
    return { received_at: data };
  });
