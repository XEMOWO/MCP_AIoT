// Value snapshot: stable across SQL bucket regrouping, window moves and redraws.
export function chartSnapshot(point,metric,source,unit){
 if(!point||!Number.isFinite(point.t)||!Number.isFinite(point.value))return null
 return Object.freeze({...point,id:`${source}|${metric}|${point.t}`,metric,source,unit,quality:'真实采样区间均值；缺口未补齐'})
}
