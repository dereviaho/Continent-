import { after } from "next/server";
import { z } from "zod";
import { apiRoute, dbError, parseJson, uuid } from "@/lib/api";
import { createClient } from "@/lib/supabase/server";
import { processProfitJob } from "@/lib/profit-sync.server";
export const maxDuration=60;
export const POST=apiRoute<{id:string}>({capability:"confirmInvoices",rateLimit:{limit:60,windowSec:300,key:"profit-approve"}},async(req,{params,session})=>{
  const id=uuid.parse(params.id);
  const body=await parseJson(req,z.object({version:z.number().int().positive()}));
  const supabase=await createClient();
  const {data,error}=await supabase.rpc("approve_profit_sync",{p_invoice_id:id,p_expected_version:body.version});
  if(error)dbError(error);
  after(()=>processProfitJob(id,session.organizationId).catch(()=>{}));
  return data;
});
