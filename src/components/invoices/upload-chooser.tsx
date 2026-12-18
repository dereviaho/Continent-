import { createClient } from "@/lib/supabase/server";
import { env, isAiConfigured } from "@/lib/env";
import { InvoiceUploader } from "./invoice-uploader";

/** Серверна обгортка: ресторани, доступні користувачу (RLS). */
export async function UploadChooser({ compact = true, transfer }: { compact?: boolean; transfer?: { id: string; month: string } }) {
  const supabase = await createClient();
  const { data } = await supabase.from("restaurants").select("id, name").eq("is_archived", false).order("sort_order").order("name");
  return <InvoiceUploader restaurants={data ?? []} compact={compact} transfer={transfer} recognitionAvailable={isAiConfigured() || env.demoMode} />;
}
