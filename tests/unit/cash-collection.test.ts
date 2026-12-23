import {describe,it,expect} from "vitest";
import {collectionSchema,COLLECTION_ROWS,COLLECTION_KEYS} from "@/lib/cash-collection";
const body={restaurantId:"00000000-0000-4000-8000-000000000001",reportDate:"2026-12-23",version:null,note:"",amounts:{turnover:"12 345,67",collected:"0",expenses:"-10.25"}};
describe("cash collection",()=>{
 it("preserves reference order and independent amounts",()=>{expect(COLLECTION_ROWS[0].label).toBe("виторг (к)");expect(new Set(COLLECTION_KEYS).size).toBe(COLLECTION_KEYS.length);expect(collectionSchema.parse(body).amounts).toEqual({turnover:"12345.67",collected:"0",expenses:"-10.25"});});
 it("rejects impossible dates, unknown rows and invalid numbers",()=>{for(const b of [{...body,reportDate:"2026-02-30"},{...body,amounts:{unknown:"3"}},{...body,amounts:{turnover:"5.005"}},{...body,amounts:{turnover:""}},{...body,version:0}])expect(collectionSchema.safeParse(b).success).toBe(false);});
 it("keeps blank missing fields different from explicit zero",()=>{expect(collectionSchema.parse({...body,amounts:{collected:"0"}}).amounts).toEqual({collected:"0"});});
});
