import PdfPrinter from "pdfmake";
import fonts from "pdfmake/build/vfs_fonts.js";
import type { TDocumentDefinitions } from "pdfmake/interfaces";
import type { procurementAdminExportRows } from "./procurement";

export function procurementAdminPdfDefinition(restaurant:string,day:string,rows:ReturnType<typeof procurementAdminExportRows>):TDocumentDefinitions{
 const headers=["Розділ","Код Profit","Назва","Ср. вага","Од.","Замовлення","Залишок","Коментар"];
 const fmt=(v:string)=>v.replace(".",",");
 return {pageSize:"A4",pageOrientation:"landscape",pageMargins:[26,30,26,32],defaultStyle:{font:"Roboto",fontSize:9},content:[
  {text:"Заявка на закупівлю",fontSize:19,bold:true,margin:[0,0,0,6]},
  {text:restaurant+" · "+day.split("-").reverse().join(".")+" · "+rows.length+" поз.",color:"#515b66",margin:[0,0,0,8]},
  {table:{headerRows:1,widths:[80,55,"*",45,35,65,60,140],body:[headers.map(text=>({text,bold:true,fillColor:"#edf0f3"})),
   ...rows.map(r=>[r.category,r.profitCode||"—",r.name,r.averageWeight||"—",r.unit||"—",fmt(r.quantity),fmt(r.balance)||"—",r.note])
  ]},layout:"lightHorizontalLines"}
 ],footer:(page,pages)=>({text:page+" / "+pages,alignment:"center",fontSize:8,color:"#69717b"})};
}
export async function procurementAdminPdf(restaurant:string,day:string,rows:ReturnType<typeof procurementAdminExportRows>){
 const font=(name:string)=>Buffer.from(fonts[name],"base64");
 const printer=new PdfPrinter({Roboto:{normal:font("Roboto-Regular.ttf"),bold:font("Roboto-Medium.ttf")}});
 return new Promise<Buffer>((resolve,reject)=>{
  const doc=printer.createPdfKitDocument(procurementAdminPdfDefinition(restaurant,day,rows)),parts:Buffer[]=[];
  doc.on("data",b=>parts.push(b));doc.on("end",()=>resolve(Buffer.concat(parts)));doc.on("error",reject);doc.end();
 });
}
