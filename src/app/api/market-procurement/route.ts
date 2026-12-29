import {randomUUID} from "node:crypto";
import {fileTypeFromBuffer} from "file-type";
import {z} from "zod";
import {apiRoute,ApiError,dbError,parseJson} from "@/lib/api";
import {createAdminClient} from "@/lib/supabase/admin";
import {marketInput,marketUnit,marketUnits,groupMarketRows} from "@/lib/market-procurement";
import {marketProcurementPdf} from "@/lib/market-procurement-pdf";
import {validInvoiceExportDay} from "@/lib/invoice-export-date";
import {marketAllowed,loadMarketRows} from "@/lib/market-procurement.server";
import type {RequestLine} from "@/lib/procurement-receipts";

export const runtime="nodejs";
export const POST=apiRoute({capability:"manageMarketPurchases",rateLimit:{key:"market-purchase",limit:100,windowSec:300}},async(req,{session})=>{
 if(!await marketAllowed(session))throw new ApiError(403,"forbidden");
 const form=await req.formData();
 const input=marketInput.parse({...Object.fromEntries(["restaurantId","orderDate","catalogId","row","quantity","price","version"].map(k=>[k,form.get(k)])),...(form.has("actualUnit")?{actualUnit:form.get("actualUnit")}:{})});
 const db=createAdminClient(),org=session.organizationId;
 const keys={organization_id:org,restaurant_id:input.restaurantId,order_date:input.orderDate,catalog_id:input.catalogId,row_number:input.row};
 const restaurant=await db.from("restaurants").select("id").eq("organization_id",org).eq("id",input.restaurantId).eq("is_archived",false).maybeSingle();
 if(restaurant.error)dbError(restaurant.error);if(!restaurant.data)throw new ApiError(404,"not_found");
 const request=await db.from("procurement_requests").select("lines").eq("organization_id",org).eq("restaurant_id",input.restaurantId).eq("order_date",input.orderDate).maybeSingle();
 if(request.error)dbError(request.error);
 const line=(request.data?.lines as RequestLine[]|undefined)?.find(x=>x.catalogId===input.catalogId&&x.row===input.row&&x.purchaseMethod==="cash");
 if(!line)throw new ApiError(403,"forbidden");
 const actualUnit=input.actualUnit?marketUnit(input.actualUnit):marketUnit(line.unit);
 if(!marketUnits(line.unit).includes(actualUnit))throw new ApiError(422,"validation_error");
 const existing=await db.from("market_purchase_entries").select("version,photo_path").match(keys).maybeSingle();
 if(existing.error)dbError(existing.error);
 if((existing.data?.version??0)!==input.version)throw new ApiError(409,"version_conflict");
 let path=existing.data?.photo_path??null,newPath:string|null=null;
 const file=form.get("photo");
 if(file instanceof File&&file.size){
  if(file.size>3145728)throw new ApiError(413,"payload_too_large");
  const bytes=Buffer.from(await file.arrayBuffer());
  const type=await fileTypeFromBuffer(bytes);
  if(!type||!["image/jpeg","image/png","image/webp","image/heic","image/heif"].includes(type.mime))throw new ApiError(422,"validation_error");
  newPath=org+"/"+input.restaurantId+"/"+input.orderDate+"/"+randomUUID()+"."+type.ext;
  const upload=await db.storage.from("market-purchase-photos").upload(newPath,bytes,{contentType:type.mime,upsert:false});
  if(upload.error)throw new ApiError(503,"internal_error");
  path=newPath;
 }
 const values={product_name:line.name,profit_code:line.profitCode,unit:actualUnit,quantity:input.quantity,unit_price:input.price,photo_path:path,updated_by:session.id,updated_at:new Date().toISOString(),version:input.version+1};
 const result=input.version===0?await db.from("market_purchase_entries").insert({...keys,...values}).select("*").single():await db.from("market_purchase_entries").update(values).match({...keys,version:input.version}).select("*").maybeSingle();
 if(result.error||!result.data){if(newPath)await db.storage.from("market-purchase-photos").remove([newPath]);if(result.error?.code==="23505"||!result.error)throw new ApiError(409,"version_conflict");dbError(result.error);}
 const signed=path?await db.storage.from("market-purchase-photos").createSignedUrl(path,600):null;
 return {actual:result.data,photoUrl:signed?.data?.signedUrl??null};
});

export const GET=apiRoute({capability:"manageMarketPurchases"},async(req,{session})=>{
 if(!await marketAllowed(session))throw new ApiError(403,"forbidden");
 const day=new URL(req.url).searchParams.get("day")??"";
 if(!validInvoiceExportDay(day))throw new ApiError(422,"validation_error");
 const {rows,restaurants}=await loadMarketRows(session,day);
 if(!rows.length)throw new ApiError(422,"procurement_empty");
 const pdf=await marketProcurementPdf(day,rows,restaurants);
 return new Response(new Uint8Array(pdf),{headers:{"Content-Type":"application/pdf","Content-Disposition":'attachment; filename="market-'+day+'.pdf"',"Cache-Control":"private, no-store"}});
});


const unitChoice=z.object({day:z.string().refine(validInvoiceExportDay),key:z.string().max(1500),unit:z.string().trim().min(1).max(40)}).strict();
export const PATCH=apiRoute({capability:"manageMarketPurchases",rateLimit:{key:"market-unit",limit:100,windowSec:300}},async(req,{session})=>{
 if(!await marketAllowed(session))throw new ApiError(403,"forbidden");
 const input=await parseJson(req,unitChoice);
 const {rows}=await loadMarketRows(session,input.day);
 const group=groupMarketRows(rows).find(g=>g.key===input.key);
 const unit=marketUnit(input.unit);
 if(!group||!marketUnits(group.unit).includes(unit))throw new ApiError(422,"validation_error");
 const result=await createAdminClient().from("market_purchase_unit_choices").upsert(group.rows.map(r=>({organization_id:session.organizationId,restaurant_id:r.restaurantId,order_date:input.day,catalog_id:r.line.catalogId,row_number:r.line.row,unit,updated_by:session.id,updated_at:new Date().toISOString()})),{onConflict:"organization_id,restaurant_id,order_date,catalog_id,row_number"});
 if(result.error)dbError(result.error);
 return {unit};
});
