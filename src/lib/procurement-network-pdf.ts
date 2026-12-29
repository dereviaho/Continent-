import PdfPrinter from "pdfmake";
import fonts from "pdfmake/build/vfs_fonts.js";
import type {Content,TDocumentDefinitions,TableCell} from "pdfmake/interfaces";
import Decimal from "decimal.js";
import {splitProcurementByMethod,type ProcurementGroup,type OrderedRow} from "./procurement";
import {marketRestaurant,marketLineKey,marketUnit,marketGroupPrice,type MarketRow} from "./market-procurement";
import {procurementTotal} from "./procurement-prices";
export type NetworkRestaurant={id:string;name:string};
export function networkRestaurants(input:NetworkRestaurant[]){
 return input.map(x=>({...x,...marketRestaurant(x.name)})).sort((a,b)=>a.rank-b.rank||a.name.localeCompare(b.name,"uk"));
}
const norm=(value:string)=>value.trim().toLocaleLowerCase("uk").replace(/\s+/g," ");
export function networkRows(items:OrderedRow[]){
 const grouped=new Map<string,{name:string;code:string;weight:string;unit:string;quantities:Record<string,string>;quantity:string;items:OrderedRow[]}>();
 for(const item of items){
  // Keep non-identical weights, codes, names and source units separate.
  const key=JSON.stringify([item.profitCode.trim(),norm(item.name),marketUnit(item.unit),item.averageWeight.trim()]);
  if(!grouped.has(key))grouped.set(key,{name:item.name,code:item.profitCode,weight:item.averageWeight,unit:marketUnit(item.unit),quantities:{},quantity:"0",items:[]});
  const row=grouped.get(key)!;
  const qty=new Decimal(item.quantity),restaurant=item.restaurant??"—";
  row.quantities[restaurant]=new Decimal(row.quantities[restaurant]??0).plus(qty).toFixed();
  row.quantity=new Decimal(row.quantity).plus(qty).toFixed();row.items.push(item);
 }
 return [...grouped.values()].sort((a,b)=>a.name.localeCompare(b.name,"uk"));
}
export function applyMarketEstimate(groups:ProcurementGroup[],marketRows:MarketRow[]){
 const byKey=new Map<string,MarketRow[]>();
 for(const r of marketRows){const key=marketLineKey({profitCode:r.line.profitCode,name:r.line.name,unit:r.line.unit});byKey.set(key,[...(byKey.get(key)??[]),r]);}
 return groups.map(g=>({...g,items:g.items.map(item=>{
  if(item.purchaseMethod!=="cash")return item;
  const candidates=byKey.get(marketLineKey({profitCode:item.profitCode,name:item.name,unit:item.unit}))??[];
  const prev=marketGroupPrice(candidates,marketUnit(item.unit));
  if(!prev)return item;
  return {...item,lastPrice:prev.price,lastPriceDate:new Date(prev.date).toLocaleDateString("sv-SE",{timeZone:"Europe/Kyiv"}),estimatedTotal:new Decimal(prev.price).times(item.quantity).toFixed(2)};
 })}));
}
export async function procurementNetworkPdf(day:string,groups:ProcurementGroup[],restaurantsInput:NetworkRestaurant[]){
 const restaurantList=networkRestaurants(restaurantsInput);
 const font=(name:string)=>Buffer.from(fonts[name],"base64");
 const printer=new PdfPrinter({Roboto:{normal:font("Roboto-Regular.ttf"),bold:font("Roboto-Medium.ttf")}});
 const fmt=(v:string)=>v.replace(".",",");
 const count=groups.reduce((n,g)=>n+g.items.length,0);
 const totals=(g:ProcurementGroup[])=>{const t=procurementTotal(g);return fmt(t.total)+" грн"+(t.missing?" · без ціни "+t.missing+" поз.":"");};
 const content:Content[]=[
  {text:"Зведена заявка на закупівлю",fontSize:18,bold:true,margin:[0,0,0,4]},
  {text:"Всі ресторани · "+day.split("-").reverse().join(".")+" · "+count+" поз. заявок",margin:[0,0,0,6]},
  {text:"Ціни орієнтовні: остання порівнянна підтверджена накладна; для Л — остання фактична ціна ринку, якщо є. Різні ціни показано окремо, відсутні не замінюються нулем.",fontSize:8,color:"#515b66",margin:[0,0,0,8]}
 ];
 for(const [index,section] of splitProcurementByMethod(groups).entries()){
  const marker=section.key==="online"?"М":section.key==="cash"?"Л":section.key==="either"?"М/Л":"—";
  content.push({text:section.title,fontSize:15,bold:true,margin:[0,3,0,6],...(index?{pageBreak:"before" as const}:{})});
  if(index)content.push({text:"Всі ресторани · "+day.split("-").reverse().join("."),color:"#515b66",margin:[0,0,0,5]});
  const headers=["М/Л","Profit","Назва товару","Ср. вага","Од.",...restaurantList.map(r=>r.label),"Всього","Ціна / од.","Сума"];
  const body:TableCell[][]=[headers.map((text,i)=>({text,bold:true,fillColor:i>=5&&i<5+restaurantList.length?"#bdebf0":i===5+restaurantList.length?"#fff2a3":"#edf0f3"}))];
  for(const supplier of section.groups){
   const supplierName=supplier.supplier+(supplier.legalType?" · "+(supplier.legalType==="fop"?"ФОП":"ТОВ"):"")+(supplier.edrpou?" · "+supplier.edrpou:"");
   body.push([{text:supplierName,colSpan:headers.length,bold:true,fillColor:"#f0f3f4"},...Array(headers.length-1).fill("")]);
   for(const row of networkRows(supplier.items)){
    const {total,missing}=procurementTotal([{...supplier,items:row.items}]);
    const prices=[...new Set(row.items.map(x=>x.lastPrice??"—"))];
    const price=prices.length===1?(prices[0]==="—"?"—":fmt(prices[0])):restaurantList.flatMap(r=>{
     const values=[...new Set(row.items.filter(x=>x.restaurant===r.name).map(x=>x.lastPrice??"—"))];
     return values.length?[r.label+": "+values.map(fmt).join("/")]:[];
    }).join("\n");
    body.push([marker,row.code||"—",row.name,row.weight||"—",row.unit||"—",...restaurantList.map(r=>row.quantities[r.name]?fmt(row.quantities[r.name]):"—"),fmt(row.quantity),{text:price,color:"#6b3189"},missing===row.items.length?"—":fmt(total)+(missing?"*":"")]);
   }
   body.push([{text:"Разом постачальник: "+totals([supplier]),colSpan:headers.length,alignment:"right",bold:true,fontSize:8},...Array(headers.length-1).fill("")]);
  }
  content.push({table:{headerRows:1,widths:[22,45,"*",32,28,...restaurantList.map(()=>44),43,70,55],body,dontBreakRows:true},layout:"lightHorizontalLines",margin:[0,0,0,5]});
  content.push({text:"Разом "+marker+": "+totals(section.groups),bold:true,fontSize:12,alignment:"right",margin:[0,8,0,0]});
 }
 content.push({text:"Всього: "+totals(groups),bold:true,fontSize:14,alignment:"right",margin:[0,12,0,0]});
 if(procurementTotal(groups).missing)content.push({text:"* Часткова сума: ціну деяких позицій ще не встановлено.",fontSize:8,alignment:"right"});
 const definition:TDocumentDefinitions={pageSize:"A4",pageOrientation:"landscape",pageMargins:[22,26,22,28],defaultStyle:{font:"Roboto",fontSize:8},content,footer:(p,n)=>({text:p+" / "+n,alignment:"center",fontSize:8})};
 return new Promise<Buffer>((resolve,reject)=>{const doc=printer.createPdfKitDocument(definition),parts:Buffer[]=[];doc.on("data",b=>parts.push(b));doc.on("end",()=>resolve(Buffer.concat(parts)));doc.on("error",reject);doc.end();});
}
