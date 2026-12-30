import { Fragment } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { getCollectionAccess } from "@/lib/collection-access";
import { can } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getT } from "@/lib/i18n/server";
import { kyivDay, validInvoiceExportDay } from "@/lib/invoice-export-date";
import { collectionRowsFor, collectionBlockHeading, isCommentedCollectionRow, banquetReportRows, collectionRowAppliesTo, collectionCell, collectionAmountsForDisplay, isCanteenCollection, collectionReportRestaurants, ACCOUNTING_VENUE, accountingCollectionAccess, asAccountingCollection, type AccountingReport, type CollectionReport } from "@/lib/cash-collection";
import { formatNumber } from "@/lib/money";
import { PageHeader } from "@/components/common";
import {BanquetReminders,type BanquetReminder} from "@/components/collection/banquet-reminders";
import { AccountingCollectionForm } from "@/components/collection/accounting-collection-form";
import { CollectionForm } from "@/components/collection/collection-form";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export default async function CollectionPage({searchParams}:{searchParams:Promise<{day?:string;restaurant?:string}>}){
  const session=await requireSession();
  const access=await getCollectionAccess();
  if(!access.view)redirect(session.role==="hr_editor"?"/documentation":"/?denied=1");
  const [params,{t,locale},db]=await Promise.all([searchParams,getT(),createClient()]);
  const day=params.day&&validInvoiceExportDay(params.day)?params.day:kyivDay();
  const directory=await ((session.role==="hr_editor"||session.role==="collection_editor")?createAdminClient():db).from("restaurants").select("id,name").eq("organization_id",session.organizationId).eq("is_archived",false).order("sort_order").order("name");
  if(directory.error)return <p role="alert">{t("collection.loadError")}</p>;
  const restaurants=(directory.data??[]).filter(r=>session.role!=="restaurant_admin"||session.restaurantIds.includes(r.id));
  const accountingAccess=accountingCollectionAccess(session.role,access);
  const reportVenues=accountingAccess.view?[...restaurants,ACCOUNTING_VENUE]:restaurants;
  const networkRestaurants=collectionReportRestaurants(reportVenues,false);
  const standaloneRestaurants=restaurants.filter(r=>isCanteenCollection(r.name));
  const reminders=session.role==="hr_editor"?await db.from("collection_banquet_reminders").select("id,restaurant_id,report_date,banquet_date,amount,note").eq("organization_id",session.organizationId).eq("recipient_id",session.id).is("cancelled_at",null).is("read_at",null).order("banquet_date",{ascending:false}).limit(100):{data:[]};
  const chosen=params.restaurant?reportVenues.find(r=>r.id===params.restaurant):reportVenues.length===1?reportVenues[0]:undefined;
  if(params.restaurant&&!chosen)notFound();
  const reports=restaurants.length&&chosen?.id!==ACCOUNTING_VENUE.id?await db.from("cash_collection_reports").select("restaurant_id,report_date,amounts,note,expense_comments,banquet_prepayments,version,updated_at").eq("organization_id",session.organizationId).eq("report_date",day).in("restaurant_id",chosen?[chosen.id]:restaurants.map(r=>r.id)):{data:[],error:null};
  if(reports.error)return <p role="alert">{t("collection.loadError")}</p>;
  const byRestaurant=new Map((reports.data as CollectionReport[]??[]).map(r=>[r.restaurant_id,r]));
  const accounting=accountingAccess.view&&(!chosen||chosen.id===ACCOUNTING_VENUE.id)?await db.from("accounting_collection_reports").select("report_date,amounts,comments,version,updated_at").eq("organization_id",session.organizationId).eq("report_date",day).maybeSingle():{data:null,error:null};
  if(accounting.error)return <p role="alert">{t("collection.loadError")}</p>;
  const accountingReport=(accounting.data??null) as AccountingReport|null;
  if(accountingReport)byRestaurant.set(ACCOUNTING_VENUE.id,asAccountingCollection(accountingReport));
  const amounts=new Map(reportVenues.flatMap(r=>{const report=byRestaurant.get(r.id);return report?[[r.id,collectionAmountsForDisplay(report.amounts,r.name,report.banquet_prepayments,report.report_date)] as const]:[];}));
  const banquetRows=banquetReportRows(networkRestaurants.map(r=>byRestaurant.get(r.id)?.banquet_prepayments??[]),day);
  const href=(restaurant?:string)=>"/collection?"+new URLSearchParams({day,...(restaurant?{restaurant}:{})});
  const canExport=access.edit&&can(session.role,"exportCollection");
  const exportHref=(format:"pdf"|"xlsx",restaurant?:string)=>"/api/collection/export?"+new URLSearchParams({day,format,...(restaurant?{restaurant}:{})});
  const reportDownload=(restaurant?:string,all=false)=><a href={exportHref("pdf",restaurant)} download className={buttonVariants({variant:"default"})}>{t(all?"collection.downloadAllReports":"collection.downloadReport")} · PDF</a>;
  return <div className="space-y-4">
    <PageHeader title={t("nav.collection")} />
    <BanquetReminders reminders={(reminders.data??[]) as BanquetReminder[]} names={Object.fromEntries(restaurants.map(r=>[r.id,r.name]))} today={kyivDay()}/>
    <form className="flex flex-wrap items-end gap-2" action="/collection" method="get">
      <label className="block text-xs text-muted">{t("common.date")}<input type="date" name="day" defaultValue={day} required className="mt-1 block h-10 rounded-xl border border-line bg-white px-3 text-sm" /></label>
      {chosen&&<input type="hidden" name="restaurant" value={chosen.id} />}
      <button className={buttonVariants({variant:"outline"})}>{t("collection.openDay")}</button>
      {chosen&&reportVenues.length>1&&<Link className={buttonVariants({variant:"outline"})} href={href()}>{t("collection.all")}</Link>}
      {access.edit&&can(session.role,"exportCollection")&&(chosen||networkRestaurants.length>0)?<a className={buttonVariants({variant:"outline"})} href={exportHref("xlsx",chosen?.id)} download>{t("collection.exportDay")}</a>:null}
      {access.edit&&can(session.role,"exportCollection")&&(chosen||networkRestaurants.length>0)?<a className={buttonVariants({variant:"outline"})} href={exportHref("pdf",chosen?.id)} download>{t("collection.exportDayPdf")}</a>:null}
    </form>
    {access.edit&&can(session.role,"exportCollection")&&restaurants.length>0&&
      <form action="/api/collection/export" method="get" className="rounded-xl border border-line bg-white p-3 space-y-3">
        <h2 className="font-semibold">{t("collection.exportReports")}</h2>
        <div className="flex flex-wrap items-end gap-2">
          <label className="block text-xs text-muted">{t("nav.restaurants")}
            <select name="restaurant" defaultValue={chosen?.id??""} className="mt-1 block h-10 max-w-full rounded-xl border border-line bg-white px-3 text-sm">
              {networkRestaurants.length>0&&reportVenues.length>1&&<option value="">Континент · {t("collection.all")}</option>}
              {networkRestaurants.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}
              {standaloneRestaurants.map(r=><option key={r.id} value={r.id}>{r.name} · окремий звіт</option>)}
            </select>
          </label>
          <label className="block text-xs text-muted">{t("common.from")}<input type="date" name="from" defaultValue={day.slice(0,7)+"-01"} required className="mt-1 block h-10 rounded-xl border border-line bg-white px-3 text-sm" /></label>
          <label className="block text-xs text-muted">{t("common.to")}<input type="date" name="to" defaultValue={day} required className="mt-1 block h-10 rounded-xl border border-line bg-white px-3 text-sm" /></label>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="submit" name="mode" value="period" className={buttonVariants({variant:"outline"})}>{t("collection.exportPeriod")}</button>
          <button type="submit" name="mode" value="all" formNoValidate className={buttonVariants({variant:"outline"})}>{t("collection.exportAllTime")}</button>
          <button type="submit" name="mode" value="period-pdf" className={buttonVariants({variant:"outline"})}>{t("collection.exportPeriodPdf")}</button>
          <button type="submit" name="mode" value="all-pdf" formNoValidate className={buttonVariants({variant:"outline"})}>{t("collection.exportAllTimePdf")}</button>
        </div>
      </form>}
    {chosen?.id===ACCOUNTING_VENUE.id?<p className="text-sm text-muted">Самостійний звіт бухгалтерії; суми ресторанів не змінюються.</p>:!chosen||!isCanteenCollection(chosen.name)?<p className="text-sm text-muted">{t("collection.manualNote")}</p>:<p className="text-sm text-muted">Всього = виторг − К/К касса 1 − К/К касса 2 − Влад офіс − Глово Б/н − Болт Б/н.</p>}
    {reportVenues.length===0?<p>{t("common.noData")}</p>:chosen?
      <>
        {chosen.id===ACCOUNTING_VENUE.id?<AccountingCollectionForm key={day} report={accountingReport} reportDate={day} canEdit={accountingAccess.edit}/>:<CollectionForm key={chosen.id+day} canEdit={access.edit} organizationId={session.organizationId} restaurantId={chosen.id} restaurantName={chosen.name} reportDate={day} report={byRestaurant.get(chosen.id)??null}/>}
        {canExport&&<div className="rounded-xl border border-line bg-white p-3 flex flex-wrap gap-2">{reportDownload(chosen.id)}</div>}
      </>:
      <>
        {standaloneRestaurants.length>0&&<section className="space-y-2">
          <h2 className="font-semibold">Окремий звіт · Їдальня №1</h2>
          {standaloneRestaurants.map(r=><div key={r.id} className="rounded-xl border border-line bg-white p-4">
            <Link href={href(r.id)} className="block hover:underline"><div className="font-semibold">{r.name}</div><p className={cn("mt-1 text-xs",byRestaurant.has(r.id)?"text-down":"text-muted")}>{t(byRestaurant.has(r.id)?"collection.entered":"collection.notEntered")}</p></Link>
            {canExport&&<div className="mt-3 flex flex-wrap gap-2">{reportDownload(r.id)}<a href={exportHref("xlsx",r.id)} download className={buttonVariants({variant:"outline"})}>Excel</a></div>}
          </div>)}
        </section>}
        {networkRestaurants.length>0&&<>
        <h2 className="font-semibold">Континент · {t("collection.all")}</h2>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {networkRestaurants.map(r=><div key={r.id} className="rounded-xl border border-line bg-white p-4">
            <Link href={href(r.id)} className="block hover:underline"><div className="font-semibold">{r.name}</div><p className={cn("mt-1 text-xs",byRestaurant.has(r.id)?"text-down":"text-muted")}>{t(byRestaurant.has(r.id)?"collection.entered":"collection.notEntered")}</p></Link>
            {canExport&&<div className="mt-3">{reportDownload(r.id)}</div>}
          </div>)}
        </div>
        {canExport&&<div className="flex justify-end">{reportDownload(undefined,true)}</div>}
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full min-w-[650px] border-collapse text-sm"><thead><tr className="bg-canvas"><th className="sticky left-0 min-w-44 border-b border-r border-line bg-canvas p-3 text-left">{t("collection.row")}</th>{networkRestaurants.map(r=><th key={r.id} className="min-w-32 border-b border-r border-line p-3 text-right"><Link href={href(r.id)}>{r.name}</Link></th>)}</tr></thead>
          <tbody>{collectionRowsFor(networkRestaurants.map(r=>r.name)).map(row=>{
            const kind="kind" in row?row.kind:null;

            const bg=kind==="subtotal"?"bg-slate-100":"bg-white";
            const heading=collectionBlockHeading(row.key,networkRestaurants.map(r=>r.name));
            return <Fragment key={row.key}>{heading&&<tr className="bg-slate-200"><th colSpan={networkRestaurants.length+1} className="p-2 text-left font-semibold">{heading}</th></tr>}{row.key==="channel_subtotal"&&banquetRows.map((banquet,index)=><Fragment key={index}>
              <tr><th className="sticky left-0 bg-white border-b border-r border-line p-2 text-left">{banquet.label}</th>{networkRestaurants.map((r,i)=>{const entry=banquet.entries[i];return <td key={r.id} className="border-b border-r border-line p-2 text-right">{entry?formatNumber(entry.amount,locale,2):"—"}</td>})}</tr>
              <tr><th className="sticky left-0 bg-white border-b border-r border-line p-2 text-left">{t("collection.banquetDate")} / {t("collection.banquetNote")}</th>{networkRestaurants.map((r,i)=>{const entry=banquet.entries[i];return <td key={r.id} className="whitespace-pre-wrap break-words border-b border-r border-line p-2">{entry?[entry.banquetDate,entry.note].filter(Boolean).join("\n"):"—"}</td>})}</tr>
            </Fragment>)}{row.key!=="channel_subtotal"&&<tr className={cn(bg,kind==="total"&&"font-semibold border-t-2")}>
              <th scope="row" aria-label={collectionCell(row)} className={cn("sticky left-0 border-b border-r border-line p-2 text-left",bg)}>{row.label}</th>
              {networkRestaurants.map(r=>{const value=collectionRowAppliesTo(row.key,r.name)?amounts.get(r.id)?.[row.key]:undefined;return <td key={r.id} className="border-b border-r border-line p-2 text-right tabular">{value===undefined?"—":formatNumber(value,locale,2)}{isCommentedCollectionRow(row.key)&&byRestaurant.get(r.id)?.expense_comments?.[row.key]&&<div className="whitespace-pre-wrap break-words text-left text-xs text-muted">{byRestaurant.get(r.id)?.expense_comments?.[row.key]}</div>}</td>})}
            </tr>}</Fragment>;
          })}</tbody></table>
        </div>
        {canExport&&<div className="flex justify-end">{reportDownload(undefined,true)}</div>}
        </>}
      </>}
  </div>;
}
