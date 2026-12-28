import "server-only";
import { Pool, type PoolClient } from "pg";
import { checkServerIdentity } from "node:tls";
import Decimal from "decimal.js";
import { createAdminClient } from "@/lib/supabase/admin";
import { canonicalUnit, normalizeNumber, normalizeReceiptNumber, samePartyName, validateNoVat, normalizeNoVat, splitHouseholdInvoice, ProfitReview, type SyncSourceLine, type SyncSourceInvoice, type LocalProduct, type PreparedLine } from "@/lib/profit-sync-validation";

type Config = {host:string;port:number;user:string;password:string;ca:string;restaurants:Record<string,{database:string;store:number}>};
type Job = {invoice_id:string;organization_id:string;restaurant_id:string;source_version:number;approved_by:string;status:string;attempts:number;destination_voucher_id:string|null;reason:string|null};
type Source = SyncSourceInvoice & {id:string;organization_id:string;restaurant_id:string;version:number;status:string;supplier_id:string|null;math_issues:unknown;cash_purchase:boolean;recognition:{manual?:boolean}|null};
type Party={id:number;name:string;tax:Record<string,string|null>|null};
type Route={vendorwh:number;recipientwh:number;voucherptype:number};
type Header={voucherid:string;date:string;vouchernumber:string|null;deliverynumber:string|null;vendor:number;recipient:number;vendorwh:number;recipientwh:number;voucherptype:number;deliveryamount:string;deliveryamountn:string;processed:boolean;checked:boolean};
type ReceiptLine={code:string;name:string|null;unit:string;qty:string;subunitq:string;price:string;total:string;netprice:string;nettotal:string;tax:number};
type Result={status:"sent"|"existing"|"review"|"queued"|"excluded";message:string|null;id?:string;store?:number};
const review=(message:string):never=>{throw new ProfitReview(message)};
const eq=(a:string|number,b:string|number)=>new Decimal(a).eq(b);
const config=():Config|null=>{
  try {const c=JSON.parse(process.env.PROFIT_DATABASE_CONFIG??"null") as Config|null;return c?.host&&c?.port&&c?.user&&c?.password&&c?.ca&&c?.restaurants?c:null;}catch{return null}
};
function party(name:string|null,tax:string|null,list:Party[],label:string) {
  if (!name) return review(label+": відсутня назва.");
  const normalizedTax=(tax??"").replace(/\D/g,"");
  const matches=list.filter(x=>samePartyName(name,x.name));
  if(normalizedTax.length>=8) {
    const taxMatches=list.filter(p=>Object.values(p.tax??{}).some(v=>(v??"").replace(/\D/g,"")===normalizedTax));
    if(taxMatches.length!==1 || !matches.some(p=>p.id===taxMatches[0].id)) return review(label+": код та назва не збігаються однозначно.");
    return taxMatches[0];
  }
  if(matches.length!==1) return review(label+": не знайдено однозначного збігу в локальній базі.");
  return matches[0];
}
async function readLines(c:PoolClient,store:number,id:string) {
  return (await c.query<ReceiptLine>(`select mat_number::text AS code,mat_name AS name,trim(nsubunit) AS unit,totalunits AS qty,subunitq,unitprice AS price,totalamount AS total,unitprice_wovat AS netprice,totalamount_wovat AS nettotal,tax_id AS tax
    from public.v2_deliverydp0 where storeid=$1 and voucherid=$2 order by vseq`,[store,id])).rows;
}
async function findMatches(c:PoolClient,store:number,number:string,date:string,total:string,originalTotal=total) {
  return (await c.query<Header>(`select voucherid,deliverydate::text AS date,vouchernumber,deliverynumber,vendor,recipient,vendorwh,recipientwh,voucherptype,deliveryamount,deliveryamountn,processed,checked
    from public.v2_deliveryp0 where storeid=$1 and vouchertype=1 and
    (regexp_replace(translate(lower(coalesce(vouchernumber,'')),'авекмнорстухі','abekmhopctyxi'),'[^[:alnum:]]','','g')=$2 or regexp_replace(translate(lower(coalesce(deliverynumber,'')),'авекмнорстухі','abekmhopctyxi'),'[^[:alnum:]]','','g')=$2 or (deliverydate=$3::date and (abs(deliveryamount-$4::numeric)<0.005 or abs(deliveryamountn-$4::numeric)<0.005 or abs(deliveryamount-$5::numeric)<0.005 or abs(deliveryamountn-$5::numeric)<0.005)))
    order by voucherid limit 20`,[store,normalizeReceiptNumber(number),date,total,originalTotal])).rows;
}
function compareReceipt(h:Header,lines:ReceiptLine[],s:Source,items:PreparedLine[],total:string,vendor:number,recipient:number,route:Route|null,requireUnposted:boolean) {
  if (h.date!==s.invoice_date || h.vendor!==vendor || h.recipient!==recipient || !eq(h.deliveryamount,total)||!eq(h.deliveryamountn,total)
      || (requireUnposted && (h.processed || h.checked || h.vouchernumber!==s.invoice_number || h.deliverynumber!==s.invoice_number))
      || (route && (h.vendorwh!==route.vendorwh || h.recipientwh!==route.recipientwh || h.voucherptype!==route.voucherptype))) return false;
  const key=(l:{code:string;name:string|null;unit:string;qty:string;price:string;total:string;tax:number})=>JSON.stringify([l.code,normalizeNumber(l.name),canonicalUnit(l.unit),new Decimal(l.qty).toString(),new Decimal(l.price).toString(),new Decimal(l.total).toString(),l.tax]);
  if(lines.length!==items.length||lines.some(l=>!l.name||!eq(l.qty,l.subunitq)||!eq(l.price,l.netprice)||!eq(l.total,l.nettotal)))return false;
  const expected=items.map(key).sort();
  return lines.map(key).sort().every((k,i)=>k===expected[i]);
}
async function transact(s:Source,items:SyncSourceLine[],c:PoolClient,store:number,write:boolean,originalTotal:string,stillCurrent:()=>Promise<boolean>,markWrite:()=>Promise<boolean>):Promise<Result>{
  await c.query(write?"begin":"begin read only");
  try {
    if (!s.invoice_number||!s.invoice_date||s.total_amount==null) review("Відсутні дата, номер або сума.");
    const date=s.invoice_date!,number=s.invoice_number!;
    if(write) await c.query("select pg_advisory_xact_lock(hashtext($1),$2)",[normalizeReceiptNumber(number),store]);
    const found=await findMatches(c,store,number,date,String(s.total_amount),originalTotal);
    if(found.length>1) review("Є кілька документів із таким номером або сумою. Повторний імпорт заборонено.");
    const vendors=(await c.query<Party>(`select contr_id AS id,contr_name AS name,(select jsonb_object_agg(key,value) from jsonb_each_text(to_jsonb(v)) where key ~* 'edrp|okpo|inn|tax|ident|ipn|ogrn|code') AS tax from public.contractors v`)).rows;
    const firms=(await c.query<Party>(`select firm_id AS id,description AS name,(select jsonb_object_agg(key,value) from jsonb_each_text(to_jsonb(v)) where key ~* 'edrp|okpo|inn|tax|ident|ipn|ogrn|code') AS tax from public.firms v`)).rows;
    const vendor=party(s.supplier_name_raw,s.supplier_edrpou_raw,vendors,"Постачальник"),recipient=party(s.recipient_name,s.recipient_edrpou,firms,"Одержувач");
    const codes=Array.from(new Set(items.map(l=>l.profit_code).filter((l):l is string=>!!l&&/^\d+$/.test(l))));
    const local=(await c.query<LocalProduct>(`select mat_plu::text AS code,trim(mat_namereport) AS name,trim(mat_unit) AS unit,mat_taxid_in AS tax from public.v2_matmasp0 where mat_plu=any($1::bigint[])`,[codes])).rows;
    const prepared=validateNoVat(s,items,local);
    if(found.length===1) {
      const h=found[0];
      const matchedNumber=[h.vouchernumber,h.deliverynumber].some(n=>normalizeReceiptNumber(n)===normalizeReceiptNumber(number));
      if(matchedNumber&&compareReceipt(h,await readLines(c,store,h.voucherid),s,prepared.lines,prepared.total,vendor.id,recipient.id,null,false)) {
        await c.query("rollback");return {status:"existing",message:null,id:h.voucherid,store};
      }
      review("У Profit є можливий дублікат або розбіжність: ID "+h.voucherid+".");
    }
    const closed=(await c.query<{closed:string|null}>(`select max(to_date(businessday,'YYYYMMDD'))::text AS closed from public."SYSCALENDAR" where step=6`)).rows[0]?.closed;
    if(!closed||date<=closed) review("Дата у закритому періоді Profit.");
    const routes=(await c.query<Route>(`select vendorwh,recipientwh,voucherptype from public.v2_deliveryp0
        where storeid=$1 and vouchertype=1 and vendor=$2 and recipient=$3 and vouchernumber is not null
        and deliverydate >= current_date-180 and deliveryamount=deliveryamountn
        group by vendorwh,recipientwh,voucherptype`,[store,vendor.id,recipient.id])).rows;
    if(routes.length!==1)review("Не визначено однозначний склад і режим документа без ПДВ.");
    const route=routes[0];
    if(!write){await c.query("rollback");return {status:"queued",message:"Перевірку пройдено. Автоматичний запис ще не активовано."}}
    if(!await stillCurrent())review("Накладну змінено під час перевірки. Потрібна повторна звірка.");
    if(!await markWrite())review("Не вдалося безпечно зарезервувати спробу запису. Потрібна перевірка.");
    const inserted=(await c.query<{voucherid:string;n:number}>(`with new_header as (
      insert into public.v2_deliveryp0(storeid,deliverydate,vouchertype,voucherptype,vendor,recipient,vendorwh,recipientwh,vouchernumber,deliverynumber,processed,checked)
      values($1,$2::date,1,$3,$4,$5,$6,$7,$8,$8,false,false) returning storeid,voucherid,deliverydate
    ), input as (select * from jsonb_to_recordset($9::jsonb) as x(line int,code bigint,qty numeric,price numeric,total numeric)),
    new_line as (
      insert into public.v2_deliverydp0(storeid,voucherid,mat_number,mat_name,vouchertype,voucherdate,nsubunit,subunitq,totalunits,unitprice,totalamount,unitprice_wovat,totalamount_wovat,tax_id)
      select h.storeid,h.voucherid,m.mat_plu,trim(m.mat_namereport),1,h.deliverydate,m.mat_unit,x.qty,x.qty,x.price,x.total,x.price,x.total,m.mat_taxid_in
      from new_header h cross join input x join public.v2_matmasp0 m on m.mat_plu=x.code order by x.line returning voucherid
    ) select voucherid,count(*)::int AS n from new_line group by voucherid`,[store,date,route.voucherptype,vendor.id,recipient.id,route.vendorwh,route.recipientwh,number,JSON.stringify(prepared.lines)])).rows;
    if(inserted.length!==1||inserted[0].n!==items.length)review("Запис неповний. Транзакцію скасовано.");
    const id=inserted[0].voucherid,readback=await findMatches(c,store,number,date,prepared.total,originalTotal);
    if(readback.length!==1||String(readback[0].voucherid)!==String(id)||!compareReceipt(readback[0],await readLines(c,store,id),s,prepared.lines,prepared.total,vendor.id,recipient.id,route,true))
      review("Перевірка назв, кількості або суми після запису не пройшла. Транзакцію скасовано.");
    if(!await stillCurrent())review("Накладну змінено під час запису. Транзакцію скасовано.");
    await c.query("commit");return {status:"sent",message:null,id,store};
  } catch(e){try{await c.query("rollback")}catch{/* no blind repeat on uncertain writes */}throw e}
}
async function notifyReview(job:Job,message:string) {
  const a=createAdminClient(),target=process.env.PROFIT_REVIEW_USER_ID;
  if(!target) return;
  const {data:u}=await a.from("users").select("id,user_roles!inner(role)").eq("id",target).eq("organization_id",job.organization_id).eq("is_active",true).eq("user_roles.role","accountant").maybeSingle();
  if(!u)return;
  const {data:s}=await a.from("invoices").select("invoice_number,restaurants(name)").eq("id",job.invoice_id).eq("organization_id",job.organization_id).maybeSingle();
  const restaurant=(s?.restaurants as unknown as {name:string}|null)?.name??"";
  await a.from("notifications").upsert({organization_id:job.organization_id,user_id:target,type:"amount_mismatch",title:"Profit: накладна потребує перевірки",body:restaurant+" · №"+(s?.invoice_number??"—")+"\n"+message,data:{invoice_id:job.invoice_id,url:"/invoices/"+job.invoice_id},event_key:"profit-sync:"+job.invoice_id+":"+job.source_version,telegram_status:"skipped"},{onConflict:"user_id,event_key",ignoreDuplicates:true});
}
export async function processProfitJob(invoiceId:string,orgId?:string){
  const cfg=config();if(!cfg)return;
  const admin=createAdminClient();
  let query=admin.from("profit_sync_jobs").select("*").eq("invoice_id",invoiceId);
  if(orgId)query=query.eq("organization_id",orgId);
  const {data:j}=await query.maybeSingle();if(!j)return;
  const job=j as Job;
  if(job.status==="review"){if(job.reason)await notifyReview(job,job.reason);return}
  if(job.status!=="queued")return;
  const {data:claim}=await admin.from("profit_sync_jobs").update({status:"processing",attempts:job.attempts+1,updated_at:new Date().toISOString()}).eq("invoice_id",invoiceId).eq("source_version",job.source_version).eq("status","queued").select("invoice_id").maybeSingle();
  if(!claim)return;
  let result:Result;
  let pool:Pool|undefined;
  try {
    const {data:s,error}=await admin.from("invoices").select("id,organization_id,restaurant_id,version,status,supplier_id,supplier_name_raw,supplier_edrpou_raw,recipient_name,recipient_edrpou,invoice_number,invoice_date,total_amount,subtotal,vat_amount,vat_rate,discount_amount,discount_percent,math_issues,cash_purchase,recognition").eq("id",invoiceId).eq("organization_id",job.organization_id).maybeSingle();
    if(error||!s||s.status!=="confirmed"||s.version!==job.source_version)review("Версію накладної змінено або документ недоступний.");
    const source=s as Source;
    const {data:rows,error:err}=await admin.from("invoice_items").select("line_no,name_raw,product_id,profit_code,profit_code_set,quantity,unit,unit_price,line_total,discount_amount,discount_percent,vat_rate,package_size,package_unit").eq("invoice_id",invoiceId).eq("organization_id",job.organization_id).order("line_no");
    if(err||!rows?.length)review("Не вдалося отримати товарні рядки.");
    const all=rows as SyncSourceLine[];
    const productIds=Array.from(new Set(all.flatMap(l=>l.product_id?[l.product_id]:[])));
    if(productIds.length){
      const {data:products,error:productsError}=await admin.from("products").select("id,category_id").eq("organization_id",job.organization_id).in("id",productIds);
      if(productsError)review("Не вдалося отримати категорії товарів.");
      const categoryIds=Array.from(new Set((products??[]).flatMap(p=>p.category_id?[p.category_id]:[])));
      if(categoryIds.length){
        const {data:categories,error:categoryError}=await admin.from("product_categories").select("id,code").eq("organization_id",job.organization_id).in("id",categoryIds);
        if(categoryError)review("Не вдалося звірити господарські товари.");
        for(const item of all)item.category_code=categories?.find(c=>c.id===products?.find(p=>p.id===item.product_id)?.category_id)?.code??null;
      }
    }
    const {data:approval,error:approvalError}=await admin.from("profit_sync_config").select("reviewer_user_id").eq("organization_id",job.organization_id).maybeSingle();
    if(approvalError||!approval||job.approved_by!==approval.reviewer_user_id)review("Потрібне актуальне підтвердження бухгалтера.");
    const {data:reviewer,error:reviewerError}=await admin.from("users").select("id,user_roles!inner(role)").eq("id",job.approved_by).eq("organization_id",job.organization_id).eq("is_active",true).eq("user_roles.role","accountant").maybeSingle();
    if(reviewerError||!reviewer)review("Потрібне актуальне підтвердження бухгалтера.");
    const split=splitHouseholdInvoice(normalizeNoVat(source,all,true),all);
    if(!split.items.length){
      result={status:"excluded",message:"Лише господарські товари ("+split.excludedCount+" позицій). До Profit не передано."};
    }else{
    if(Array.isArray(source.math_issues)&&source.math_issues.length)review("Математика накладної не сходиться. Звірте оригінал.");
    const dest=cfg.restaurants[job.restaurant_id];if(!dest)review("Для ресторану не налаштовано базу Profit.");
    const list=split.items;
    const codes=Array.from(new Set(list.map(l=>l.profit_code).filter((l):l is string=>!!l)));
    const {data:cats,error:catError}=await admin.from("profit_catalogue").select("code,name").eq("organization_id",job.organization_id).in("code",codes);
    if(catError)review("Довідник Profit недоступний.");
    for(const item of list)item.catalogue_name=cats?.find(c=>c.code===item.profit_code)?.name;
    pool=new Pool({host:cfg.host,port:cfg.port,database:dest.database,user:cfg.user,password:cfg.password,ssl:{ca:cfg.ca,rejectUnauthorized:true,checkServerIdentity:(_,cert)=>checkServerIdentity(cfg.host,cert)},max:1,connectionTimeoutMillis:6000,statement_timeout:10000});
    const c=await pool.connect();
    try{result=await transact(split.invoice,list,c,dest.store,process.env.PROFIT_AUTO_WRITE_ENABLED==="true",String(split.originalTotal??split.invoice.total_amount),async()=>{
        const {data:v}=await admin.from("invoices").select("version,status").eq("id",invoiceId).eq("organization_id",job.organization_id).maybeSingle();
        return v?.status==="confirmed"&&v.version===job.source_version;
      },async()=>{
        const {data:m}=await admin.from("profit_sync_jobs").update({write_started:true,updated_at:new Date().toISOString()}).eq("invoice_id",invoiceId).eq("source_version",job.source_version).eq("status","processing").eq("write_started",false).select("invoice_id").maybeSingle();
        return !!m;
      });}finally{c.release()}
    if(split.excludedCount&&["sent","existing","queued"].includes(result.status))result.message=(result.message?result.message+" ":"")+"До Profit: лише продукти "+split.invoice.total_amount+" грн. Госптовари ("+split.excludedCount+" позицій, "+split.excludedTotal+" грн) залишено у Continent Control.";
    }
  } catch(e) {result={status:"review",message:e instanceof ProfitReview?e.message:"Помилка з'єднання або запису Profit. Перевірте вручну перед повторною спробою."}}
  finally{if(pool)await pool.end().catch(()=>{})}
  const {data:completed}=await admin.from("profit_sync_jobs").update({status:result.status,reason:result.message,destination_voucher_id:result.id??null,destination_store:result.store??null,updated_at:new Date().toISOString()}).eq("invoice_id",invoiceId).eq("source_version",job.source_version).eq("status","processing").select("invoice_id").maybeSingle();
  if(!completed){if(result.id)await admin.from("profit_sync_jobs").update({status:"review",write_started:true,destination_voucher_id:result.id,destination_store:result.store,reason:"Накладну змінено після запису. Звірити Profit вручну.",updated_at:new Date().toISOString()}).eq("invoice_id",invoiceId);await notifyReview(job,"Накладну змінено під час експорту. Перевірте її в Profit перед повторним імпортом.");return}
  if(result.status==="review"&&result.message)await notifyReview(job,result.message);
}
export async function drainProfitQueue() {
  if(!config())return;
  const admin=createAdminClient();
  // A job interrupted mid-transaction may have committed; never blindly retry.
  const old=new Date(Date.now()-10*60*1000).toISOString();
  const {data:stale}=await admin.from("profit_sync_jobs").update({status:"review",reason:"Попередня спроба перервалася; перевірте наявність накладної в Profit перед повторним імпортом.",updated_at:new Date().toISOString()}).eq("status","processing").lt("updated_at",old).select("*");
  for(const j of stale??[])await notifyReview(j as Job,j.reason);
  const {data:jobs}=await admin.from("profit_sync_jobs").select("invoice_id,organization_id").eq("status","queued").order("updated_at").limit(12);
  // Bound runtime; concurrent jobs are individually locked.
  const pending=jobs??[];
  for(let i=0;i<pending.length;i+=3)await Promise.all(pending.slice(i,i+3).map(j=>processProfitJob(j.invoice_id,j.organization_id).catch(()=>{})));
}
