import Link from "next/link";
import { Search } from "lucide-react";
import { requireCapability } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { getT } from "@/lib/i18n/server";
import { categoryName } from "@/lib/i18n/core";
import { normalizeText } from "@/lib/normalize";
import { formatMoney } from "@/lib/money";
import { env, isAiConfigured } from "@/lib/env";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Input, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState, ExportLink, PageHeader, Pagination } from "@/components/common";
import { CategoryCreate, CategoryEdit, MergePair, ProductCreate } from "@/components/forms/product-buttons";
import { cn, formatDate, withParams } from "@/lib/utils";

const PAGE = 50;

export default async function ProductsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireCapability("manageProducts");
  const sp = await searchParams;
  const { t, locale } = await getT();
  const supabase = await createClient();
  const tab = sp.tab === "merge" || sp.tab === "categories" || sp.tab === "profit" ? sp.tab : "list";
  const q = typeof sp.q === "string" ? sp.q.slice(0, 100) : "";
  const cat = typeof sp.category === "string" && /^[0-9a-f-]{36}$/.test(sp.category) ? sp.category : "";
  const archived = sp.archived === "1";
  const page = Math.max(1, Number(sp.page) || 1);
  const { data: cats } = await supabase.from("product_categories").select("id, code, name, sort_order, is_archived").order("sort_order");
  const activeCats = (cats ?? []).filter((c) => !c.is_archived);

  const tabs = [
    { key: "list", label: t("prod.title") },
    { key: "profit", label: t("prod.profitCatalogue") },
    { key: "merge", label: t("prod.mergeTitle") },
    { key: "categories", label: t("prod.categories") },
  ];

  let content: React.ReactNode = null;
  if (tab === "list") {
    let query = supabase.from("products").select("id, name, base_unit, package_size, profit_code, current_price, current_price_date, category_id, is_archived, suppliers:current_price_supplier_id(name)", { count: "exact" })
      .eq("is_archived", archived).order("name").range((page - 1) * PAGE, page * PAGE - 1);
    if (q) query = query.ilike("normalized_name", `%${normalizeText(q).replace(/[%_]/g, "")}%`);
    if (cat) query = query.eq("category_id", cat);
    const { data, count } = await query;
    content = (
      <>
        <form className="mb-4 grid gap-2 sm:grid-cols-[1fr_220px_auto_auto]" action="/products">
          <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" /><Input name="q" defaultValue={q} placeholder={t("common.search")} className="pl-9" /></div>
          <Select name="category" defaultValue={cat}><option value="">{t("inv.category")}: {t("common.all")}</option>{activeCats.map((c) => <option key={c.id} value={c.id}>{categoryName(t, c.code, c.name)}</option>)}</Select>
          <label className="flex items-center gap-2 px-2 text-sm"><input type="checkbox" name="archived" value="1" defaultChecked={archived} /> {t("common.archived")}</label>
          <button className={buttonVariants()}>{t("common.apply")}</button>
        </form>
        <Card className="overflow-hidden">
          {!data?.length ? <EmptyState text={t("common.noData")} /> : (
            <Table>
              <thead><tr><Th>{t("common.name")}</Th><Th>{t("prod.profitCode")}</Th><Th>{t("inv.category")}</Th><Th className="text-right">{t("prod.currentPrice")}</Th><Th>{t("inv.supplier")}</Th><Th>{t("common.date")}</Th></tr></thead>
              <tbody>
                {data.map((p) => {
                  const c = activeCats.find((x) => x.id === p.category_id) ?? (cats ?? []).find((x) => x.id === p.category_id);
                  return (
                    <Tr key={p.id}>
                      <Td><Link href={`/products/${p.id}`} className="font-medium hover:underline">{p.name}</Link> <span className="text-xs text-muted">{p.base_unit}{p.package_size ? ` · ${Number(p.package_size)}` : ""}</span></Td>
                      <Td className="break-all text-muted">{p.profit_code ?? "—"}</Td>
                      <Td className="text-muted">{c ? categoryName(t, c.code, c.name) : "—"}</Td>
                      <Td className="text-right font-medium">{p.current_price ? `${formatMoney(p.current_price, locale)}/${p.base_unit}` : <span className="text-xs text-muted">{t("prod.noPrice")}</span>}</Td>
                      <Td className="max-w-56 truncate text-muted">{(p.suppliers as unknown as { name: string } | null)?.name ?? "—"}</Td>
                      <Td className="text-muted">{formatDate(p.current_price_date, locale)}</Td>
                    </Tr>
                  );
                })}
              </tbody>
            </Table>
          )}
          <Pagination base="/products" sp={sp} page={page} total={count ?? 0} pageSize={PAGE} t={t} />
        </Card>
      </>
    );
  } else if (tab === "profit") {
    const term = q.trim().replace(/[%_\\]/g, "");
    let query = supabase.from("profit_catalogue").select("code, name", { count: "exact" })
      .eq("organization_id", session.organizationId).order("name").order("code")
      .range((page - 1) * PAGE, page * PAGE - 1);
    if (term) query = query.ilike(/^\d+$/.test(term) ? "code" : "name", "%" + term + "%");
    const { data, count, error } = await query;
    content = (
      <>
        <form className="mb-4 flex flex-wrap gap-2" action="/products">
          <input type="hidden" name="tab" value="profit" />
          <Input className="min-w-0 flex-1" type="search" name="q" maxLength={100} defaultValue={q} placeholder={t("prod.profitSearch")} aria-label={t("prod.profitSearch")} />
          <button className={buttonVariants()}>{t("common.search")}</button>
        </form>
        <Card className="overflow-hidden">
          {error ? <p role="alert" className="p-4 text-sm text-up">{t("err.internal_error")}</p> : !data?.length ? <EmptyState text={t("common.noData")} /> : (
            <Table>
              <thead><tr><Th>{t("prod.profitCode")}</Th><Th>{t("common.name")}</Th></tr></thead>
              <tbody>
                {data.map((p) => (
                  <Tr key={p.code}>
                    <Td className="break-all font-mono">{p.code}</Td>
                    <Td>{p.name}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
          {!error ? <Pagination base="/products" sp={sp} page={page} total={count ?? 0} pageSize={PAGE} t={t} /> : null}
        </Card>
      </>
    );
  } else if (tab === "merge") {
    const { data: pairs } = await supabase.rpc("product_merge_candidates", { p_min_similarity: 0.4, p_limit: 60 });
    content = (
      <Card>
        <div className="border-b border-line px-5 py-4 text-sm text-muted">{t("prod.mergeHint")}</div>
        {!pairs?.length ? <EmptyState text={t("common.noData")} /> : (
          <ul className="divide-y divide-line">
            {(pairs as { a_id: string; a_name: string; b_id: string; b_name: string; unit: string; similarity: number }[]).map((p) => (
              <li key={`${p.a_id}-${p.b_id}`} className="flex flex-col gap-2 px-5 py-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="text-sm">
                  <Link href={`/products/${p.a_id}`} className="font-medium hover:underline">{p.a_name}</Link>
                  <span className="mx-2 text-muted">↔</span>
                  <Link href={`/products/${p.b_id}`} className="font-medium hover:underline">{p.b_name}</Link>
                  <span className="ml-2 text-xs text-muted">{p.unit} · {t("prod.similarity")} {Math.round(p.similarity * 100)}%</span>
                </div>
                <MergePair a={{ id: p.a_id, name: p.a_name }} b={{ id: p.b_id, name: p.b_name }} aiEnabled={isAiConfigured() && env.aiProvider !== "vercel_gateway"} />
              </li>
            ))}
          </ul>
        )}
      </Card>
    );
  } else {
    content = (
      <Card className="overflow-hidden">
        <div className="flex justify-end p-4"><CategoryCreate /></div>
        <Table>
          <thead><tr><Th>#</Th><Th>{t("common.name")}</Th><Th /></tr></thead>
          <tbody>
            {(cats ?? []).map((c) => (
              <Tr key={c.id} className={c.is_archived ? "opacity-50" : ""}>
                <Td className="text-muted">{c.sort_order}</Td>
                <Td>{categoryName(t, c.code, c.name)} {c.is_archived ? <Badge>{t("common.archived")}</Badge> : null}</Td>
                <Td><CategoryEdit c={c} /></Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      </Card>
    );
  }

  return (
    <div>
      <PageHeader title={t("prod.title")} actions={tab === "profit" ? undefined : <>{can(session.role, "exportData") ? <ExportLink type="products" sp={sp} t={t} /> : null}<ProductCreate cats={activeCats} /></>} />
      <div className="mb-4 flex gap-1 overflow-x-auto">
        {tabs.map((x) => (
          <Link key={x.key} href={withParams("/products", {}, { tab: x.key === "list" ? null : x.key })}
            className={cn("whitespace-nowrap rounded-lg px-3 py-1.5 text-sm", tab === x.key ? "bg-graphite text-white" : "bg-white hover:bg-line")}>{x.label}</Link>
        ))}
      </div>
      {content}
    </div>
  );
}
