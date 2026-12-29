import PdfPrinter from "pdfmake";
import fonts from "pdfmake/build/vfs_fonts.js";
import type { Content, TDocumentDefinitions } from "pdfmake/interfaces";
import {splitProcurementByMethod,type ProcurementGroup} from "./procurement";
import { procurementTotal } from "./procurement-prices";

export async function procurementPdf(restaurant:string,day:string,groups:ProcurementGroup[],all=false):Promise<Buffer>{
 const font=(name:string)=>Buffer.from(fonts[name],"base64");
 const printer=new PdfPrinter({Roboto:{normal:font("Roboto-Regular.ttf"),bold:font("Roboto-Medium.ttf")}});
 const count=groups.reduce((total,g)=>total+g.items.length,0);
 const money=(x:string)=>x.replace(".",",")+" грн";
 const summary=(g:ProcurementGroup[])=>{const {total,missing}=procurementTotal(g);return money(total)+(missing?" (без ціни: "+missing+" поз.)":"");};
 const content:Content[]=[
  {text:"Заявка на закупівлю",fontSize:19,bold:true,margin:[0,0,0,6]},
  {text:restaurant+" · "+day.split("-").reverse().join(".")+" · "+count+" поз.",color:"#515b66",margin:[0,0,0,8]},
  {text:"Ціни з останньої підтвердженої закупівлі у цього постачальника в цьому ресторані. Суми орієнтовні; без відомої ціни позиції не входять до підсумку.",fontSize:9,color:"#515b66",margin:[0,0,0,10]}
 ];
 const sections=splitProcurementByMethod(groups);
 for(const [index,section] of sections.entries()){
  content.push({text:section.title,bold:true,fontSize:15,color:"#1d3446",margin:[0,6,0,7],...(index>0?{pageBreak:"before" as const}:{})});
  if(index>0)content.push({text:restaurant+" · "+day.split("-").reverse().join("."),color:"#515b66",margin:[0,0,0,6]});
 for(const group of section.groups){
  content.push({text:group.supplier+(group.legalType?" · "+(group.legalType==="fop"?"ФОП":"ТОВ"):"")+(group.edrpou?" · "+group.edrpou:"")+" · "+group.items.length+" поз.",bold:true,fontSize:12,margin:[0,10,0,5],headlineLevel:1});
  const marker=section.key==="online"?"М":section.key==="cash"?"Л":section.key==="either"?"М/Л":"—";
  const headers=[...(all?["Ресторан"]:[]),"М/Л","Код Profit","Назва","К-сть","Од.","Ціна / дата","Сума","Коментар"];
  content.push({
   table:{headerRows:1,widths:[...(all?[90]:[]),23,56,"*",42,35,78,66,all?105:55],body:[
    headers.map(text=>({text,bold:true,fillColor:"#edf0f3"})),
    ...group.items.map(x=>[...(all?[x.restaurant??"—"]:[]),marker,x.profitCode||"—",x.name,x.quantity.replace(".",","),x.unit||"—",x.lastPrice===undefined?"Немає ціни":x.lastPrice.replace(".",",")+"\n"+(x.lastPriceDate??""),x.estimatedTotal===undefined?"—":x.estimatedTotal.replace(".",","),x.note||""])
   ]},layout:"lightHorizontalLines",margin:[0,0,0,4]
  });
  content.push({text:"Разом постачальник: "+summary([group]),bold:true,alignment:"right",margin:[0,0,0,8]});
 }
  content.push({text:"Разом за способом: "+summary(section.groups),fontSize:12,bold:true,alignment:"right",margin:[0,10,0,4]});
 }
 content.push({text:"Всього: "+summary(groups),fontSize:15,bold:true,alignment:"right",margin:[0,12,0,0]});
 const definition:TDocumentDefinitions={pageSize:"A4",pageOrientation:all?"landscape":"portrait",pageMargins:[28,30,28,32],defaultStyle:{font:"Roboto",fontSize:9},content,
 footer:(page,pages)=>({text:page+" / "+pages,alignment:"center",fontSize:8,color:"#69717b"})};
 return new Promise((resolve,reject)=>{
  const pdf=printer.createPdfKitDocument(definition);
  const parts:Buffer[]=[];
  pdf.on("data",x=>parts.push(Buffer.from(x)));
  pdf.on("end",()=>resolve(Buffer.concat(parts)));
  pdf.on("error",reject);
  pdf.end();
 });
}
