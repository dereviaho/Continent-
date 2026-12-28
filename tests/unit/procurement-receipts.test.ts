import {expect,it} from "vitest";
import {receiptProgress,receiptLineKey,type ProcurementRequest,type ReceiptObservation,type RequestLine} from "@/lib/procurement-receipts";
const item:RequestLine={catalogId:"a",row:1,category:"Test",supplierId:"supplierA",supplierName:"Supplier",profitCode:"001",name:"Test product",unit:"кг",quantity:"10"};
const request=(date:string,ordered_at:string,lines:RequestLine[]):ProcurementRequest=>({order_date:date,ordered_at,ordered_by:"accountant",lines});
const receipt=(id:string,quantity:number,date:string,created_at:string,changes:Partial<ReceiptObservation>={}):ReceiptObservation=>({id,invoice_id:id,profit_code:"001",profit_code_set:true,products:null,quantity,unit:"кг",invoices:{supplier_id:"supplierA",invoice_date:date,created_at,status:"confirmed",math_issues:[]},...changes});
const d1="2026-12-27",d2="2026-12-28",t1=d1+"T08:00:00Z",t2=d2+"T08:00:00Z";
it("checks actual confirmation and supplier, code, unit and post-order timing; marks partial red and full green",()=>{
 const r=request(d2,t2,[item,{...item,row:2,profitCode:"002",quantity:"5"},{...item,row:3,profitCode:"",quantity:"1"}]);
 const before=receipt("before",10,d2,d2+"T07:59:59Z");
 const wrongSupplier=receipt("wrong",20,d2,d2+"T10:00:00Z");wrongSupplier.invoices.supplier_id="supplierB";
 const pending=receipt("pending",10,d2,d2+"T10:00:00Z");pending.invoices.status="pending_review";
 const wrongUnit=receipt("wrongUnit",10,d2,d2+"T10:00:00Z",{unit:"шт"});
 const first=receipt("first",4,d2,d2+"T10:00:00Z");
 const progress=receiptProgress([r],[before,wrongSupplier,pending,wrongUnit,first,first],d2);
 expect(progress[receiptLineKey("a",1)]).toEqual({ordered:"10",received:"4",remaining:"6",state:"missing"});
 expect(progress[receiptLineKey("a",2)].received).toBe("0");
 expect(progress[receiptLineKey("a",3)].state).toBe("unmatched");
 expect(receiptProgress([r],[first,receipt("second",6,d2,d2+"T12:00:00Z")],d2)["a:1"].state).toBe("received");
});
it("allocates older orders first without double counting the same invoice, including duplicate product rows",()=>{
 const old=request(d1,t1,[item]),current=request(d2,t2,[{...item,quantity:"5"},{...item,row:2,quantity:"3"}]);
 const delivery=receipt("delivery",16,d2,d2+"T10:00:00Z");
 expect(receiptProgress([current,old],[delivery],d1)["a:1"].received).toBe("10");
 const result=receiptProgress([current,old],[delivery],d2);
 expect(result["a:1"]).toEqual({ordered:"5",received:"5",remaining:"0",state:"received"});
 expect(result["a:2"]).toEqual({ordered:"3",received:"1",remaining:"2",state:"missing"});
});
it("does not accept explicit unmatched Profit codes or unresolved prices/math",()=>{
 const r=request(d2,t2,[item]);
 const wrong=receipt("wrong",20,d2,d2+"T10:00:00Z",{profit_code:null,products:{profit_code:"001"}});
 const math=receipt("math",20,d2,d2+"T10:00:00Z");math.invoices.math_issues=[{code:"mismatch"}];
 expect(receiptProgress([r],[wrong,math],d2)["a:1"].received).toBe("0");
});
