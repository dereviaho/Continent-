import {redirect} from "next/navigation";
import {requireCapability} from "@/lib/auth";
import {kyivDay,validInvoiceExportDay} from "@/lib/invoice-export-date";
import {marketAllowed,loadMarketRows} from "@/lib/market-procurement.server";
import {MarketForm} from "@/components/procurement/market-form";
export default async function MarketPage({searchParams}:{searchParams:Promise<{day?:string}>}){
 const session=await requireCapability("manageMarketPurchases");
 if(!await marketAllowed(session))redirect("/?denied=1");
 const q=await searchParams,day=q.day&&validInvoiceExportDay(q.day)?q.day:kyivDay();
 const {rows,restaurants}=await loadMarketRows(session,day);
 return <MarketForm key={day} day={day} rows={rows} restaurants={restaurants} supervisor={session.role!=="market_buyer"}/>;
}
