import { z } from "zod";
import { ApiError, apiRoute, parseJson } from "@/lib/api";
import { kyivDay } from "@/lib/invoice-export-date";
import { createClient } from "@/lib/supabase/server";
import { monthAfter, transferInput, transferMonth } from "@/lib/transfer-input";

export const dynamic = "force-dynamic";
const permission = { capability: "confirmInvoices" } as const;
const columns = "id,source_restaurant_id,destination_restaurant_id,transfer_number,transfer_date,created_at,note,total_amount,items,received_at";
type RestaurantChoice = { id: string; name: string; canSend: boolean; canReceive: boolean };
type Balance = { restaurant_id: string; name: string; profit_code: string | null; unit: string; incoming: string; outgoing: string; net: string };

export const GET = apiRoute(permission, async (request, { session }) => {
  const q = request.nextUrl.searchParams;
  const month = transferMonth.parse(q.get("month") ?? kyivDay().slice(0, 7));
  const focus = q.has("focus") ? z.uuid().parse(q.get("focus")) : null;
  const db = await createClient();
  const monthDate = month + "-01";
  const transfers = () => db.from("stock_transfers").select(columns).eq("organization_id", session.organizationId)
    .gte("transfer_date", monthDate).lt("transfer_date", monthAfter(month));
  const [directory, recent, opened, first] = await Promise.all([
    db.rpc("transfer_restaurants"),
    transfers().order("transfer_date", { ascending: false }).order("created_at", { ascending: false }).order("id").limit(100),
    focus ? transfers().eq("id", focus).maybeSingle() : null,
    db.rpc("stock_transfer_balances", { p_month: monthDate }).range(0, 999),
  ]);
  const problem = directory.error ?? recent.error ?? opened?.error ?? first.error;
  if (problem) throw problem;
  const allBalances = [...((first.data ?? []) as Balance[])];
  for (let offset = 1000; allBalances.length === offset; offset += 1000) {
    if (offset >= 10000) throw new ApiError(422, "transfer_summary_limit");
    const page = await db.rpc("stock_transfer_balances", { p_month: monthDate }).range(offset, offset + 999);
    if (page.error) throw page.error;
    allBalances.push(...((page.data ?? []) as Balance[]));
  }
  const restaurants = (directory.data ?? []) as RestaurantChoice[];
  const receivingIds = new Set(restaurants.filter((restaurant) => restaurant.canReceive).map(({ id }) => id));
  const rows = (recent.data ?? []);
  const linked = opened?.data;
  if (linked && !rows.some(({ id }) => id === linked.id)) rows.unshift(linked);
  return { month, restaurants: restaurants.map(({ id, name, canSend }) => ({ id, name, canSend })),
    transfers: rows.map((row) => ({ ...row, canReceive: !row.received_at && receivingIds.has(row.destination_restaurant_id) })),
    balances: allBalances };
});

export const POST = apiRoute({ ...permission, rateLimit: { limit: 50, windowSec: 300, key: "stock-transfer" } },
  async (request) => {
    const input = await parseJson(request, transferInput);
    const db = await createClient();
    const { data, error } = await db.rpc("create_stock_transfer", {
      p_request: input.request_id, p_source: input.source_restaurant_id, p_destination: input.destination_restaurant_id,
      p_date: input.transfer_date, p_number: input.transfer_number, p_note: input.note, p_items: input.items,
    });
    if (error?.code === "42501") throw new ApiError(403, "forbidden");
    if (error?.code === "23505") throw new ApiError(409, error.message === "transfer_request_conflict" ? "transfer_request_conflict" : "transfer_duplicate_number");
    if (error?.code === "22023") throw new ApiError(422, ["transfer_invalid_restaurant","transfer_unknown_code"].includes(error.message) ? error.message : "transfer_invalid");
    if (error) throw error;
    if (typeof data !== "string") throw new ApiError(500, "internal_error");
    return { id: data };
  });
