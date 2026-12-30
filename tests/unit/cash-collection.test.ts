import {describe,it,expect} from "vitest";
import {accountingCollectionTotal,accountingReportSchema,ACCOUNTING_VENUE,ACCOUNTING_ROWS,collectionSchema,CANTEEN_ROWS,CANTEEN_DEDUCTIONS,CANTEEN_EXPENSE_KEYS,CANTEEN_TURNOVER_ROWS,COLLECTION_ROWS,COLLECTION_KEYS,COLLECTION_DEDUCTIONS,collectionRowsFor,collectionBlockHeading,COLLECTION_BLOCKS,collectionRowAppliesTo,collectionPermissions,collectionAmountsWithTotals,collectionAmountsForDisplay,EXTRA_EXPENSE_KEYS,banquetReportRows, BANQUET_LABELS,isCalculatedCollectionRow} from "@/lib/cash-collection";
const body={restaurantId:"00000000-0000-4000-8000-000000000001",reportDate:"2026-12-23",version:null,note:"",amounts:{turnover:"12 345,67",collected:"0",expenses:"-10.25"}};
describe("cash collection",()=>{
 it("preserves reference order and independent amounts",()=>{expect(COLLECTION_ROWS[0].label).toBe("Виторг");expect(new Set(COLLECTION_KEYS).size).toBe(COLLECTION_KEYS.length);expect(collectionSchema.parse(body).amounts).toEqual({turnover:"12345.67",collected:"0",expenses:"-10.25"});});
 it("rejects impossible dates, unknown rows and invalid numbers",()=>{for(const b of [{...body,reportDate:"2026-02-30"},{...body,amounts:{unknown:"3"}},{...body,amounts:{turnover:"5.005"}},{...body,amounts:{turnover:""}},{...body,version:0}])expect(collectionSchema.safeParse(b).success).toBe(false);});
 it("keeps blank missing fields different from explicit zero",()=>{expect(collectionSchema.parse({...body,amounts:{collected:"0"}}).amounts).toEqual({collected:"0"});});
});

describe("simplified restaurant collection",()=>{
 const happy="Happy Grill", kin="Kin Kao", kolyba="Kolyba Hause", rancho="Rancho El Gaucho";
 it("ends at manually recorded cash handed over, while preserving historical values on save",()=>{
   expect(COLLECTION_ROWS.at(-1)?.key).toBe("cash_handed_over");
   expect(COLLECTION_ROWS).toHaveLength(47);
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
   for(const name of [happy,kin,kolyba,rancho])expect(collectionRowsFor([name]).find(r=>r.key==="cork_fee")?.label).toBe("Корк-фі");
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
 expect(collectionPermissions("collection_editor",null)).toEqual({view:false,edit:false});
 expect(collectionPermissions("collection_editor",{can_edit:false})).toEqual({view:true,edit:false});
 expect(collectionPermissions("collection_editor",{can_edit:true})).toEqual({view:true,edit:true});
 expect(collectionPermissions("hr_editor",null)).toEqual({view:false,edit:false});
 expect(collectionPermissions("hr_editor",{can_edit:false})).toEqual({view:true,edit:false});
 expect(collectionPermissions("hr_editor",{can_edit:true})).toEqual({view:true,edit:true});
});

describe("automatic collection totals",()=>{
 const deductions=["cash_tov","cash_fop","card_tov","card_fop","vlad_office","mono_tov","mono_fop","bank_tov","bank_fop","bolt","glovo","nanny","gardener","freelance_worker","freelance_waiter","music","taxi","purchase","household_purchase","blogger","dj","hookah"];
 const independent=["mono_tov_hall2","mono_fop_hall2","minibar","cork_fee","staff_menu","hotel","house_rent","generator_rent","things","zoo_extra","used_oil","projector_rent","sauna","broken_dishes","expenses","cash_issued_yb"];
 const amounts={turnover:"10 000,55",service:"500.10",...Object.fromEntries(deductions.map(k=>[k,"10"])),...Object.fromEntries(independent.map(k=>[k,"999"])),total:"123"};
 it("subtracts exactly the approved payment and expense rows after service, once",()=>{
   expect([...COLLECTION_DEDUCTIONS]).toEqual([...deductions,...EXTRA_EXPENSE_KEYS]);
   const result=collectionAmountsWithTotals(amounts,"Kolyba Hause");
   expect(result.turnover_subtotal).toBe("9500.45");
   expect(result.total).toBe("9300.45");
   for(const key of independent)expect(result[key]).toBe("999");
   expect(isCalculatedCollectionRow("collected")).toBe(true);
   expect(result.collected).toBe("9300.45");
 });
 it("excludes hidden nanny and hookah amounts, preserving the existing restrictions",()=>{
   for (const name of ["Happy Grill","Kin Kao"]) {
     const result=collectionAmountsWithTotals(amounts,name);
     expect(result.total).toBe(name==="Happy Grill"?"9300.45":"9310.45");
     expect(result.nanny).toBe("10");
     expect(result.minibar).toBe("999");
   }
   expect(collectionAmountsWithTotals(amounts,"Rancho El Gaucho").total).toBe("9300.45");
   expect(collectionAmountsWithTotals(amounts,"Їдальня №1").total).toBe("999.00");
 });
 it("accepts newly added amounts in every restaurant without pre-filling anything",()=>{
   const keys=["gardener","freelance_worker","freelance_waiter","purchase","household_purchase"];
   for(const name of ["Happy Grill","Kin Kao","Kolyba Hause","Rancho El Gaucho"]) {
     expect(keys.every(k=>collectionRowsFor([name]).some(r=>r.key===k))).toBe(true);
     expect(collectionRowsFor([name]).map(r=>r.key)).not.toContain("mono_tov_hall2");
     expect(collectionRowsFor([name]).map(r=>r.key)).not.toContain("mono_fop_hall2");
     expect(collectionAmountsWithTotals({},name)).toEqual({});
   }
   const newAmounts=Object.fromEntries(keys.map(k=>[k,"10"]));
   expect(collectionSchema.parse({...body,amounts:newAmounts}).amounts).toEqual(newAmounts);
   expect(collectionSchema.parse({...body,amounts:{mono_tov_hall2:"10",mono_fop_hall2:"20"}}).amounts).toEqual({mono_tov_hall2:"10",mono_fop_hall2:"20"});
 });
 it("handles blanks, invalid and decimal amounts without inventing a turnover",()=>{
   expect(collectionAmountsWithTotals({},"Kin Kao")).toEqual({});
   expect(collectionAmountsWithTotals({taxi:"1,20"},"Kin Kao")).toEqual({taxi:"1,20"});
   expect(collectionAmountsWithTotals({turnover:"0",service:"0.01"},"Kin Kao").total).toBe("-0.01");
   expect(collectionAmountsWithTotals({turnover:"0.30",taxi:"0.10",music:"0.20"},"Kin Kao").total).toBe("0.00");
   expect(collectionAmountsWithTotals({turnover:"10",taxi:"bad",total:"20"},"Kin Kao").total).toBeUndefined();
   expect(collectionAmountsWithTotals({turnover:"10",service:"bad",total:"20"},"Kin Kao").total).toBeUndefined();
   expect(collectionAmountsWithTotals({turnover:"100",expenses:"50"},"Kin Kao").total).toBe("100.00");
 });
});

it("calculates the upper subtotal from turnover minus only service for the four standard restaurants",()=>{
 const names=["Happy Grill","Kin Kao","Kolyba Hause","Rancho El Gaucho"];
 for(const name of names){
   const rows=collectionRowsFor([name]);
   expect(rows.slice(0,5).map(r=>r.key)).toEqual(["turnover","channel_subtotal","turnover_without_banquets","service","turnover_subtotal"]);
   expect(rows[4].label).toBe("Всього");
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

it("keeps legacy expenses in storage but excludes them from both totals",()=>{
 const result=collectionAmountsWithTotals({turnover:"13200",service:"200",taxi:"100",expenses:"4321.23"},"Kin Kao");
 expect(result.turnover_subtotal).toBe("13000.00");
 expect(result.total).toBe("12900.00");
 expect(result.expenses).toBe("4321.23");
 expect(result.collected).toBe("12900.00");
 expect(isCalculatedCollectionRow("expenses")).toBe(false);
});


it("places the five remaining restaurant blocks in order while preserving restaurant-specific rows",()=>{
  const payments=["card_tov","card_fop","mono_tov","mono_fop","bank_tov","bank_fop","cash_tov","cash_fop","bolt","glovo"];
  for(const name of ["Happy Grill","Kin Kao","Kolyba Hause","Rancho El Gaucho"]){
    const rows=collectionRowsFor([name]).map(r=>r.key);
    expect(rows.slice(0,5)).toEqual(["turnover","channel_subtotal","turnover_without_banquets","service","turnover_subtotal"]);
    expect(rows[5]).toBe(["Happy Grill","Kin Kao"].includes(name)?"staff_menu":"minibar");
    expect(rows.slice(rows.indexOf("card_tov"),rows.indexOf("music"))).toEqual(payments);
    expect(rows.slice(rows.indexOf("music"))).toEqual(["music","dj","blogger",...(["Happy Grill","Kin Kao"].includes(name)?[]:["nanny"]),"taxi","gardener","freelance_worker","freelance_waiter","purchase","household_purchase",...(name==="Happy Grill"?["hookah"]:[]),...EXTRA_EXPENSE_KEYS,"block4_subtotal","total","collected","cash_handed_over"]);
    expect(rows.map(k=>collectionBlockHeading(k,[name])).filter(Boolean)).toEqual(COLLECTION_BLOCKS.map(b=>b.title));
  }
  expect(collectionRowsFor(["Їдальня №1"]).every(row=>!collectionBlockHeading(row.key,["Їдальня №1"]))).toBe(true);
});

it("deducts blogger, DJ and hookah exactly once where applicable, leaving other amounts unchanged",()=>{
 const amounts={turnover:"13200",service:"200",blogger:"250,50",dj:"100",hookah:"400",taxi:"50",expenses:"1000",collected:"12000",cork_fee:"150"};
 for (const name of ["Happy Grill","Kin Kao","Kolyba Hause","Rancho El Gaucho"]) {
   const result=collectionAmountsWithTotals(amounts,name);
   expect(result.turnover_subtotal).toBe("13000.00");
   expect(result.total).toBe(name==="Happy Grill"?"12199.50":"12599.50");
   expect(result.expenses).toBe("1000");
   expect(result.collected).toBe(name==="Happy Grill"?"12199.50":"12599.50");
   expect(result.cork_fee).toBe("150");
   expect(collectionAmountsWithTotals(result,name)).toEqual(result);
 }
 expect(collectionAmountsWithTotals({turnover:"100",hookah:"bad"},"Kin Kao").total).toBe("100.00");
 expect(collectionAmountsWithTotals({turnover:"100",hookah:"bad"},"Happy Grill").total).toBeUndefined();
 expect(collectionAmountsWithTotals({turnover:"100",blogger:"",dj:"",hookah:""},"Happy Grill").total).toBe("100.00");
});

it("derives collected without legacy expenses or mutating historical inputs",()=>{
 const historical={turnover:"100.10",expenses:"2,05",collected:"777"};
 expect(collectionAmountsWithTotals(historical,"Kin Kao").collected).toBe("100.10");
 expect(historical.collected).toBe("777");
 expect(collectionAmountsWithTotals({turnover:"100",expenses:"bad",collected:"777"},"Kin Kao")).toMatchObject({total:"100.00"});
 expect(collectionAmountsWithTotals({turnover:"100",expenses:"bad",collected:"777"},"Kin Kao").collected).toBe("100.00");
 expect(collectionAmountsWithTotals({turnover:"100",expenses:""},"Kin Kao").collected).toBe("100.00");
 expect(collectionAmountsWithTotals({collected:"777"},"Kin Kao").collected).toBeUndefined();
});

it("preserves the historical cash issued to ЮБ key but hides and no longer deducts it",()=>{
 const amounts={turnover:"100",cash_issued_yb:"99"};
 expect(collectionSchema.parse({...body,amounts}).amounts).toEqual(amounts);
 for (const restaurant of ["Happy Grill","Kin Kao","Kolyba Hause","Rancho El Gaucho"]) {
 expect(collectionRowsFor([restaurant]).map(r=>r.key)).not.toContain("cash_issued_yb");
 expect(collectionAmountsWithTotals(amounts,restaurant)).toMatchObject({cash_issued_yb:"99",total:"100.00",collected:"100.00"});
 }
});


it("shows Влад офіс only in the canteen, and preserves its recorded amount",()=>{
 const canteen=collectionRowsFor(["Їдальня №1"]);
 expect(canteen.find(r=>r.key==="vlad_office")?.label).toBe("Влад офіс");
 for(const restaurant of ["Happy Grill","Kin Kao","Kolyba Hause","Rancho El Gaucho"])expect(collectionRowAppliesTo("vlad_office",restaurant)).toBe(false);
 expect(collectionRowsFor(["Happy Grill","Їдальня №1"]).some(r=>r.key==="vlad_office")).toBe(true);
 expect(collectionSchema.parse({...body,amounts:{vlad_office:"100,50"}}).amounts).toEqual({vlad_office:"100.50"});
});


it("deducts Влад офіс once only in the canteen and preserves other restaurant totals",()=>{
 const input={turnover:"1000",service:"100",card_fop:"50",vlad_office:"123.45",expenses:"10"};
 expect(collectionAmountsWithTotals(input,"Їдальня №1")).toMatchObject({turnover:"123.45",total:"0.00",vlad_office:"123.45"});
 for(const restaurant of ["Happy Grill","Kin Kao","Kolyba Hause","Rancho El Gaucho"])expect(collectionAmountsWithTotals(input,restaurant)).toMatchObject({total:"850.00",collected:"850.00"});
 expect(collectionAmountsWithTotals({turnover:"1000"},"Їдальня №1").total).toBeUndefined();
});

it("uses precisely the canteen rows and its own automatic total",()=>{
 const name="Їдальня №1";
 expect(collectionRowsFor([name])).toEqual([...CANTEEN_ROWS]);
 expect(CANTEEN_ROWS.map(row=>row.label)).toEqual(["Выторг","Наличные касса 1","Наличные касса 2","К/К касса 1","К/К касса 2","Масло","Влад офіс","Глово Б/н","Болт Б/н","закупка кухня","закупка В.Є.","фриланс персонал","канцтовары","заправка картриджа","закупка хозтовары","Утро счётчик кухня","Вечер счётчик кухня","Утро счётчик коридор","Вечер счётчик коридор","Всього"]);
 expect(CANTEEN_DEDUCTIONS).toEqual(["canteen_card_1","canteen_card_2","vlad_office","glovo","bolt",...CANTEEN_EXPENSE_KEYS]);
 const input={turnover:"10000",canteen_cash_1:"2000",canteen_cash_2:"500",canteen_card_1:"1500.10",canteen_card_2:"1000",used_oil:"100",vlad_office:"300",glovo:"400",bolt:"200",canteen_kitchen_morning:"25",canteen_kitchen_evening:"30",canteen_corridor_morning:"50",canteen_corridor_evening:"70",total:"999"};
 expect(collectionAmountsWithTotals(input,name)).toEqual({...input,turnover:"6000.10",total:"2600.00"});
 expect(collectionAmountsWithTotals({...input,service:"100",expenses:"200",taxi:"300",collected:"1"},name)).toMatchObject({turnover:"6000.10",total:"2600.00",service:"100",expenses:"200"});
 expect(collectionAmountsWithTotals({},name)).toEqual({});
 expect(collectionAmountsWithTotals({turnover:"100",canteen_card_1:"bad"},name).total).toBeUndefined();
 expect(collectionSchema.parse({...body,amounts:input}).amounts).toEqual(input);
 for(const n of ["Happy Grill","Kin Kao","Kolyba Hause","Rancho El Gaucho"]){
  expect(collectionRowAppliesTo("canteen_kitchen_morning",n)).toBe(false);
  expect(collectionAmountsWithTotals({turnover:"100",canteen_card_1:"50",canteen_kitchen_morning:"100"},n).total).toBe("100.00");
 }
});

it("derives canteen turnover only from eight amounts, stays blank before entry, and leaves meters out",()=>{
 const name="Їдальня №1";
 expect(CANTEEN_TURNOVER_ROWS).toEqual(["canteen_cash_1","canteen_cash_2","canteen_card_1","canteen_card_2","used_oil","vlad_office","glovo","bolt"]);
 expect(isCalculatedCollectionRow("turnover",name)).toBe(true);
 expect(isCalculatedCollectionRow("turnover","Happy Grill")).toBe(false);
 expect(collectionAmountsWithTotals({turnover:"999",canteen_kitchen_morning:"123"},name)).toEqual({canteen_kitchen_morning:"123"});
 expect(collectionAmountsWithTotals({canteen_cash_1:"0"},name)).toEqual({canteen_cash_1:"0",turnover:"0.00",total:"0.00"});
 const input={canteen_cash_1:"12,34",canteen_cash_2:"0.06",canteen_card_1:"7.10",canteen_card_2:"0.25",used_oil:"1",vlad_office:"2",glovo:"3",bolt:"4",canteen_corridor_evening:"999",turnover:"9999"};
 const result=collectionAmountsWithTotals(input,name);
 expect(result).toEqual({...input,turnover:"29.75",total:"13.40"});
 expect(collectionAmountsWithTotals(result,name)).toEqual(result);
 expect(collectionAmountsWithTotals({...input,used_oil:"bad"},name).turnover).toBeUndefined();
 expect(input.turnover).toBe("9999");
});

it("deducts exactly six independent canteen expenses without altering turnover, meter readings or other restaurants",()=>{
 const name="Їдальня №1";
 const amounts={canteen_cash_1:"500",canteen_cash_2:"100",canteen_card_1:"200",canteen_card_2:"50",used_oil:"60",vlad_office:"20",glovo:"10",bolt:"5",canteen_purchase_kitchen:"10.50",canteen_purchase_ve:"20",canteen_freelance_staff:"30",canteen_stationery:"40",canteen_cartridge_refill:"50",canteen_household_purchase:"60",canteen_corridor_evening:"123"};
 const result=collectionAmountsWithTotals(amounts,name);
 expect(result).toEqual({...amounts,turnover:"945.00",total:"449.50"});
 expect(collectionAmountsWithTotals({...amounts,canteen_stationery:"bad"},name)).toMatchObject({turnover:"945.00"});
 expect(collectionAmountsWithTotals({...amounts,canteen_stationery:"bad"},name).total).toBeUndefined();
 for(const key of CANTEEN_EXPENSE_KEYS){
  expect(collectionRowAppliesTo(key,name)).toBe(true);
  for(const other of ["Happy Grill","Kin Kao","Kolyba Hause","Rancho El Gaucho"])expect(collectionRowAppliesTo(key,other)).toBe(false);
 }
 expect(collectionSchema.safeParse({...body,amounts}).success).toBe(true);
});

it("sums only applicable block 4 expenses for display, not for storage or a second deduction",()=>{
  const input={turnover:"1000",service:"100",card_tov:"100",music:"20.50",dj:"30",blogger:"5",nanny:"10",hookah:"40",taxi:"1,25",expenses:"50",minibar:"100"};
  for (const [name,expected] of [["Happy Grill","96.75"],["Kin Kao","56.75"],["Kolyba Hause","66.75"],["Rancho El Gaucho","66.75"]]) {
    const display=collectionAmountsForDisplay(input,name);
    const {block4_subtotal,turnover_without_banquets,...rest}=display;
    expect(turnover_without_banquets).toBe("1000.00");
    expect(block4_subtotal).toBe(expected);
    expect(rest).toEqual(collectionAmountsWithTotals(input,name));
    expect(collectionRowsFor([name]).map(row=>row.key).indexOf("block4_subtotal")+1).toBe(collectionRowsFor([name]).map(row=>row.key).indexOf("total"));
  }
  expect(isCalculatedCollectionRow("block4_subtotal")).toBe(true);
  expect(COLLECTION_KEYS).not.toContain("block4_subtotal");
  expect(collectionSchema.safeParse({...body,amounts:{block4_subtotal:"99"}}).success).toBe(false);
  expect(collectionAmountsForDisplay({},"Kin Kao").block4_subtotal).toBeUndefined();
  expect(collectionAmountsForDisplay({taxi:"0"},"Kin Kao").block4_subtotal).toBe("0.00");
  expect(collectionAmountsForDisplay({taxi:"bad",music:"10"},"Kin Kao").block4_subtotal).toBeUndefined();
  expect(collectionAmountsForDisplay(input,"Їдальня №1")).toEqual(collectionAmountsWithTotals(input,"Їдальня №1"));
});

it("groups four banquet categories without changing legacy records or collection totals",()=>{
 const legacy={amount:"20",banquetDate:"2027-01-01",note:"old"};
 const typed={kind:"cash" as const,amount:"40",banquetDate:"2026-12-30",note:"cash"};
 const entries=[legacy,typed];
 expect(collectionSchema.parse({...body,banquetPrepayments:entries}).banquetPrepayments).toEqual(entries);
 expect(collectionSchema.safeParse({...body,banquetPrepayments:[{...typed,kind:"invalid"}]}).success).toBe(false);
 const rows=banquetReportRows([entries,[]],"2026-12-30");
 expect(rows.map(row=>row.label)).toEqual([BANQUET_LABELS.future,BANQUET_LABELS.current,BANQUET_LABELS.cash,BANQUET_LABELS.card_mono]);
 expect(rows[0].entries[0]).toEqual(legacy);
 expect(rows[2].entries[0]).toEqual(typed);
 expect(rows[1].entries[0]).toBeUndefined();
 expect(banquetReportRows([[{...legacy,banquetDate:""}]],"2026-12-30").at(-1)?.label).toBe(BANQUET_LABELS.legacy);
});

it("preserves actual cash handed over as an independent manual amount",()=>{
  const amounts={turnover:"1000",service:"100",taxi:"50",expenses:"20",cash_handed_over:"700,50"};
  const result=collectionAmountsWithTotals(amounts,"Happy Grill");
  expect(result).toMatchObject({total:"850.00",collected:"850.00",cash_handed_over:"700,50"});
  expect(collectionSchema.parse({...body,amounts}).amounts.cash_handed_over).toBe("700.50");
  expect(isCalculatedCollectionRow("cash_handed_over")).toBe(false);
  expect(collectionAmountsForDisplay({},"Kin Kao").cash_handed_over).toBeUndefined();
  expect(collectionRowsFor(["Їдальня №1"]).map(r=>r.key)).not.toContain("cash_handed_over");
  expect(collectionRowsFor(["Happy Grill"]).slice(-2).map(r=>r.label)).toEqual(["Итого","Здана готівка в інкасацію"]);
});

it("four optional expenses and comments are separately saved, summed once and excluded from the canteen",()=>{
 const input={turnover:"1000",service:"100",taxi:"10",extra_expense_1:"10.25",extra_expense_2:"20",extra_expense_3:"30",extra_expense_4:"40",expenses:"50"};
 const comments={extra_expense_1:"  Транспорт  ",extra_expense_4:"Ремонт"};
 const parsed=collectionSchema.parse({...body,amounts:input,expenseComments:comments});
 expect(parsed.expenseComments).toEqual({extra_expense_1:"Транспорт",extra_expense_4:"Ремонт"});
 for(const name of ["Happy Grill","Kin Kao","Kolyba Hause","Rancho El Gaucho"]){
   expect(collectionAmountsForDisplay(input,name)).toMatchObject({block4_subtotal:"110.25",total:"789.75",collected:"789.75"});
   const keys=collectionRowsFor([name]).map(r=>r.key);
   expect(keys.slice(keys.indexOf("block4_subtotal")-4,keys.indexOf("block4_subtotal"))).toEqual(EXTRA_EXPENSE_KEYS);
 }
 expect(collectionRowsFor(["Їдальня №1"]).some(r=>EXTRA_EXPENSE_KEYS.some(k=>k===r.key))).toBe(false);
 expect(collectionSchema.safeParse({...body,expenseComments:{unknown:"x"}}).success).toBe(false);
 expect(collectionSchema.safeParse({...body,expenseComments:{extra_expense_1:"x".repeat(501)}}).success).toBe(false);
 expect(collectionAmountsForDisplay({},"Happy Grill").block4_subtotal).toBeUndefined();
});

it("deducts only future prepayments, cash banquets and card/MONO banquets, once and before service",()=>{
 const entries=[{kind:"future" as const,amount:"100.50",banquetDate:"2027-01-01",note:""},{kind:"current" as const,amount:"200",banquetDate:"2026-12-30",note:""},{kind:"cash" as const,amount:"300",banquetDate:"2026-12-30",note:""},{kind:"card_mono" as const,amount:"400",banquetDate:"2026-12-30",note:""},{kind:"future" as const,amount:"9.50",banquetDate:"2027-02-01",note:""}];
 const input={turnover:"2000",service:"100",taxi:"40",expenses:"50",cash_handed_over:"100"};
 for(const name of ["Happy Grill","Kin Kao","Kolyba Hause","Rancho El Gaucho"]){
   const result=collectionAmountsForDisplay(input,name,entries,"2026-12-30");
   expect(result).toMatchObject({turnover_without_banquets:"1190.00",turnover_subtotal:"1090.00",total:"1050.00",collected:"1050.00",expenses:"50",cash_handed_over:"100"});
   expect(collectionAmountsWithTotals(input,name,entries,"2026-12-30")).not.toHaveProperty("turnover_without_banquets");
   expect(collectionRowsFor([name]).map(r=>r.key)).not.toContain("expenses");
 }
 expect(collectionAmountsForDisplay({turnover:"100.00"},"Happy Grill",[{amount:"20",banquetDate:"2027-01-02",note:""}],"2026-12-30").turnover_without_banquets).toBe("80.00");
 expect(collectionAmountsForDisplay({turnover:"100.00"},"Happy Grill",[{amount:"20",banquetDate:"",note:""}],"2026-12-30").turnover_without_banquets).toBe("100.00");
 expect(collectionAmountsForDisplay({canteen_cash_1:"100"},"Їдальня №1",entries,"2026-12-30")).toMatchObject({turnover:"100.00",total:"100.00"});
 expect(collectionAmountsForDisplay({},"Happy Grill",entries,"2026-12-30").turnover_without_banquets).toBeUndefined();
 expect(collectionSchema.safeParse({...body,amounts:{turnover_without_banquets:"1"}}).success).toBe(false);
});

it("keeps ten independent accounting rows and no restaurant totals",()=>{
 const rows=collectionRowsFor([ACCOUNTING_VENUE.name]);expect(rows).toHaveLength(11);
 expect(ACCOUNTING_ROWS).toHaveLength(10);
 expect(accountingCollectionTotal({accounting_entry_1:"10.20",accounting_entry_10:"2,30"})).toBe("12.50");
 expect(accountingCollectionTotal({})).toBeUndefined();
 expect(collectionRowsFor(["Happy Grill"])).not.toContainEqual(ACCOUNTING_ROWS[0]);
 expect(collectionRowAppliesTo("turnover",ACCOUNTING_VENUE.name)).toBe(false);
 expect(collectionRowAppliesTo("accounting_entry_1","Happy Grill")).toBe(false);
 expect(accountingReportSchema.safeParse({reportDate:"2026-12-30",version:null,amounts:{accounting_entry_11:"1"},comments:{}}).success).toBe(false);
 expect(collectionSchema.safeParse({...body,amounts:{accounting_entry_1:"1"}}).success).toBe(false);
});
