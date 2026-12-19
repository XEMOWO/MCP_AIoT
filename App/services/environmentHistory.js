const DAY=86400000
export const historyRanges=[{label:'1小时',hours:1},{label:'6小时',hours:6},{label:'12小时',hours:12},{label:'24小时',hours:24},{label:'7天',hours:168},{label:'30天',hours:720}]
export function createEnvironmentHistory({sqlite=()=>globalThis.plus?.sqlite,now=()=>Date.now(),changed=()=>{}}={}) {
  const name='xiaoan_environment',path='_doc/xiaoan-environment.db'
  let opening,queue=Promise.resolve(),last=null
  const state={status:'idle',error:'',revision:0}
  const update=values=>{Object.assign(state,values);changed({...state})}
  const invoke=(method,options)=>new Promise((resolve,reject)=>sqlite()[method]({name,...options,success:resolve,fail:error=>reject(Error(error.message || JSON.stringify(error)))}))
  const sql=statement=>invoke('executeSql',{sql:statement})
  async function init(){
    if(opening)return opening
    opening=(async()=>{
      if(!sqlite()?.openDatabase)throw Error('当前基座未提供 plus.sqlite，请使用包含 SQLite 模块的 Android 基座/新 APK')
      update({status:'opening',error:''})
      if(!sqlite().isOpenDatabase({name,path}))await invoke('openDatabase',{path})
      await sql('CREATE TABLE IF NOT EXISTS environment_samples (bucket INTEGER PRIMARY KEY, timestamp INTEGER NOT NULL, temperature REAL NOT NULL, humidity REAL NOT NULL, presence INTEGER, relay INTEGER)')
      await sql('CREATE INDEX IF NOT EXISTS environment_time ON environment_samples(timestamp)')
      await sql(`DELETE FROM environment_samples WHERE timestamp < ${now()-30*DAY}`)
      const rows=await invoke('selectSql',{sql:'SELECT MAX(timestamp) AS timestamp FROM environment_samples'})
      last=rows[0]?.timestamp ?? null
      update({status:'ready',error:''})
    })().catch(error=>{opening=null;update({status:'error',error:error.message});throw error})
    return opening
  }
  function ingest(message){
    // Capture arrival time, never synthesize a measurement from a stale in-memory value.
    const f=message.fields,t=message.receivedAt ?? now(),temperature=f.SHT30_temp,humidity=f.SHT30_hum
    if(!Number.isFinite(temperature) || temperature < -40 || temperature > 125 || !Number.isFinite(humidity) || humidity<0 || humidity>100)return Promise.resolve(false)
    const run=async()=>{
      await init()
      if(last!==null && t-last<30000)return false
      const value=v=>[0,1].includes(v)?v:'NULL'
      await sql(`INSERT OR IGNORE INTO environment_samples VALUES (${Math.floor(t/30000)},${t},${temperature},${humidity},${value(f.presence)},${value(f.relay)})`)
      last=t
      await sql(`DELETE FROM environment_samples WHERE timestamp < ${t-30*DAY}`)
      update({status:'ready',error:'',revision:state.revision+1})
      return true
    }
    const task=queue.then(run);queue=task.catch(error=>update({status:'error',error:error.message}));return task.catch(()=>false)
  }
  async function query(hours,metric){
    const custom=hours && typeof hours==='object'
    if((!custom && !historyRanges.some(r=>r.hours===hours)) || !['temperature','humidity'].includes(metric))throw Error('历史查询参数非法')
    const end=custom?hours.end:now(),start=custom?hours.start:end-hours*3600000
    if(!Number.isFinite(start)||!Number.isFinite(end)||start>=end||end>now()||end-start>30*DAY)throw Error('请选择有效的过去时间范围（最多30天）')
    await queue;await init()
    const span=(end-start)/3600000
    const step=(span<=1?5*60000:span<=6?15*60000:span<=12?30*60000:span<=24?3600000:span<=168?6*3600000:DAY)
    // Display-only averages: 12/24/24/24/28/30 buckets; raw sampling and retention stay unchanged.
    const rows=await invoke('selectSql',{sql:`SELECT MIN(timestamp) AS timestamp, AVG(${metric}) AS value, MIN(${metric}) AS min, MAX(${metric}) AS max, COUNT(*) AS samples FROM environment_samples WHERE timestamp >= ${start} AND timestamp <= ${end} GROUP BY CAST((timestamp-${start})/${step} AS INTEGER) ORDER BY timestamp`})
    // Find gaps even within a downsample bucket, using the existing timestamp index.
    const gaps=await invoke('selectSql',{sql:`SELECT MIN(timestamp) AS start, MAX(next_timestamp) AS end, MAX(next_timestamp-timestamp) AS duration FROM (SELECT a.timestamp, (SELECT MIN(b.timestamp) FROM environment_samples b WHERE b.timestamp>a.timestamp AND b.timestamp<=${end}) AS next_timestamp FROM environment_samples a WHERE a.timestamp>=${start} AND a.timestamp<=${end}) WHERE next_timestamp-timestamp>90000 GROUP BY CAST((timestamp-${start})/${step} AS INTEGER)`})
    return {rows,start,end,step,gaps}
  }
  return {init,ingest,query,state}
}
