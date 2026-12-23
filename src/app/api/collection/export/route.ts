import ExcelJS from "exceljs";
import { apiRoute, ApiError, dbError } from "@/lib/api";
import { validInvoiceExportDay } from "@/lib/invoice-export-date";
import { COLLECTION_ROWS, type CollectionReport } from "@/lib/cash-collection";
import { createClient } from "@/lib/supabase/server";
export const GET=apiRoute({capability:"exportData"},async(req,{session})=>{
  const search=new URL(req.url).searchParams;
  const day=search.get("day")??"", restaurant=search.get("restaurant");
  if(!validInvoiceExportDay(day)||restaurant&&!/^[0-9a-f-]{36}$/i.test(restaurant))throw new ApiError(422,"validation_error");
  const db=await createClient();
  let q=db.from("restaurants").select("id,name").eq("organization_id",session.organizationId).eq("is_archived",false).order("sort_order").order("name");
  if(restaurant)q=q.eq("id",restaurant);
  const {data:restaurants,error}=await q;if(error)dbError(error);
  if(!restaurants?.length)throw new ApiError(404,"not_found");
  const {data:reports,error:reportError}=await db.from("cash_collection_reports").select("restaurant_id,report_date,amounts,note,version,updated_at").eq("organization_id",session.organizationId).eq("report_date",day).in("restaurant_id",restaurants.map(r=>r.id));
  if(reportError)dbError(reportError);
  const map=new Map((reports as CollectionReport[]??[]).map(r=>[r.restaurant_id,r]));
  const wb=new ExcelJS.Workbook(),ws=wb.addWorksheet("Інкасація",{views:[{state:"frozen",xSplit:1,ySplit:2}]});
  ws.addRow([day]);ws.addRow(["",...restaurants.map(r=>r.name)]);
  ws.getColumn(1).width=38;restaurants.forEach((_,i)=>{ws.getColumn(i+2).width=22;ws.getColumn(i+2).numFmt="#,##0.00";});
  for(const row of COLLECTION_ROWS){
    const kind="kind" in row?row.kind:null;
    const current=ws.addRow([row.label,...restaurants.map(r=>{const value=map.get(r.id)?.amounts[row.key];return value===undefined?null:Number(value);})]);
    current.getCell(1).font={bold:true};
    current.eachCell({includeEmpty:true},cell=>{cell.border={top:{style:"thin"},bottom:{style:"thin"},left:{style:"thin"},right:{style:"thin"}};if(kind==="heading"||kind==="subtotal")cell.fill={type:"pattern",pattern:"solid",fgColor:{argb:kind==="heading"?"FFFFFF00":"FFE2E8F0"}};});
  }
  ws.addRow(["Примітка",...restaurants.map(r=>map.get(r.id)?.note??"")]);
  const bytes=await wb.xlsx.writeBuffer();
  return new Response(new Uint8Array(bytes),{headers:{"Content-Type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","Content-Disposition":`attachment; filename="collection-${day}.xlsx"`,"Cache-Control":"no-store"}});
});
