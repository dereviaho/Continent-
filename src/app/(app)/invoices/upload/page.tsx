import { requireCapability } from "@/lib/auth";
import { getT } from "@/lib/i18n/server";
import { PageHeader } from "@/components/common";
import { UploadChooser } from "@/components/invoices/upload-chooser";

export default async function UploadPage() {
  await requireCapability("uploadInvoices");
  const { t } = await getT();
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title={t("upload.title")} />
      <UploadChooser compact={false} />
    </div>
  );
}
