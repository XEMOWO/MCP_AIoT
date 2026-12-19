import {environmentHistory} from '../store/history.js'
import {airHistory} from '../store/airHistory.js'
import {historyRanges} from './environmentHistory.js'
export const collectionMetrics=[['SHT30_temp','内部温度','temperature'],['SHT30_hum','内部湿度','humidity'],['M702_temp','外部温度'],['M702_hum','外部湿度']]
export async function queryCollectionDiagnostics(hours){
 if(!historyRanges.some(r=>r.hours===hours))throw Error('Invalid range')
 const sqlite=globalThis.plus?.sqlite
 if(!sqlite)throw Error('Android collection diagnostics only')
 const call=(name,sql)=>new Promise((resolve,reject)=>sqlite.selectSql({name,sql,success:resolve,fail:reject}))
 await Promise.all([environmentHistory.init(),airHistory.init()])
 const end=Date.now(),start=end-hours*3600000,bucket=Math.floor(start/300000),auditName='terminal_collection_audit'
 let counters=null
 try{
  if(!sqlite.isOpenDatabase({name:auditName,path:'_doc/multimodal-collection-audit.db'}))await new Promise((resolve,reject)=>sqlite.openDatabase({name:auditName,path:'_doc/multimodal-collection-audit.db',success:resolve,fail:reject}))
  counters=await call(auditName,`SELECT metric,reason,SUM(count) AS count,MIN(first_at) AS first_at,MAX(last_at) AS last_at FROM collection_audit WHERE bucket>=${bucket} AND bucket<=${Math.floor(end/300000)} GROUP BY metric,reason`)
 }catch{/* Counters did not exist before this upgrade; never invent past counts. */}
 const rows=await Promise.all(collectionMetrics.map(async([key,label,column])=>{
  const internal=!!column,name=internal?'xiaoan_environment':'multimodal_air',table=internal?'environment_samples':'air_samples',filter=`timestamp>=${start} AND timestamp<=${end}`+(internal?'':` AND metric='${key}'`)
  const stored=(await call(name,`SELECT COUNT(*) AS count,MIN(timestamp) AS first_at,MAX(timestamp) AS last_at FROM ${table} WHERE ${filter}`))[0]
  const intervals=(await call(name,`SELECT AVG(next_timestamp-timestamp) AS average,MAX(next_timestamp-timestamp) AS maximum FROM (SELECT a.timestamp,(SELECT MIN(b.timestamp) FROM ${table} b WHERE b.timestamp>a.timestamp AND b.timestamp<=${end}${internal?'':` AND b.metric='${key}'`}) AS next_timestamp FROM ${table} a WHERE ${filter}) WHERE next_timestamp IS NOT NULL`))[0]
  const chart=await (internal?environmentHistory:airHistory).query({start,end},column || key)
  const counts=counters?.filter(r=>r.metric===key) || []
  return {key,label,stored:Number(stored.count),lastAt:stored.last_at,average:intervals.average,maximum:intervals.maximum,points:chart.rows.length,counts:Object.fromEntries(counts.map(r=>[r.reason,Number(r.count)])),receivedAt:counts.find(r=>r.reason==='valid')?.last_at ?? null,writtenAt:counts.find(r=>r.reason==='written')?.last_at ?? null,observed:counts.length>0,firstObserved:counts.length?Math.min(...counts.map(r=>r.first_at)):null}
 }))
 return {rows,counterStart:bucket*300000,end,disconnects:counters?.find(r=>r.metric==='connection'&&r.reason==='mqtt_disconnected')?.count ?? null}
}
