import { getProcurementAccess } from "@/lib/procurement-access";
import { apiRoute, ApiError, dbError } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { validInvoiceExportDay } from "@/lib/invoice-export-date";
import { groupProcurement,procurementAdminExportRows, type ProcurementCatalog,type ProcurementOrder,type ProcurementGroup } from "@/lib/procurement";
import { loadProcurementSuppliers,loadProcurementObservations } from "@/lib/procurement-supplier-data";
import {procurementNetworkPdf,applyMarketEstimate} from "@/lib/procurement-network-pdf";
import {loadMarketRows} from "@/lib/market-procurement.server";
import { procurementAdminPdf } from "@/lib/procurement-admin-pdf";
import { procurementPdf } from "@/lib/procurement-pdf";
import { consolidateProcurement,priceProcurement } from "@/lib/procurement-prices";
import { z } from "zod";

export const runtime="nodejs";
export const GET=apiRoute({capability:"manageProcurement"},async(req,{session})=>{
 if(!(await getProcurementAccess()))throw new ApiError(403,"forbidden");
 const params=new URL(req.url).searchParams;
 const restaurantId=params.get("restaurant")??"",day=params.get("day")??"";
 const all=restaurantId==="all";
 if((!all&&!z.string().uuid().safeParse(restaurantId).success)||!validInvoiceExportDay(day))throw new ApiError(422,"validation_error");
 if(session.role==="restaurant_admin"&&(all||!session.restaurantIds.includes(restaurantId)))throw new ApiError(403,"forbidden");
 const db=await createClient();
 let restaurantQuery=db.from("restaurants").select("id,name").eq("organization_id",session.organizationId).eq("is_archived",false).order("sort_order").order("name");
 if(!all)restaurantQuery=restaurantQuery.eq("id",restaurantId);
 const restaurants=await restaurantQuery;
 if(restaurants.error)dbError(restaurants.error);
 if(!restaurants.data?.length)throw new ApiError(404,"not_found");
 if(session.role==="restaurant_admin"){
  const restaurant=restaurants.data[0];
  const readDb=createAdminClient();
  const [catalogs,orders]=await Promise.all([
   readDb.from("procurement_catalogs").select("id,position,title,rows").eq("organization_id",session.organizationId).eq("restaurant_id",restaurant.id).order("position"),
   readDb.from("procurement_orders").select("catalog_id,entries,version").eq("organization_id",session.organizationId).eq("restaurant_id",restaurant.id).eq("order_date",day)
  ]);
  if(catalogs.error)dbError(catalogs.error);
  if(orders.error)dbError(orders.error);
  const rows=procurementAdminExportRows(catalogs.data as ProcurementCatalog[],orders.data as ProcurementOrder[]);
  if(!rows.length)throw new ApiError(422,"procurement_empty");
  const pdf=await procurementAdminPdf(restaurant.name,day,rows);
  return new Response(new Uint8Array(pdf),{headers:{"Content-Type":"application/pdf","Content-Disposition":'attachment; filename="procurement-'+day+'.pdf"',"Cache-Control":"private, no-store"}});
 }
 const lists:ProcurementGroup[][]=[];
 for(const restaurant of restaurants.data){
  const [catalogs,orders]=await Promise.all([
   db.from("procurement_catalogs").select("id,position,title,rows").eq("organization_id",session.organizationId).eq("restaurant_id",restaurant.id).order("position"),
   db.from("procurement_orders").select("catalog_id,entries,version").eq("organization_id",session.organizationId).eq("restaurant_id",restaurant.id).eq("order_date",day)
  ]);
  if(catalogs.error)dbError(catalogs.error);
  if(orders.error)dbError(orders.error);
  const suppliers=await loadProcurementSuppliers(db,session.organizationId,restaurant.id,day);
  let groups:ProcurementGroup[];
  try{groups=groupProcurement(catalogs.data as ProcurementCatalog[],orders.data as ProcurementOrder[],suppliers);}
  catch{throw new ApiError(422,"procurement_supplier_unavailable");}
  if(groups.length)lists.push(priceProcurement(groups,await loadProcurementObservations(db,session.organizationId,restaurant.id,day,true),restaurant.name));
 }
 let groups=consolidateProcurement(lists);
 if(!groups.length)throw new ApiError(422,"procurement_empty");
 if(all&&groups.some(g=>g.items.some(x=>x.purchaseMethod==="cash"))){
  const {rows}=await loadMarketRows(session,day);
  groups=applyMarketEstimate(groups,rows);
 }
 const pdf=all?await procurementNetworkPdf(day,groups,restaurants.data):await procurementPdf(restaurants.data[0].name,day,groups,false);
 return new Response(new Uint8Array(pdf),{headers:{"Content-Type":"application/pdf","Content-Disposition":'attachment; filename="procurement-'+(all?"all-":"")+day+'.pdf"',"Cache-Control":"private, no-store"}});
});
