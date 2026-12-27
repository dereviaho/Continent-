import PdfPrinter from "pdfmake";
import fonts from "pdfmake/build/vfs_fonts.js";
import type { Content, TDocumentDefinitions } from "pdfmake/interfaces";
import type { groupProcurement } from "./procurement";

export async function procurementPdf(restaurant:string,day:string,groups:ReturnType<typeof groupProcurement>):Promise<Buffer>{
 const font=(name:string)=>Buffer.from(fonts[name],"base64");
 const printer=new PdfPrinter({Roboto:{normal:font("Roboto-Regular.ttf"),bold:font("Roboto-Medium.ttf")}});
 const count=groups.reduce((total,g)=>total+g.items.length,0);
 const content:Content[]=[
  {text:"Заявка на закупівлю",fontSize:19,bold:true,margin:[0,0,0,6]},
  {text:restaurant+" · "+day.split("-").reverse().join(".")+" · "+count+" поз.",color:"#515b66",margin:[0,0,0,15]},
 ];
 for(const group of groups){
  content.push({text:group.supplier+" · "+group.items.length+" поз.",bold:true,fontSize:12,margin:[0,10,0,5],headlineLevel:1});
  content.push({
   table:{headerRows:1,widths:[60,"*",45,50,110],body:[
    ["Код Profit","Назва","К-сть","Од.","Коментар"].map(text=>({text,bold:true,fillColor:"#edf0f3"})),
    ...group.items.map(x=>[x.profitCode||"—",x.name,x.quantity.replace(".",","),x.unit||"—",x.note||""])
   ]},layout:"lightHorizontalLines",margin:[0,0,0,8]
  });
 }
 const definition:TDocumentDefinitions={pageSize:"A4",pageMargins:[28,30,28,32],defaultStyle:{font:"Roboto",fontSize:9},content,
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
