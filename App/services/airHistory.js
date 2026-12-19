import { AIR_METRICS,airReadings,externalIssue } from '../config/environment.js'
import { historyRanges } from './environmentHistory.js'
import {redactDiagnosticPayload} from './systemDiagnostics.js'
const DAY=86400000
// Independent, additive database. Old SHT30 rows and MQTT records are untouched.
// One observation per metric / 30 seconds; each value keeps its own arrival time/source.
export function createAirHistory({sqlite=()=>globalThis.plus?.sqlite,now=()=>Date.now(),changed=()=>{}}={}){
 const name='multimodal_air',path='_doc/multimodal-air.db',state={status:'idle',error:'',revision:0}
 let opening,queue=Promise.resolve(),last={}
 const update=value=>{Object.assign(state,value);changed({...state})}
 const call=(method,options)=>new Promise((resolve,reject)=>{try{sqlite()[method]({name,...options,success:resolve,fail:e=>reject(Error(e.message || String(e)))})}catch(e){reject(e)}})
 const sql=statement=>call('executeSql',{sql:statement})
 function init(){if(opening)return opening;opening=(async()=>{
  if(!sqlite()?.openDatabase)throw Error('当前基座未提供 plus.sqlite，空气历史需要 Android SQLite 模块')
  update({status:'opening',error:''})
  if(!sqlite().isOpenDatabase({name,path}))await call('openDatabase',{path})
  await sql('CREATE TABLE IF NOT EXISTS air_samples (bucket INTEGER NOT NULL, metric TEXT NOT NULL, timestamp INTEGER NOT NULL, value REAL NOT NULL, source TEXT NOT NULL, PRIMARY KEY (bucket, metric))')
  await sql('CREATE INDEX IF NOT EXISTS air_metric_time ON air_samples(metric, timestamp)')
  await sql('CREATE TABLE IF NOT EXISTS air_observations (timestamp INTEGER PRIMARY KEY,raw TEXT NOT NULL,parsed TEXT NOT NULL,quality TEXT NOT NULL)')
  await sql('PRAGMA user_version=1')
  await sql('DELETE FROM air_observations WHERE timestamp NOT IN (SELECT timestamp FROM air_observations ORDER BY timestamp DESC LIMIT 2000)')
  await sql(`DELETE FROM air_samples WHERE timestamp<${now()-30*DAY}`)
  const rows=await call('selectSql',{sql:'SELECT metric,MAX(timestamp) AS timestamp FROM air_samples GROUP BY metric'})
  last=Object.fromEntries(rows.map(r=>[r.metric,r.timestamp]));update({status:'ready',error:''})
 })().catch(e=>{opening=null;update({status:'error',error:e.message});throw e});return opening}
 function ingest(message){
  const values=airReadings(message.fields),timestamp=message.receivedAt ?? now()
  const observed=['M702_temp','M702_hum','air'].some(k=>k in message.fields)
  if((!observed && !Object.keys(values).length) || !Number.isSafeInteger(timestamp))return Promise.resolve(false)
  const source=message.source==='air_query'?'air_query':'periodic'
  const task=queue.then(async()=>{
   await init();let inserted=false
   if(observed){const quote=s=>"'"+String(s).replace(/'/g,"''")+"'";const fields=Object.fromEntries(Object.entries(message.fields).filter(([key])=>key==='air'||AIR_METRICS.some(m=>m.key===key)));await sql(`INSERT OR REPLACE INTO air_observations VALUES (${timestamp},${quote(JSON.stringify(redactDiagnosticPayload(message.raw || '')))},${quote(JSON.stringify({fields,accepted:values}))},${quote(externalIssue(message.fields)||'accepted')})`);await sql('DELETE FROM air_observations WHERE timestamp NOT IN (SELECT timestamp FROM air_observations ORDER BY timestamp DESC LIMIT 2000)')}
   for(const [metric,value] of Object.entries(values)){
    if(last[metric]!==undefined && timestamp-last[metric]<30000)continue
    // All SQL values are finite numbers or closed-enum literals, never raw payload text.
    await sql(`INSERT OR IGNORE INTO air_samples VALUES (${Math.floor(timestamp/30000)},'${metric}',${timestamp},${value},'${source}')`)
    last[metric]=timestamp;inserted=true
   }
   if(inserted){await sql(`DELETE FROM air_samples WHERE timestamp<${timestamp-30*DAY}`);update({status:'ready',error:'',revision:state.revision+1})}
   return inserted
  });queue=task.catch(e=>update({status:'error',error:e.message}));return task.catch(()=>false)
 }
 async function query(range,metric){
  if(!AIR_METRICS.some(m=>m.key===metric))throw Error('空气历史指标非法')
  const custom=range && typeof range==='object'
  if(!custom && !historyRanges.some(r=>r.hours===range))throw Error('空气历史范围非法')
  const end=custom?range.end:now(),start=custom?range.start:end-range*3600000
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end>now()||end-start>30*DAY)throw Error('历史区间非法')
  await queue;await init()
  const hours=(end-start)/3600000,step=hours<=1?300000:hours<=6?900000:hours<=12?1800000:hours<=24?3600000:hours<=168?21600000:DAY
  // Legacy paired zeros are ambiguous, not erased. Exclude only matching
  // same-message timestamps/source, never an isolated valid 0°C observation.
  const pair=metric==='M702_temp'?'M702_hum':metric==='M702_hum'?'M702_temp':null
  const qualityFor=alias=>pair?` AND NOT(${alias}.value=0 AND EXISTS(SELECT 1 FROM air_samples paired WHERE paired.metric='${pair}' AND paired.timestamp=${alias}.timestamp AND paired.source=${alias}.source AND paired.value=0))`:''
  const quality=qualityFor('air_samples')
  const filter=`metric='${metric}' AND timestamp>=${start} AND timestamp<=${end}${quality}`
  const rows=await call('selectSql',{sql:`SELECT MIN(timestamp) AS timestamp,AVG(value) AS value,MIN(value) AS min,MAX(value) AS max,COUNT(*) AS samples,SUM(CASE WHEN source='air_query' THEN 1 ELSE 0 END) AS query_samples,SUM(CASE WHEN source='periodic' THEN 1 ELSE 0 END) AS periodic_samples FROM air_samples WHERE ${filter} GROUP BY CAST((timestamp-${start})/${step} AS INTEGER) ORDER BY timestamp`})
  // Keep the (metric,timestamp) index available to each next-observation lookup.
  // A materialized CTE would turn a 30-day query into a quadratic scan.
  const gaps=await call('selectSql',{sql:`SELECT MIN(timestamp) AS start,MAX(next_timestamp) AS end,MAX(next_timestamp-timestamp) AS duration FROM (SELECT a.timestamp,(SELECT MIN(b.timestamp) FROM air_samples b WHERE b.metric='${metric}' AND b.timestamp>a.timestamp AND b.timestamp<=${end}${qualityFor('b')}) AS next_timestamp FROM air_samples a WHERE a.metric='${metric}' AND a.timestamp>=${start} AND a.timestamp<=${end}${qualityFor('a')}) WHERE next_timestamp-timestamp>90000 GROUP BY CAST((timestamp-${start})/${step} AS INTEGER)`})
  return {rows,gaps,start,end,step}
 }
 async function observations(){await queue;await init();return call('selectSql',{sql:'SELECT timestamp,raw,parsed,quality FROM air_observations ORDER BY timestamp DESC LIMIT 20'})}
 return {init,ingest,query,observations,state,flush:()=>queue}
}
