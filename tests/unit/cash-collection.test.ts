import {describe,it,expect} from "vitest";
import {collectionSchema,COLLECTION_ROWS,COLLECTION_KEYS,collectionRowsFor,collectionRowAppliesTo,collectionPermissions} from "@/lib/cash-collection";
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
 expect(collectionPermissions("hr_editor",{can_edit:true})).toEqual({view:true,edit:false});
});
