import type { ProfitEntry } from "./profit-match";

type Field={value:string|null;confidence:number}|undefined;
export const readPrintedCode=(field:Field)=> {
 const value=field?.value?.trim()??"";
 return field&&field.confidence>=0.85&&value.length>0&&value.length<=100&&!/[\x00-\x1f\x7f]/.test(value)?value:null;
};

export function verifiedSupplierArticles(rows:{article_number:string|null;profit_code:string|null;profit_code_set:boolean}[],catalogue:readonly ProfitEntry[]) {
 const codes=new Set(catalogue.map(row=>row.code));
 const grouped=new Map<string,Set<string>>();
 for(const row of rows){
  if(!row.article_number||!row.profit_code_set||!row.profit_code||!codes.has(row.profit_code))continue;
  const key=row.article_number.trim(),values=grouped.get(key)??new Set<string>();values.add(row.profit_code);grouped.set(key,values);
 }
 return new Map([...grouped].flatMap(([article,values])=>values.size===1?[[article,[...values][0]] as const]:[]));
}

/** Printed explicit Profit codes and verified supplier articles are stronger than name fuzzy matching.
 * An arbitrary printed article that happens to be a Profit code is only a review choice. */
export function codeEvidence(catalogue:ReadonlyMap<string,ProfitEntry>,explicit:string|null|undefined,article:string|null|undefined,matchedArticle:string|null|undefined) {
 const printed=explicit?catalogue.get(explicit):undefined;
 const known=matchedArticle?catalogue.get(matchedArticle):undefined;
 const candidate=article?catalogue.get(article):undefined;
 const conflict=!!printed&&!!known&&printed.code!==known.code;
 const auto=conflict?null:printed??known??null;
 const choices=[printed,known,candidate].filter((x):x is ProfitEntry=>!!x);
 return {auto,conflict,choices:[...new Map(choices.map(v=>[v.code,v])).values()]};
}
