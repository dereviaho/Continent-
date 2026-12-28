import Decimal from "decimal.js";
import { parseDecimal } from "./money";
import { normalizeUnit } from "./normalize";

type Value=string|number|null|undefined;
export function litresPerPackage(size:Value,unit:Value) {
 const n=parseDecimal(size),u=typeof unit==="string"?normalizeUnit(unit):"";
 if(!n?.gt(0))return null;
 return u==="л"?n:u==="мл"?n.div(1000):null;
}
export function isCountUnit(unit:string) {return ["шт","пл"].includes(normalizeUnit(unit));}
/** Derive a price from the confirmed monetary line amount, never change the line total. */
export function priceForExactLine(quantity:Value,total:Value):string|null {
 const q=parseDecimal(quantity),amount=parseDecimal(total);
 if(!q?.gt(0)||!amount?.gte(0))return null;
 const price=amount.div(q).toDecimalPlaces(4,Decimal.ROUND_HALF_UP);
 return q.times(price).toDecimalPlaces(2,Decimal.ROUND_HALF_UP).eq(amount)?price.toFixed():null;
}
export function countToLitres(quantity:Value,packageSize:Value,packageUnit:Value,lineTotal:Value) {
 const q=parseDecimal(quantity),pack=litresPerPackage(packageSize,packageUnit);
 if(!q?.gt(0)||!pack)return null;
 const newQty=q.times(pack);
 if(newQty.decimalPlaces()>3)return null;
 const price=priceForExactLine(newQty.toFixed(),lineTotal);
 return price===null?null:{quantity:newQty.toFixed(),unit_price:price,unit:"л"};
}
