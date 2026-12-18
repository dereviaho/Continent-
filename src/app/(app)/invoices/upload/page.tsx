import { z } from "zod";
import { transferMonth } from "@/lib/transfer-input";
import { requireCapability } from "@/lib/auth";
import { getT } from "@/lib/i18n/server";
import { PageHeader } from "@/components/common";
import { UploadChooser } from "@/components/invoices/upload-chooser";

export default async function UploadPage({ searchParams }: { searchParams: Promise<{ transfer?: string; month?: string }> }) {
  await requireCapability("uploadInvoices");
  const { t } = await getT();
  const params = await searchParams;
  const id = z.uuid().safeParse(params.transfer);
  const month = transferMonth.safeParse(params.month);
  const transfer = id.success && month.success ? { id: id.data, month: month.data } : undefined;
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title={t("upload.title")} />
      <UploadChooser compact={false} transfer={transfer} />
    </div>
  );
}
