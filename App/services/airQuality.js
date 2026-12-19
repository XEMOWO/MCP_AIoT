// Project-defined live reference levels, NOT AQI or a GB compliance verdict.
export const qualityLimits=Object.freeze({pm25:[15,35,50],pm10:[30,60,100],ch2o:[20,50,80],tvoc:[150,350,600],eco2:[600,800,1000]})
export function evaluateAirQuality({values={},updatedAt={},online=false,connected=false,now=Date.now(),freshness=15000}={}){
 const fresh=key=>typeof values[key]==='number'&&Number.isFinite(values[key])&&values[key]>=0&&values[key]<=(key==='eco2'?100000:1000000)&&Number.isFinite(Date.parse(updatedAt[key]))&&now-Date.parse(updatedAt[key])>=0&&now-Date.parse(updatedAt[key])<=freshness
 if(!online||!connected||!Object.keys(qualityLimits).some(fresh))return {level:null,label:'暂无有效数据',key:'unavailable'}
 const level=Math.max(...Object.entries(qualityLimits).filter(([key])=>fresh(key)).map(([key,limits])=>{const i=limits.findIndex(limit=>values[key]<=limit);return i<0?3:i}))
 return {level,label:['优秀','正常','中等','一般'][level],key:['excellent','normal','medium','fair'][level]}
}
// Withdraw unavailable data immediately. Worsening is immediate; only a stable
// improvement waits two seconds, so debounce cannot conceal a new high value.
export function createQualityStabilizer(delay=2000){let shown={level:null,label:'暂无有效数据',key:'unavailable'},pending=null,since=0;return (candidate,now)=>{if(candidate.level===null || shown.level!==null&&candidate.level>=shown.level){shown=candidate;pending=null;return shown}if(pending?.key!==candidate.key){pending=candidate;since=now}if(now-since>=delay){shown=candidate;pending=null}return shown}}
