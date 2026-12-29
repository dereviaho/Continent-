import "server-only";
import {createAdminClient} from "@/lib/supabase/admin";
import {getProcurementAccess} from "@/lib/procurement-access";
import type {SessionUser} from "@/lib/auth";
import {ApiError,dbError} from "@/lib/api";
import type {RequestLine} from "./procurement-receipts";
import {effectivePurchaseMethod,type ProcurementCatalog,type ProcurementOrder} from "./procurement";
import {marketKey,marketUnit,marketUnits,marketRestaurant,priorMarketPrice,type MarketActual,type MarketRow,type MarketPrevious,type MarketRestaurant} from "./market-procurement";

export async function marketAllowed(session:SessionUser){
 if(session.role==="market_buyer"){
  const {data,error}=await createAdminClient().from("market_buyer_access").select("grantee_id").eq("organization_id",session.organizationId).eq("grantee_id",session.id).eq("enabled",true).maybeSingle();
  return !error&&!!data;
 }
 return (session.role==="owner"||session.role==="accountant")&&await getProcurementAccess();
}
export async function loadMarketRows(session:SessionUser,day:string):Promise<{rows:MarketRow[];restaurants:MarketRestaurant[]}>{
 if(!await marketAllowed(session))throw new ApiError(403,"forbidden");
 const db=createAdminClient(),org=session.organizationId;
 const [rr,rq]=await Promise.all([
  db.from("restaurants").select("id,name").eq("organization_id",org).eq("is_archived",false).order("sort_order"),
  db.from("procurement_requests").select("restaurant_id,order_date,lines").eq("organization_id",org).eq("order_date",day)
 ]);
 for(const q of [rr,rq])if(q.error)dbError(q.error);
 const names=new Map((rr.data??[]).map(x=>[x.id,x.name]));
 const restaurants=(rr.data??[]).map(x=>({...x,...marketRestaurant(x.name)})).sort((a,b)=>a.rank-b.rank||a.name.localeCompare(b.name));
 const actual:MarketActual[]=[];
 for(let offset=0;;offset+=1000){
  const page=await db.from("market_purchase_entries").select("*").eq("organization_id",org).eq("order_date",day).order("restaurant_id").order("catalog_id").order("row_number").range(offset,offset+999);
  if(page.error)dbError(page.error);
  actual.push(...(page.data as MarketActual[]??[]));
  if((page.data?.length??0)<1000)break;
 }
 const records=new Map(actual.map(x=>[marketKey(x.restaurant_id,x.catalog_id,x.row_number),x]));
 const choices=new Map<string,string>();
 for(let offset=0;;offset+=1000){
  const page=await db.from("market_purchase_unit_choices").select("restaurant_id,catalog_id,row_number,unit").eq("organization_id",org).eq("order_date",day).order("restaurant_id").order("catalog_id").order("row_number").range(offset,offset+999);
  if(page.error)dbError(page.error);
  for(const row of page.data??[])choices.set(marketKey(row.restaurant_id,row.catalog_id,row.row_number),row.unit);
  if((page.data?.length??0)<1000)break;
 }
 const history:MarketActual[]=[];
 for(let offset=0;;offset+=1000){
  const page=await db.rpc("market_previous_prices",{p_org:org,p_day:day}).range(offset,offset+999);
  if(page.error)dbError(page.error);
  history.push(...(page.data as MarketActual[]??[]));
  if((page.data?.length??0)<1000)break;
 }
 const rows:MarketRow[]=[];
 const requests=(rq.data??[]).map(r=>({...r,isOrdered:true,lines:r.lines as RequestLine[]}));
 // The supervisor can see the actual draft shopping list before marking it ordered.
 // Buyers see only immutable ordered requests and cannot save against a draft.
 if(session.role!=="market_buyer"){
  const existing=new Set(requests.map(r=>r.restaurant_id));
  const [cats,orders]=await Promise.all([db.from("procurement_catalogs").select("id,position,title,rows,restaurant_id").eq("organization_id",org),db.from("procurement_orders").select("catalog_id,entries,version,restaurant_id").eq("organization_id",org).eq("order_date",day)]);
  for(const q of [cats,orders])if(q.error)dbError(q.error);
  const catalogs=new Map((cats.data as (ProcurementCatalog&{restaurant_id:string})[]??[]).map(c=>[c.id,c]));
  const byRestaurant=new Map<string,RequestLine[]>();
  for(const order of orders.data as (ProcurementOrder&{restaurant_id:string})[]??[]){
   if(existing.has(order.restaurant_id))continue;
   const catalog=catalogs.get(order.catalog_id);if(!catalog||catalog.restaurant_id!==order.restaurant_id)continue;
   for(const r of catalog.rows){
    const e=order.entries[String(r.row)];
    if(!e?.quantity||Number(e.quantity)<=0||effectivePurchaseMethod(r.kg,e.purchaseMethod)!=="cash")continue;
    const list=byRestaurant.get(order.restaurant_id)??[];
    list.push({catalogId:catalog.id,row:r.row,category:catalog.title,supplierId:e.supplierId??null,supplierName:r.supplier,profitCode:r.profitCode,name:r.name.trim()||e.customName||"—",unit:r.unit,quantity:e.quantity,purchaseMethod:"cash"});
    byRestaurant.set(order.restaurant_id,list);
   }
  }
  for(const [restaurant_id,lines] of byRestaurant)requests.push({restaurant_id,order_date:day,lines,isOrdered:false});
 }
 for(const request of requests){
  const restaurant=names.get(request.restaurant_id);
  if(!restaurant)continue;
  for(const line of request.lines as RequestLine[]){
   if(line.purchaseMethod!=="cash")continue;
   const item=records.get(marketKey(request.restaurant_id,line.catalogId,line.row))??null;
   const previousByUnit:Record<string,MarketPrevious>={};
   for(const unit of marketUnits(line.unit)){
    const previous=priorMarketPrice({...line,unit},history,day);
    if(previous)previousByUnit[unit]={date:previous.purchased_at,price:String(previous.unit_price),restaurant:names.get(previous.restaurant_id)??"—",unit};
   }
   const previous=previousByUnit[marketUnit(line.unit)]??null;
   const signed=item?.photo_path?await db.storage.from("market-purchase-photos").createSignedUrl(item.photo_path,600):null;
   rows.push({restaurantId:request.restaurant_id,restaurant,orderDate:day,line,actual:item,photoUrl:signed?.data?.signedUrl??null,previous,previousByUnit,isOrdered:request.isOrdered,selectedUnit:choices.get(marketKey(request.restaurant_id,line.catalogId,line.row))});
  }
 }
 return {restaurants,rows:rows.sort((a,b)=>a.restaurant.localeCompare(b.restaurant,"uk")||a.line.name.localeCompare(b.line.name,"uk"))};
}
