import { createClient } from "@/lib/supabase/server";
import { env, isAiConfigured } from "@/lib/env";
import { InvoiceUploader } from "./invoice-uploader";

/** Серверна обгортка: ресторани, доступні користувачу (RLS). */
export async function UploadChooser({ compact = true }: { compact?: boolean }) {
  const supabase = await createClient();
  const { data } = await supabase.from("restaurants").select("id, name").eq("is_archived", false).order("sort_order").order("name");
  return <InvoiceUploader restaurants={data ?? []} compact={compact} recognitionAvailable={isAiConfigured() || env.demoMode} />;
}
