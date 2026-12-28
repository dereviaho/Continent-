import {expect,it} from "vitest";
import {countToLitres,priceForExactLine,litresPerPackage} from "@/lib/invoice-volume";
import {codeEvidence,readPrintedCode,verifiedSupplierArticles} from "@/lib/invoice-code-evidence";
const cat=[{code:"00123",name:"КУРКА"},{code:"123",name:"Інший товар"}];
const map=new Map(cat.map(x=>[x.code,x]));
it("converts bottle counts with explicit package size and keeps original monetary amount",()=>{
 expect(countToLitres("3","453","мл","900")).toEqual({quantity:"1.359",unit_price:"662.2517",unit:"л"});
 expect(countToLitres("3",null,null,"900")).toBeNull();
 expect(countToLitres("3","453","г","900")).toBeNull();
 expect(priceForExactLine("2.25","900")).toBe("400");
 expect(litresPerPackage("0,75","л")?.toFixed()).toBe("0.75");
});
it("preserves leading zeroes, requires evidence and doesn't confuse generic article with Profit code",()=>{
 expect(readPrintedCode({value:"00123",confidence:.96})).toBe("00123");
 expect(readPrintedCode({value:"00123",confidence:.5})).toBeNull();
 expect(codeEvidence(map,"00123",null,null).auto?.code).toBe("00123");
 expect(codeEvidence(map,null,"00123",null)).toMatchObject({auto:null,choices:[cat[0]]});
 expect(codeEvidence(map,"00123","a","123").conflict).toBe(true);
 expect(codeEvidence(map,null,"a","123").auto?.code).toBe("123");
});
it("learns only unique confirmed same-supplier article mappings, never guesses a conflicting code",()=>{
 const rows=[{article_number:"A",profit_code:"00123",profit_code_set:true},{article_number:"B",profit_code:"00123",profit_code_set:true},{article_number:"B",profit_code:"123",profit_code_set:true},{article_number:"C",profit_code:"123",profit_code_set:false}];
 expect([...verifiedSupplierArticles(rows,cat)]).toEqual([["A","00123"]]);
});
