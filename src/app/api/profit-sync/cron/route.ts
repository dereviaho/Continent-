import { timingSafeEqual } from "node:crypto";
import { drainProfitQueue } from "@/lib/profit-sync.server";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=60;
export async function GET(req:Request){
  const secret=process.env.CRON_SECRET;
  const auth=req.headers.get("authorization")??"";
  if(!secret || Buffer.byteLength(auth)!==Buffer.byteLength("Bearer "+secret)||!timingSafeEqual(Buffer.from(auth),Buffer.from("Bearer "+secret))) return new Response("Unauthorized",{status:401});
  await drainProfitQueue();
  return Response.json({ok:true},{headers:{"Cache-Control":"no-store"}});
}
