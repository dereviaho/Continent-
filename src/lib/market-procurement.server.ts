import "server-only";
import {createAdminClient} from "@/lib/supabase/admin";
import {getProcurementAccess} from "@/lib/procurement-access";
import type {SessionUser} from "@/lib/auth";
import {ApiError,dbError} from "@/lib/api";
import type {RequestLine} from "./procurement-receipts";
import {marketKey,priorMarketPrice,type MarketActual,type MarketRow} from "./market-procurement";

export async function marketAllowed(session:SessionUser){
 if(session.role==="market_buyer"){
  const {data,error}=await createAdminClient().from("market_buyer_access").select("grantee_id").eq("organization_id",session.organizationId).eq("grantee_id",session.id).eq("enabled",true).maybeSingle();
  return !error&&!!data;
 }
 return (session.role==="owner"||session.role==="accountant")&&await getProcurementAccess();
}
export async function loadMarketRows(session:SessionUser,day:string):Promise<MarketRow[]>{
 if(!await marketAllowed(session))throw new ApiError(403,"forbidden");
 const db=createAdminClient(),org=session.organizationId;
 const [rr,rq]=await Promise.all([
  db.from("restaurants").select("id,name").eq("organization_id",org).eq("is_archived",false).order("sort_order"),
  db.from("procurement_requests").select("restaurant_id,order_date,lines").eq("organization_id",org).eq("order_date",day)
 ]);
 for(const q of [rr,rq])if(q.error)dbError(q.error);
 const names=new Map((rr.data??[]).map(x=>[x.id,x.name]));
 const actual:MarketActual[]=[];
 for(let offset=0;;offset+=1000){
  const page=await db.from("market_purchase_entries").select("*").eq("organization_id",org).eq("order_date",day).order("restaurant_id").order("catalog_id").order("row_number").range(offset,offset+999);
  if(page.error)dbError(page.error);
  actual.push(...(page.data as MarketActual[]??[]));
  if((page.data?.length??0)<1000)break;
 }
 const records=new Map(actual.map(x=>[marketKey(x.restaurant_id,x.catalog_id,x.row_number),x]));
 const history:MarketActual[]=[];
 for(let offset=0;;offset+=1000){
  const page=await db.rpc("market_previous_prices",{p_org:org,p_day:day}).range(offset,offset+999);
  if(page.error)dbError(page.error);
  history.push(...(page.data as MarketActual[]??[]));
  if((page.data?.length??0)<1000)break;
 }
 const rows:MarketRow[]=[];
 for(const request of rq.data??[]){
  const restaurant=names.get(request.restaurant_id);
  if(!restaurant)continue;
  for(const line of request.lines as RequestLine[]){
   if(line.purchaseMethod!=="cash")continue;
   const item=records.get(marketKey(request.restaurant_id,line.catalogId,line.row))??null;
   const previous=priorMarketPrice(line,history,day);
   const signed=item?.photo_path?await db.storage.from("market-purchase-photos").createSignedUrl(item.photo_path,600):null;
   rows.push({restaurantId:request.restaurant_id,restaurant,orderDate:day,line,actual:item,photoUrl:signed?.data?.signedUrl??null,previous:previous?{date:previous.purchased_at,price:String(previous.unit_price),restaurant:names.get(previous.restaurant_id)??"—"}:null});
  }
 }
 return rows.sort((a,b)=>a.restaurant.localeCompare(b.restaurant,"uk")||a.line.name.localeCompare(b.line.name,"uk"));
}
