import {describe,it,expect} from "vitest";
import {collectionSchema,COLLECTION_ROWS,COLLECTION_KEYS,collectionRowsFor,collectionRowAppliesTo,collectionPermissions,collectionAmountsWithTotals,isCalculatedCollectionRow} from "@/lib/cash-collection";
const body={restaurantId:"00000000-0000-4000-8000-000000000001",reportDate:"2026-12-23",version:null,note:"",amounts:{turnover:"12 345,67",collected:"0",expenses:"-10.25"}};
describe("cash collection",()=>{
 it("preserves reference order and independent amounts",()=>{expect(COLLECTION_ROWS[0].label).toBe("виторг (к)");expect(new Set(COLLECTION_KEYS).size).toBe(COLLECTION_KEYS.length);expect(collectionSchema.parse(body).amounts).toEqual({turnover:"12345.67",collected:"0",expenses:"-10.25"});});
 it("rejects impossible dates, unknown rows and invalid numbers",()=>{for(const b of [{...body,reportDate:"2026-02-30"},{...body,amounts:{unknown:"3"}},{...body,amounts:{turnover:"5.005"}},{...body,amounts:{turnover:""}},{...body,version:0}])expect(collectionSchema.safeParse(b).success).toBe(false);});
 it("keeps blank missing fields different from explicit zero",()=>{expect(collectionSchema.parse({...body,amounts:{collected:"0"}}).amounts).toEqual({collected:"0"});});
});

describe("simplified restaurant collection",()=>{
 const happy="Happy Grill", kin="Kin Kao", kolyba="Kolyba Hause", rancho="Rancho El Gaucho";
 it("ends at collected, while preserving historical values on save",()=>{
   expect(COLLECTION_ROWS.at(-1)?.key).toBe("collected");
   expect(COLLECTION_ROWS).toHaveLength(37);
   expect(collectionSchema.parse({...body,amounts:{ab_50:"99",final_total:"42",minibar:"10"}}).amounts).toEqual({ab_50:"99",final_total:"42",minibar:"10"});
 });
 it("hides only the requested rows for each restaurant, including in combined export",()=>{
   const removed=["minibar","hotel","house_rent","sauna","nanny"];
   const keys=(id:string)=>collectionRowsFor([id]).map(r=>r.key);
   for(const id of [happy,kin])for(const key of removed)expect(keys(id)).not.toContain(key);
   for(const id of [rancho,kolyba])for(const key of removed)expect(keys(id)).toContain(key);
   expect(keys(happy)).toContain("hookah");
   for(const id of [kin,kolyba,rancho])expect(keys(id)).not.toContain("hookah");
   expect(collectionRowsFor([happy,kin]).map(r=>r.key)).not.toContain("hotel");
   expect(collectionRowsFor([happy,kin,kolyba,rancho]).map(r=>r.key)).toContain("hotel");
   expect(collectionRowAppliesTo("hotel",happy)).toBe(false);
   expect(collectionRowAppliesTo("hotel",kolyba)).toBe(true);
 });
 it("includes cork fee for all restaurants and validates independent saved amounts",()=>{
   for(const name of [happy,kin,kolyba,rancho,"Їдальня №1"])expect(collectionRowsFor([name]).find(r=>r.key==="cork_fee")?.label).toBe("Корк-фі");
   expect(collectionRowsFor([happy,kin,kolyba,rancho,"Їдальня №1"]).filter(r=>r.key==="cork_fee")).toHaveLength(1);
   expect(collectionSchema.parse({...body,amounts:{cork_fee:"1 200,50",collected:"100"}}).amounts).toEqual({cork_fee:"1200.50",collected:"100"});
   expect(collectionSchema.safeParse({...body,amounts:{cork_fee:"12.555"}}).success).toBe(false);
 });
 it("stores several independent prepayments with dates and notes",()=>{
   const entries=[{amount:"1 500,50",banquetDate:"2027-01-03",note:"  Зал 1  "},{amount:"3000",banquetDate:"2027-01-09",note:"Зал 2"}];
   expect(collectionSchema.parse({...body,banquetPrepayments:entries}).banquetPrepayments).toEqual([{amount:"1500.50",banquetDate:"2027-01-03",note:"Зал 1"},entries[1]]);
   for(const invalid of [{amount:"-1",banquetDate:"",note:""},{amount:"12.123",banquetDate:"",note:""},{amount:"400",banquetDate:"2027-02-30",note:""},{amount:"0",banquetDate:"",note:""}])expect(collectionSchema.safeParse({...body,banquetPrepayments:[invalid]}).success).toBe(false);
   expect(collectionSchema.parse(body).banquetPrepayments).toBeUndefined();
 });
});

it("gates collection independently of invoice and HR access",()=>{
 expect(collectionPermissions("owner",null)).toEqual({view:true,edit:true});
 expect(collectionPermissions("restaurant_admin",null)).toEqual({view:true,edit:true});
 expect(collectionPermissions("accountant",null)).toEqual({view:false,edit:false});
 expect(collectionPermissions("accountant",{can_edit:true})).toEqual({view:true,edit:true});
 expect(collectionPermissions("hr_editor",null)).toEqual({view:false,edit:false});
 expect(collectionPermissions("hr_editor",{can_edit:false})).toEqual({view:true,edit:false});
 expect(collectionPermissions("hr_editor",{can_edit:true})).toEqual({view:true,edit:true});
});

describe("automatic collection totals",()=>{
 const amounts={turnover:"10 000,55",service:"500.10",minibar:"100",things:"10",projector_rent:"20",music:"40",blogger:"50",taxi:"60",nanny:"70",dj:"80",broken_dishes:"90",expenses:"999",total:"123",collected:"8000",cork_fee:"15",hotel:"100",staff_menu:"500",cash_tov:"8000",bolt:"900"};
 it("subtracts exactly the requested deductions once and leaves actual cash collected unchanged",()=>{
   const result=collectionAmountsWithTotals(amounts,"Kolyba Hause");
   expect(result.expenses).toBe("999");
   expect(result.turnover_subtotal).toBe("9500.45");
   expect(result.total).toBe("8980.45");
   expect(result.collected).toBe("8000");
   expect(result.cork_fee).toBe("15");
   expect(isCalculatedCollectionRow("collected")).toBe(false);
 });
 it("ignores previously hidden minibar and nanny amounts in Happy and Kin Kao",()=>{
   for (const name of ["Happy Grill","Kin Kao"]) {
     const result=collectionAmountsWithTotals(amounts,name);
     expect(result.expenses).toBe("999");
     expect(result.total).toBe("9150.45");
     expect(result.minibar).toBe("100");
   }
   for (const name of ["Rancho El Gaucho","Їдальня №1"]) expect(collectionAmountsWithTotals(amounts,name).total).toBe("8980.45");
 });
 it("handles blank, invalid and decimal amounts without inventing a turnover",()=>{
   expect(collectionAmountsWithTotals({},"Kin Kao")).toEqual({});
   expect(collectionAmountsWithTotals({taxi:"1,20"},"Kin Kao")).toEqual({taxi:"1,20"});
   expect(collectionAmountsWithTotals({turnover:"0",service:"0.01"},"Kin Kao").total).toBe("-0.01");
   expect(collectionAmountsWithTotals({turnover:"0.30",taxi:"0.10",dj:"0.20"},"Kin Kao").total).toBe("0.00");
   expect(collectionAmountsWithTotals({turnover:"10",taxi:"bad",total:"20"},"Kin Kao").total).toBeUndefined();
   expect(collectionAmountsWithTotals({turnover:"100",expenses:"50"},"Kin Kao").total).toBe("100.00");
 });
});

it("calculates the upper subtotal from turnover minus only service for all five restaurants",()=>{
 const names=["Happy Grill","Kin Kao","Kolyba Hause","Rancho El Gaucho","Їдальня №1"];
 for(const name of names){
   const rows=collectionRowsFor([name]);
   expect(rows.slice(0,3).map(r=>r.key)).toEqual(["turnover","service","turnover_subtotal"]);
   expect(rows[2].label).toBe("Всього");
   const result=collectionAmountsWithTotals({turnover:"10000",service:"1000",taxi:"100",turnover_subtotal:"123"},name);
   expect(result.turnover_subtotal).toBe("9000.00");
   expect(result.total).toBe("8900.00");
   expect(result.expenses).toBeUndefined();
 }
 expect(isCalculatedCollectionRow("turnover_subtotal")).toBe(true);
 expect(collectionAmountsWithTotals({turnover:"10,99",service:"0,01",taxi:"bad"},"Kin Kao").turnover_subtotal).toBe("10.98");
 expect(collectionAmountsWithTotals({turnover:"10",service:"bad"},"Kin Kao").turnover_subtotal).toBeUndefined();
 expect(collectionAmountsWithTotals({service:"10"},"Kin Kao").turnover_subtotal).toBeUndefined();
 expect(collectionAmountsWithTotals({turnover:"10"},"Kin Kao").turnover_subtotal).toBe("10.00");
});

it("keeps bottom expenses manual and independent of both totals",()=>{
 const result=collectionAmountsWithTotals({turnover:"13200",service:"200",taxi:"100",expenses:"4321.23"},"Kin Kao");
 expect(result.turnover_subtotal).toBe("13000.00");
 expect(result.total).toBe("12900.00");
 expect(result.expenses).toBe("4321.23");
 expect(isCalculatedCollectionRow("expenses")).toBe(false);
});
