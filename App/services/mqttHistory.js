import { mqttSqlite } from './androidMqttSqlite.js'
export const MQTT_HISTORY_LIMIT=50
export const MQTT_HISTORY_KEY='multimodal-mqtt-monitor-v1'
// Separate database: MQTT clear/prune can never touch environment_samples.
export function createMqttHistory({sqlite=mqttSqlite,storage,preview=false,changed=()=>{}}={}) {
  const name='multimodal_mqtt',path='_doc/multimodal-mqtt.db'
  const state={status:'idle',error:'',items:[],backend:preview?'H5 本地预览':'Android SQLite'}
  let opening,queue=Promise.resolve(),previewId=0
  const update=values=>{Object.assign(state,values);changed({...state,items:state.items.slice()})}
  const invoke=(method,options)=>new Promise((resolve,reject)=>{
    try { sqlite()[method]({name,...options,success:resolve,fail:error=>reject(Error(error.message || String(error)))}) }
    catch(error){reject(error)}
  })
  const sql=(statement,args)=>invoke('executeSql',{sql:statement,...(args?{args}:{})})
  const failure=error=>{console.error('[MQTT history]',error);update({status:'error',error:'通信记录暂时无法保存，请稍后重试',detailError:String(error.message || error).slice(0,2000)})}
  const rows=()=>invoke('selectSql',{sql:`SELECT * FROM mqtt_messages ORDER BY timestamp DESC, id DESC LIMIT ${MQTT_HISTORY_LIMIT}`})
  const prune=()=>sql(`DELETE FROM mqtt_messages WHERE id NOT IN (SELECT id FROM mqtt_messages ORDER BY timestamp DESC, id DESC LIMIT ${MQTT_HISTORY_LIMIT})`)
  async function init() {
    if(opening)return opening
    opening=(async()=>{
      update({status:'opening',error:''})
      if(preview) {
        const saved=storage?.get(MQTT_HISTORY_KEY)
        const items=(Array.isArray(saved)?saved:[]).filter(valid).sort((a,b)=>b.timestamp-a.timestamp || b.id-a.id).slice(0,MQTT_HISTORY_LIMIT)
        previewId=Math.max(0,...items.map(r=>Number(r.id)||0))
        storage?.set(MQTT_HISTORY_KEY,items)
        update({status:'ready',items});return
      }
      if(!sqlite()?.openDatabase || !sqlite()?.transaction || sqlite().supportsBindings!==true)throw Error('当前 App 未提供 Android SQLite 参数绑定接口')
      if(!sqlite().isOpenDatabase({name,path}))await invoke('openDatabase',{path})
      await sql('CREATE TABLE IF NOT EXISTS mqtt_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, direction TEXT NOT NULL, topic TEXT NOT NULL, payload TEXT NOT NULL, timestamp INTEGER NOT NULL, qos INTEGER, publish_status TEXT, error TEXT, retained INTEGER NOT NULL DEFAULT 0)')
      // Additive migration: preserve existing MQTT rows and the separate environment DB.
      const columns=await invoke('selectSql',{sql:'PRAGMA table_info(mqtt_messages)'})
      const additions={direction:"TEXT NOT NULL DEFAULT 'rx'",topic:"TEXT NOT NULL DEFAULT ''",payload:"TEXT NOT NULL DEFAULT ''",timestamp:'INTEGER NOT NULL DEFAULT 0',qos:'INTEGER',publish_status:'TEXT',error:'TEXT',retained:'INTEGER NOT NULL DEFAULT 0',category:"TEXT NOT NULL DEFAULT 'telemetry'"}
      if(!columns.some(column=>column.name==='id'))throw Error('MQTT schema has no primary id; preserved for diagnosis')
      for(const [key,type] of Object.entries(additions))if(!columns.some(column=>column.name===key))await sql(`ALTER TABLE mqtt_messages ADD COLUMN ${key} ${type}`)
      await sql('PRAGMA user_version=3')
      await prune()
      update({status:'ready',items:await rows()})
    })().catch(error=>{opening=null;failure(error);throw error})
    return opening
  }
  function valid(entry) {
    return entry && ['tx','rx','event'].includes(entry.direction) && typeof entry.topic==='string' && typeof entry.payload==='string' && Number.isFinite(entry.timestamp)
  }
  function enqueue(work) {
    const task=queue.then(work)
    queue=task.catch(failure)
    return task
  }
  async function transaction(work) {
    await invoke('transaction',{operation:'begin'})
    try {await work();await invoke('transaction',{operation:'commit'})}
    catch(error){try{await invoke('transaction',{operation:'rollback'})}catch{}throw error}
  }
  function append(entry) {
    if(!valid(entry))return Promise.reject(Error('通信记录字段非法'))
    const item={direction:entry.direction,category:entry.category || (entry.direction==='tx'?'command':'telemetry'),topic:entry.topic,payload:entry.payload,timestamp:entry.timestamp,qos:[0,1,2].includes(entry.qos)?entry.qos:null,publish_status:entry.direction==='tx'?entry.publish_status:null,error:entry.error || '',retained:entry.retained?1:0}
    return enqueue(async()=>{
      await init()
      if(preview) {
        const items=[{...item,id:++previewId},...state.items].sort((a,b)=>b.timestamp-a.timestamp || b.id-a.id).slice(0,MQTT_HISTORY_LIMIT)
        storage?.set(MQTT_HISTORY_KEY,items);update({status:'ready',error:'',items});return
      }
      let inserted
      await transaction(async()=>{
        inserted=await sql('INSERT INTO mqtt_messages (direction,topic,payload,timestamp,qos,publish_status,error,retained,category) VALUES (?,?,?,?,?,?,?,?,?)',[item.direction,item.topic,item.payload,item.timestamp,item.qos,item.publish_status,item.error,item.retained,item.category])
        await prune()
      })
      // This service owns the single connection and serializes every write/clear.
      // Avoid reading 50 rows * 9 columns through synchronous Native.js for each
      // message. Only publish committed inserts; init/reopen still reads SQLite.
      const id=Number(inserted?.lastInsertRowid ?? inserted)
      const items=Number.isSafeInteger(id) && id>0
        ? [{...item,id},...state.items].sort((a,b)=>b.timestamp-a.timestamp || b.id-a.id).slice(0,MQTT_HISTORY_LIMIT)
        : await rows() // Older adapters may not return an insert id.
      update({status:'ready',error:'',items})
    })
  }
  function clear() {return enqueue(async()=>{
    await init()
    if(preview)storage?.set(MQTT_HISTORY_KEY,[])
    else await transaction(()=>sql('DELETE FROM mqtt_messages'))
    update({status:'ready',error:'',items:[]})
  })}
  function refresh(){return enqueue(async()=>{await init();if(!preview)update({status:'ready',error:'',items:await rows()})})}
  return {init,append,clear,refresh,flush:()=>queue,state}
}
