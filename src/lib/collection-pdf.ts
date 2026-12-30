import PdfPrinter from "pdfmake";
import Decimal from "decimal.js";
import fonts from "pdfmake/build/vfs_fonts.js";
import type { Content, TableCell, TDocumentDefinitions } from "pdfmake/interfaces";
import { amountSchema, collectionAmountsForDisplay, collectionRowsFor, collectionBlockHeading, isCommentedCollectionRow, banquetReportRows, collectionRowAppliesTo, isCanteenCollection, type CollectionReport } from "./cash-collection";
type Restaurant = {id:string; name:string};
const displayDay = (day:string) => day.split("-").reverse().join(".");
const money = (value: string | undefined) => {
  if(value===undefined||!value.trim())return "";
  const parsed=amountSchema.safeParse(value);
  return parsed.success?new Decimal(parsed.data).toFixed(2).replace(".",","):value;
};
export function collectionPdfDefinition(restaurants:Restaurant[],reports:CollectionReport[],daily?:string):TDocumentDefinitions{
  const canteen=restaurants.every(r=>isCanteenCollection(r.name));
  const dates=daily?[daily]:[...new Set(reports.map(r=>r.report_date))].sort();
  const byDate = new Map<string,Map<string,CollectionReport>>();
  for(const report of reports){
    if(!byDate.has(report.report_date))byDate.set(report.report_date,new Map());
    byDate.get(report.report_date)!.set(report.restaurant_id,report);
  }
  const content:Content[]=[];
  for(const [index,day] of dates.entries()){
    const byRestaurant=byDate.get(day)??new Map<string,CollectionReport>();
    const totals=new Map(restaurants.flatMap(r=>{
      const report=byRestaurant.get(r.id);
      return report ? [[r.id,collectionAmountsForDisplay(report.amounts,r.name,report.banquet_prepayments,report.report_date)] as const]:[];
    }));
    const body:TableCell[][]=[
      ["Стаття",...restaurants.map(r=>r.name)].map(text=>({text,bold:true,fillColor:"#dce3eb"})),
    ];
    const add=(label:string,values:string[],style?:"subtotal"|"total",notes=false)=>{
      body.push([{text:label,bold:true,...(style==="subtotal"?{fillColor:"#edf0f3"}:{})},
        ...values.map(text=>({text,alignment:notes?"left" as const:"right" as const,bold:Boolean(style),...(style==="subtotal"?{fillColor:"#edf0f3"}:{})}))]);
    };
    const banquetRows=banquetReportRows(restaurants.map(r=>byRestaurant.get(r.id)?.banquet_prepayments??[]),day);
    const restaurantNames=restaurants.map(r=>r.name);
    for(const row of collectionRowsFor(restaurantNames)){
      const heading=collectionBlockHeading(row.key,restaurantNames);
      if(heading)body.push([{text:heading,colSpan:restaurants.length+1,bold:true,fillColor:"#dce3eb"},...restaurants.map(()=>({text:""}))]);
      if(row.key==="channel_subtotal"){
        for(const banquet of banquetRows){
          add(banquet.label,banquet.entries.map(entry=>money(entry?.amount)));
          add("Дата банкету / Примітка",banquet.entries.map(entry=>{
            return entry?[entry.banquetDate?displayDay(entry.banquetDate):"",entry.note].filter(Boolean).join("\n"):"";
          }),undefined,true);
        }
        continue;
      }
      if(isCommentedCollectionRow(row.key)){
        add(row.label,restaurants.map(r=>[money(totals.get(r.id)?.[row.key]),byRestaurant.get(r.id)?.expense_comments?.[row.key]].filter(Boolean).join(" · ")),undefined,true);
        continue;
      }
      add(row.label,restaurants.map(r=>collectionRowAppliesTo(row.key,r.name)?money(totals.get(r.id)?.[row.key]):""),"kind" in row?row.kind:undefined);
    }
    if(restaurants.some(r=>byRestaurant.get(r.id)?.note))add("Примітка",restaurants.map(r=>byRestaurant.get(r.id)?.note??""),undefined,true);
    content.push({text:"Інкасація · "+displayDay(day),fontSize:16,bold:true,margin:[0,0,0,6],...(index?{pageBreak:"before" as const}:{})},
      {table:{headerRows:1,widths:[restaurants.length===1?"*":190,...restaurants.map(()=> "*" as const)],body},layout:{
        paddingLeft:()=>4,paddingRight:()=>4,paddingTop:()=>restaurants.length>1?0.1:canteen?2:0.8,paddingBottom:()=>restaurants.length>1?0.1:canteen?2:0.8,
        hLineWidth:()=>0.4,vLineWidth:()=>0.4,hLineColor:()=>"#adb5bd",vLineColor:()=>"#adb5bd",
      }});
  }
  if(!dates.length)content.push({text:"Інкасація",fontSize:16,bold:true},{text:"Немає збережених звітів."});
  return {pageSize:"A4",pageOrientation:restaurants.length>1?"landscape":"portrait",pageMargins:canteen?[24,24,24,26]:[20,12,20,20],
    defaultStyle:{font:"Roboto",fontSize:restaurants.length>1?6.9:9},content,
    footer:(page,pages)=>({text:page+" / "+pages,alignment:"center",fontSize:8,color:"#69717b"})};
}
export async function collectionPdf(restaurants:Restaurant[],reports:CollectionReport[],daily?:string):Promise<Buffer>{
  const font=(name:string)=>Buffer.from(fonts[name],"base64");
  const printer=new PdfPrinter({Roboto:{normal:font("Roboto-Regular.ttf"),bold:font("Roboto-Medium.ttf")}});
  return new Promise((resolve,reject)=>{
    const pdf=printer.createPdfKitDocument(collectionPdfDefinition(restaurants,reports,daily));
    const chunks:Buffer[]=[];
    pdf.on("data",x=>chunks.push(Buffer.from(x)));
    pdf.on("end",()=>resolve(Buffer.concat(chunks)));
    pdf.on("error",reject);
    pdf.end();
  });
}
