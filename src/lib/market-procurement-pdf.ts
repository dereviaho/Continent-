import PdfPrinter from "pdfmake";
import fonts from "pdfmake/build/vfs_fonts.js";
import type {Content,TDocumentDefinitions} from "pdfmake/interfaces";
import Decimal from "decimal.js";
import {groupMarketRows,marketGroupPrice,marketGroupUnit,type MarketRow,type MarketRestaurant} from "./market-procurement";
export async function marketProcurementPdf(day:string,rows:MarketRow[],restaurants:MarketRestaurant[]){
 const font=(name:string)=>Buffer.from(fonts[name],"base64");
 const printer=new PdfPrinter({Roboto:{normal:font("Roboto-Regular.ttf"),bold:font("Roboto-Medium.ttf")}});
 const groups=groupMarketRows(rows);
 let expected=new Decimal(0),missing=0;
 const body=groups.map(g=>{
  const unit=marketGroupUnit(g.rows,g.unit);
  const prev=marketGroupPrice(g.rows,unit);
  if(prev&&unit===g.unit)expected=expected.plus(new Decimal(prev.price).times(g.total));else missing++;
  return [(g.profitCode?g.profitCode+" · ":"")+g.name+(g.rows.some(r=>r.isOrdered===false)?" (чернетка)":""),unit||"—",...restaurants.map(r=>g.quantities[r.id]??"—"),g.total+" "+(g.unit||"—"),prev?prev.price+" грн/"+unit+"\n"+new Date(prev.date).toLocaleDateString("uk-UA",{timeZone:"Europe/Kyiv"}):"—"];
 });
 const content:Content[]=[
  {text:"Л — Зведена закупівля за готівку",fontSize:18,bold:true,margin:[0,0,0,5]},
  {text:day.split("-").reverse().join(".")+" · "+groups.length+" позицій",margin:[0,0,0,7]},
  {text:"Замовлення та загальна кількість наведені у вихідній одиниці. Остання фактична ціна відповідає обраній одиниці закупівлі.",fontSize:9,margin:[0,0,0,8]},
  {table:{headerRows:1,widths:["*",52,...restaurants.map(()=>58),80,92],body:[["Назва товару","Од. закупівлі",...restaurants.map(r=>r.label),"Всього","Остання ціна"].map(text=>({text,bold:true,fillColor:"#edf0f3"})),...body]},layout:"lightHorizontalLines"},
  {text:"Орієнтовна сума за відомими цінами: "+expected.toFixed(2)+" грн"+(missing?" · Без порівнянної ціни/одиниці: "+missing+" поз.":""),bold:true,alignment:"right",margin:[0,10,0,0]},
  {text:"Фактично внесено: "+rows.reduce((sum,r)=>sum.plus(r.actual?.amount??0),new Decimal(0)).toFixed(2)+" грн",bold:true,alignment:"right",margin:[0,5,0,0]}
 ];
 const definition:TDocumentDefinitions={pageSize:"A4",pageOrientation:"landscape",pageMargins:[25,28,25,30],defaultStyle:{font:"Roboto",fontSize:9},content,footer:(p,n)=>({text:p+" / "+n,alignment:"center",fontSize:8})};
 return new Promise<Buffer>((resolve,reject)=>{const doc=printer.createPdfKitDocument(definition),chunks:Buffer[]=[];doc.on("data",b=>chunks.push(b));doc.on("end",()=>resolve(Buffer.concat(chunks)));doc.on("error",reject);doc.end();});
}
