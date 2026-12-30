import {getCollectionAccess} from "@/lib/collection-access";
import ExcelJS from "exceljs";
import { apiRoute, ApiError, dbError } from "@/lib/api";
import { validInvoiceExportDay } from "@/lib/invoice-export-date";
import { collectionRowsFor, collectionBlockHeading, isCommentedCollectionRow, banquetReportRows, collectionRowAppliesTo, collectionAmountsForDisplay, collectionReportRestaurants, ACCOUNTING_VENUE, accountingCollectionAccess, asAccountingCollection, type AccountingReport, type CollectionReport } from "@/lib/cash-collection";
import { collectionPdf } from "@/lib/collection-pdf";
import { collectionPeriodWorkbook } from "@/lib/collection-workbook";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
export const GET=apiRoute({capability:"exportCollection"},async(req,{session})=>{
  const access=await getCollectionAccess();
  if(!access.edit)throw new ApiError(403,"forbidden");
  const search=new URL(req.url).searchParams;
  const day=search.get("day")??"", restaurant=search.get("restaurant")||null;
  const rawMode=search.get("mode");
  const format=search.get("format");
  const pdf=format==="pdf"||rawMode==="period-pdf"||rawMode==="all-pdf";
  const mode=rawMode?.replace(/-pdf$/, "")??null;
  if(format!==null&&format!=="pdf"&&format!=="xlsx" || rawMode!==null&&!["period","all","period-pdf","all-pdf"].includes(rawMode))throw new ApiError(422,"validation_error");
  const from=search.get("from")??"", to=search.get("to")??"";
  const period=mode==="period", all=mode==="all";
  const accountingOnly=restaurant===ACCOUNTING_VENUE.id;
  const accountingAccess=accountingCollectionAccess(session.role,access);
  if(accountingOnly&&!accountingAccess.edit)throw new ApiError(403,"forbidden");
  if (restaurant&&!accountingOnly&&!/^[0-9a-f-]{36}$/i.test(restaurant)) throw new ApiError(422,"validation_error");
  if (mode!==null&&!period&&!all || (period||all)&&search.has("day") ||
      period&&(!validInvoiceExportDay(from)||!validInvoiceExportDay(to)||from>to) ||
      mode===null&&(!validInvoiceExportDay(day)||search.has("from")||search.has("to"))) throw new ApiError(422,"validation_error");
  const db=await createClient();
  let q=((session.role==="hr_editor"||session.role==="collection_editor")?createAdminClient():db).from("restaurants").select("id,name").eq("organization_id",session.organizationId).eq("is_archived",false).order("sort_order").order("name");
  if(restaurant&&!accountingOnly)q=q.eq("id",restaurant);
  const {data:directory,error}=accountingOnly?{data:[],error:null}:await q;if(error)dbError(error);
  const actualRestaurants=collectionReportRestaurants(directory??[],Boolean(restaurant));
  const includeAccounting=accountingAccess.edit&&(accountingOnly||!restaurant);
  const restaurants=includeAccounting?[...actualRestaurants,ACCOUNTING_VENUE]:actualRestaurants;
  if(!restaurants?.length)throw new ApiError(404,"not_found");
  if(period||all){
    const reports: CollectionReport[]=[];
    const batch=500;
    if(actualRestaurants.length)for(let offset=0;;offset+=batch){
      let query=db.from("cash_collection_reports").select("restaurant_id,report_date,amounts,note,expense_comments,banquet_prepayments,version,updated_at")
        .eq("organization_id",session.organizationId).in("restaurant_id",actualRestaurants.map(r=>r.id))
        .order("report_date").order("restaurant_id");
      if(period)query=query.gte("report_date",from).lte("report_date",to);
      const {data,error}=await query.range(offset,offset+batch-1);
      if(error)dbError(error);
      reports.push(...(data??[]) as CollectionReport[]);
      if((data??[]).length<batch)break;
    }
    if(includeAccounting)for(let offset=0;;offset+=batch){
      let query=db.from("accounting_collection_reports").select("report_date,amounts,comments,version,updated_at").eq("organization_id",session.organizationId).order("report_date");
      if(period)query=query.gte("report_date",from).lte("report_date",to);
      const {data,error}=await query.range(offset,offset+batch-1);
      if(error)dbError(error);
      reports.push(...((data??[]) as AccountingReport[]).map(asAccountingCollection));
      if((data??[]).length<batch)break;
    }
    if(pdf)return pdfResponse(await collectionPdf(restaurants,reports),period?from+"_"+to:"all-time");
    const wb=collectionPeriodWorkbook(restaurants,reports);
    const bytes=await wb.xlsx.writeBuffer();
    const scope=restaurant?"restaurant-"+restaurant:"all-restaurants";
    const dates=period?from+"_"+to:"all-time";
    const label=(restaurant?restaurants[0].name:"Усі ресторани").replace(/[\\/:?*"<>|]/g," ").trim();
    const friendly=encodeURIComponent(`Інкасація - ${label} - ${period?dates:"весь час"}.xlsx`).replace(/['()*]/g,ch=>"%"+ch.charCodeAt(0).toString(16).toUpperCase());
    return new Response(new Uint8Array(bytes),{headers:{"Content-Type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","Content-Disposition":`attachment; filename="collection-${scope}-${dates}.xlsx"; filename*=UTF-8''${friendly}`,"Cache-Control":"no-store"}});
  }
  const {data:reports,error:reportError}=actualRestaurants.length?await db.from("cash_collection_reports").select("restaurant_id,report_date,amounts,note,expense_comments,banquet_prepayments,version,updated_at").eq("organization_id",session.organizationId).eq("report_date",day).in("restaurant_id",actualRestaurants.map(r=>r.id)):{data:[],error:null};
  if(reportError)dbError(reportError);
  const currentReports=(reports??[]) as CollectionReport[];
  if(includeAccounting){
    const accounting=await db.from("accounting_collection_reports").select("report_date,amounts,comments,version,updated_at").eq("organization_id",session.organizationId).eq("report_date",day).maybeSingle();
    if(accounting.error)dbError(accounting.error);
    if(accounting.data)currentReports.push(asAccountingCollection(accounting.data as AccountingReport));
  }
  if(pdf)return pdfResponse(await collectionPdf(restaurants,currentReports,day),day);
  const map=new Map(currentReports.map(r=>[r.restaurant_id,r]));
  const amounts=new Map(restaurants.flatMap(r=>{const report=map.get(r.id);return report?[[r.id,collectionAmountsForDisplay(report.amounts,r.name,report.banquet_prepayments,report.report_date)] as const]:[];}));
  const wb=new ExcelJS.Workbook(),ws=wb.addWorksheet("Інкасація",{views:[{state:"frozen",xSplit:1,ySplit:2}]});
  ws.addRow([day]);ws.addRow(["",...restaurants.map(r=>r.name)]);
  ws.getColumn(1).width=38;restaurants.forEach((_,i)=>{ws.getColumn(i+2).width=22;ws.getColumn(i+2).numFmt="#,##0.00";});
  const banquetRows=banquetReportRows(restaurants.map(r=>map.get(r.id)?.banquet_prepayments??[]),day);
  const restaurantNames=restaurants.map(r=>r.name);
  for(const row of collectionRowsFor(restaurantNames)){
    const heading=collectionBlockHeading(row.key,restaurantNames);
    if(heading){
      const section=ws.addRow([heading]);ws.mergeCells(section.number,1,section.number,restaurants.length+1);
      section.getCell(1).font={bold:true};section.getCell(1).fill={type:"pattern",pattern:"solid",fgColor:{argb:"FFDCE3EB"}};
    }
    if(row.key==="channel_subtotal"){
      for(const banquet of banquetRows){
        ws.addRow([banquet.label,...banquet.entries.map(entry=>{return entry?Number(entry.amount):null;})]);
        const notes=ws.addRow(["Дата банкету / Примітка",...banquet.entries.map(entry=>{return entry?[entry.banquetDate,entry.note].filter(Boolean).join("\n"):null;})]);
        notes.alignment={wrapText:true,vertical:"top"};
      }
      continue;
    }
    const kind="kind" in row?row.kind:null;
    const current=ws.addRow([row.label,...restaurants.map(r=>{const value=collectionRowAppliesTo(row.key,r.name)?amounts.get(r.id)?.[row.key]:undefined;return value===undefined?null:Number(value);})]);
    current.getCell(1).font={bold:true};
    current.eachCell({includeEmpty:true},cell=>{cell.border={top:{style:"thin"},bottom:{style:"thin"},left:{style:"thin"},right:{style:"thin"}};if(kind==="subtotal")cell.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FFE2E8F0"}};});
    if(isCommentedCollectionRow(row.key)){const notes=ws.addRow([row.label+" · Коментар",...restaurants.map(r=>map.get(r.id)?.expense_comments?.[row.key]||null)]);notes.alignment={wrapText:true,vertical:"top"};}
  }

  const bytes=await wb.xlsx.writeBuffer();
  return new Response(new Uint8Array(bytes),{headers:{"Content-Type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","Content-Disposition":`attachment; filename="collection-${day}.xlsx"`,"Cache-Control":"no-store"}});
});

function pdfResponse(bytes:Buffer, dates:string){
  return new Response(new Uint8Array(bytes),{headers:{"Content-Type":"application/pdf","Content-Disposition":`attachment; filename="collection-${dates}.pdf"`,"Cache-Control":"no-store"}});
}
