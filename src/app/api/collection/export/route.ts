import {getCollectionAccess} from "@/lib/collection-access";
import ExcelJS from "exceljs";
import { apiRoute, ApiError, dbError } from "@/lib/api";
import { validInvoiceExportDay } from "@/lib/invoice-export-date";
import { collectionRowsFor, collectionRowAppliesTo, collectionAmountsWithTotals, type CollectionReport } from "@/lib/cash-collection";
import { createClient } from "@/lib/supabase/server";
export const GET=apiRoute({capability:"exportData"},async(req,{session})=>{
  if(!(await getCollectionAccess()).edit)throw new ApiError(403,"forbidden");
  const search=new URL(req.url).searchParams;
  const day=search.get("day")??"", restaurant=search.get("restaurant");
  if(!validInvoiceExportDay(day)||restaurant&&!/^[0-9a-f-]{36}$/i.test(restaurant))throw new ApiError(422,"validation_error");
  const db=await createClient();
  let q=db.from("restaurants").select("id,name").eq("organization_id",session.organizationId).eq("is_archived",false).order("sort_order").order("name");
  if(restaurant)q=q.eq("id",restaurant);
  const {data:restaurants,error}=await q;if(error)dbError(error);
  if(!restaurants?.length)throw new ApiError(404,"not_found");
  const {data:reports,error:reportError}=await db.from("cash_collection_reports").select("restaurant_id,report_date,amounts,note,banquet_prepayments,version,updated_at").eq("organization_id",session.organizationId).eq("report_date",day).in("restaurant_id",restaurants.map(r=>r.id));
  if(reportError)dbError(reportError);
  const map=new Map((reports as CollectionReport[]??[]).map(r=>[r.restaurant_id,r]));
  const amounts=new Map(restaurants.flatMap(r=>{const report=map.get(r.id);return report?[[r.id,collectionAmountsWithTotals(report.amounts,r.name)] as const]:[];}));
  const wb=new ExcelJS.Workbook(),ws=wb.addWorksheet("Інкасація",{views:[{state:"frozen",xSplit:1,ySplit:2}]});
  ws.addRow([day]);ws.addRow(["",...restaurants.map(r=>r.name)]);
  ws.getColumn(1).width=38;restaurants.forEach((_,i)=>{ws.getColumn(i+2).width=22;ws.getColumn(i+2).numFmt="#,##0.00";});
  const banquetCount=Math.max(1,...restaurants.map(r=>map.get(r.id)?.banquet_prepayments?.length??0));
  for(const row of collectionRowsFor(restaurants.map(r=>r.name))){
    if(row.key==="channel_subtotal"){
      for(let index=0;index<banquetCount;index++){
        ws.addRow(["Передоплата за банкет "+(index+1),...restaurants.map(r=>{const entry=map.get(r.id)?.banquet_prepayments?.[index];return entry?Number(entry.amount):null;})]);
        const notes=ws.addRow(["Дата банкету / Примітка",...restaurants.map(r=>{const entry=map.get(r.id)?.banquet_prepayments?.[index];return entry?[entry.banquetDate,entry.note].filter(Boolean).join("\n"):null;})]);
        notes.alignment={wrapText:true,vertical:"top"};
      }
    }
    const kind="kind" in row?row.kind:null;
    const current=ws.addRow([row.label,...restaurants.map(r=>{const value=collectionRowAppliesTo(row.key,r.name)?amounts.get(r.id)?.[row.key]:undefined;return value===undefined?null:Number(value);})]);
    current.getCell(1).font={bold:true};
    current.eachCell({includeEmpty:true},cell=>{cell.border={top:{style:"thin"},bottom:{style:"thin"},left:{style:"thin"},right:{style:"thin"}};if(kind==="subtotal")cell.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FFE2E8F0"}};});
  }

  const bytes=await wb.xlsx.writeBuffer();
  return new Response(new Uint8Array(bytes),{headers:{"Content-Type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","Content-Disposition":`attachment; filename="collection-${day}.xlsx"`,"Cache-Control":"no-store"}});
});
