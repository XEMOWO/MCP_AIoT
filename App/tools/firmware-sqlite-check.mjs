import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {createEnvironmentHistory,historyRanges} from '../services/environmentHistory.js'
import {createAirHistory} from '../services/airHistory.js'
import {createMqttHistory} from '../services/mqttHistory.js'
import {historyLineSvg,historyStatistics} from '../services/historyChart.js'
import {parseMessage} from '../services/mqtt/parser.js'
import {AIR_METRICS} from '../config/environment.js'
const out='unpackage/verification/firmware-upgrade';mkdirSync(out,{recursive:true})
const files=['environment','air','mqtt'].map(n=>out+'/'+n+'-test.db');files.forEach(f=>rmSync(f,{force:true}))
let time=Date.parse('2026-11-28T10:00:00Z'),fail=false
const opened=new Map(),filename=name=>files[name==='xiaoan_environment'?0:name==='multimodal_air'?1:2]
const native={supportsBindings:true,isOpenDatabase:({name})=>opened.has(name),openDatabase(o){opened.set(o.name,new DatabaseSync(filename(o.name)));o.success()},executeSql(o){try{if(fail)throw Error('TEST injected storage failure');const db=opened.get(o.name);if(o.args)o.success(db.prepare(o.sql).run(...o.args));else{db.exec(o.sql);o.success()}}catch(e){o.fail(e)}},selectSql(o){try{o.success(opened.get(o.name).prepare(o.sql).all())}catch(e){o.fail(e)}},transaction(o){try{opened.get(o.name).exec({begin:'BEGIN',commit:'COMMIT',rollback:'ROLLBACK'}[o.operation]);o.success()}catch(e){o.fail(e)}}}
// Open a genuinely old database first; upgrade must preserve its rows/table.
let legacy=new DatabaseSync(files[0]);legacy.exec('CREATE TABLE environment_samples (bucket INTEGER PRIMARY KEY,timestamp INTEGER NOT NULL,temperature REAL NOT NULL,humidity REAL NOT NULL,presence INTEGER,relay INTEGER)')
legacy.prepare('INSERT INTO environment_samples VALUES (?,?,?,?,?,?)').run(Math.floor((time-60000)/30000),time-60000,24.5,50,1,0);legacy.close()
let env=createEnvironmentHistory({sqlite:()=>native,now:()=>time}),air=createAirHistory({sqlite:()=>native,now:()=>time})
assert.equal(await env.ingest(parseMessage('SHT30_temp=29.7;SHT30_hum=33;presence=1;relay=0')),true)
await Promise.all(Array.from({length:15},()=>env.ingest(parseMessage('SHT30_temp=30;SHT30_hum=40'))))
assert.equal(opened.get('xiaoan_environment').prepare('SELECT COUNT(*) AS n FROM environment_samples').get().n,2)
assert.equal(await env.ingest(parseMessage('M702_temp=27;M702_hum=53')),false)
assert.equal(await air.ingest({...parseMessage('eco2=419;ch2o=2;tvoc=12;pm25=4;pm10=4'),source:'periodic',receivedAt:time}),true)
assert.equal(await air.ingest({...parseMessage('M702_temp=27.4;M702_hum=53.1'),source:'air_query',receivedAt:time}),true)
const db=opened.get('multimodal_air')
assert.equal(db.prepare('SELECT COUNT(*) AS n FROM air_samples').get().n,7)
await Promise.all(Array.from({length:10},()=>air.ingest({...parseMessage('eco2=500;M702_temp=27.4'),source:'air_query',receivedAt:time+1000})))
assert.equal(db.prepare('SELECT COUNT(*) AS n FROM air_samples').get().n,7)
assert.equal(await air.ingest(parseMessage('air=no_data')),false)
assert.equal(await air.ingest(parseMessage('eco2=bad;pm25=-1')),false)
assert.equal(db.prepare("SELECT value FROM air_samples WHERE metric='eco2'").get().value,419)
assert.equal(db.prepare("SELECT source FROM air_samples WHERE metric='M702_temp'").get().source,'air_query')
time+=30000;await air.ingest({...parseMessage('eco2=0'),source:'periodic',receivedAt:time})
assert.equal(db.prepare("SELECT COUNT(*) AS n FROM air_samples WHERE metric='M702_temp'").get().n,1,'Missing fields must not be filled from old memory')
assert.equal(db.prepare("SELECT value FROM air_samples WHERE metric='eco2' ORDER BY timestamp DESC LIMIT 1").get().value,0)
for(const r of historyRanges){assert((await env.query(r.hours,'temperature')).rows.length>0);for(const m of AIR_METRICS){const result=await air.query(r.hours,m.key);assert(result.rows.length>0);assert(result.rows.every((row,i,a)=>!i||row.timestamp>=a[i-1].timestamp));assert.equal(result.rows.reduce((n,r)=>n+r.samples,0),m.key==='eco2'?2:1)}}
let result=await air.query(6,'M702_temp');assert.equal(result.rows[0].query_samples,1);assert.equal(result.rows[0].periodic_samples,0)
await assert.rejects(()=>air.query(6,'value;DROP TABLE air_samples'));await assert.rejects(()=>air.query(2,'eco2'))
for(const [name,connection] of opened){connection.close();opened.delete(name)}
env=createEnvironmentHistory({sqlite:()=>native,now:()=>time});air=createAirHistory({sqlite:()=>native,now:()=>time})
assert.equal((await env.query(6,'temperature')).rows.reduce((n,r)=>n+r.samples,0),2)
assert.equal((await air.query(6,'eco2')).rows.reduce((n,r)=>n+r.samples,0),2)
assert.equal(await air.ingest(parseMessage('eco2=999')),false,'Reopen must restore interval guard')
console.log('PASS FIRMWARE SQLite: legacy rows retained, dual independent databases, 30s per metric, partial/query sources/zero/invalid/duplicate, six ranges, close/reopen persistence')
// Known 88 real test records in four populated six-hour buckets, 15h apart.
const envDb=opened.get('xiaoan_environment');envDb.exec('DELETE FROM environment_samples')
const insert=envDb.prepare('INSERT INTO environment_samples VALUES(?,?,?,?,?,?)')
for(let i=0;i<4;i++)for(let j=0;j<22;j++){const t=time-(60-i*15)*3600000+j*30000;insert.run(Math.floor(t/30000),t,24+i*.5+j*.01,45+i,1,0)}
const week=await env.query(168,'temperature');assert.equal(week.rows.length,4);assert.equal(historyStatistics(week.rows).count,88)
const points=week.rows.map(r=>({t:r.timestamp,x:100*(r.timestamp-week.start)/(week.end-week.start),y:r.value}))
let svg=decodeURIComponent(historyLineSvg(points,week.gaps,week.step,week.start));assert.equal((svg.match(/L[\d.-]/g)||[]).length,3)
const far=[{t:time-30*3600000,x:0,y:30},{t:time,x:100,y:40}];assert(decodeURIComponent(historyLineSvg(far,[],21600000,time-168*3600000)).includes('data-gap="true"'))
const exactly=[{t:time-86400000,x:0,y:30},{t:time,x:100,y:40}];assert(historyLineSvg(exactly,[],21600000,time-168*3600000))
assert.equal(historyLineSvg([{t:time,x:0,y:40}],[],21600000,week.start),'');assert.equal(historyLineSvg([],[],21600000,week.start),'')
const count=envDb.prepare('SELECT COUNT(*) AS n FROM environment_samples').get().n;await env.query(720,'humidity');assert.equal(count,88)
console.log('PASS FIRMWARE seven-day graph: 88 real fixture samples -> four AVG points -> three SVG lines; <=24h joins, >24h splits, no raw mutation')
// Existing mqtt_messages schema migrates additively, keeps Unicode bound params.
let old=new DatabaseSync(files[2]);old.exec("CREATE TABLE mqtt_messages (id INTEGER PRIMARY KEY AUTOINCREMENT,direction TEXT NOT NULL,topic TEXT NOT NULL,payload TEXT NOT NULL,timestamp INTEGER NOT NULL,qos INTEGER,publish_status TEXT,error TEXT,retained INTEGER NOT NULL DEFAULT 0);INSERT INTO mqtt_messages(direction,topic,payload,timestamp) VALUES('rx','old','preserved',1)");old.close()
let history=createMqttHistory({sqlite:()=>native});await history.init();assert.equal(history.state.items[0].payload,'preserved')
const categories=['command','telemetry','reply','connection','parse_error','storage_error']
await Promise.all(Array.from({length:80},(_,i)=>history.append({direction:i%3===0?'event':i%2?'rx':'tx',category:categories[i%6],topic:'status',payload:`中文'\nSQL-like;${i}=x\u0000`,timestamp:time+i,error:i%5?'':'TEST detailed error',publish_status:'published'})))
assert.equal(history.state.items.length,50);assert.equal(opened.get('multimodal_mqtt').prepare('SELECT COUNT(*) AS n FROM mqtt_messages').get().n,50)
assert(history.state.items.some(r=>r.category==='connection'));assert(history.state.items.some(r=>r.payload.includes("'\n")))
fail=true;await assert.rejects(()=>history.append({direction:'event',category:'storage_error',topic:'',payload:'failure',timestamp:time+100}));assert.equal(history.state.status,'error');fail=false
await history.append({direction:'event',category:'connection',topic:'',payload:'mqtt=ready',timestamp:time+101})
opened.get('multimodal_mqtt').close();opened.delete('multimodal_mqtt');history=createMqttHistory({sqlite:()=>native});await history.init();assert.equal(history.state.items.length,50);assert.equal(history.state.items[0].payload,'mqtt=ready')
await history.clear();assert.equal(history.state.items.length,0);assert.equal(envDb.prepare('SELECT COUNT(*) AS n FROM environment_samples').get().n,88)
const airDb=opened.get('multimodal_air');const beforeAir=airDb.prepare('SELECT COUNT(*) AS n FROM air_samples').get().n
time+=31*86400000;air=createAirHistory({sqlite:()=>native,now:()=>time});await air.init();assert.equal(airDb.prepare('SELECT COUNT(*) AS n FROM air_samples').get().n,0)
console.log('PASS FIRMWARE MQTT SQLite: v2 additive migration, six categories/80 concurrent writes/combined latest50/bindings/rollback/recovery/reopen/clear isolation; air 30-day expiry')
writeFileSync(out+'/sqlite.json',JSON.stringify({scope:'actual Node SQLite databases and bridge fixture; not phone SQLite',legacyPreserved:true,ranges:historyRanges,airMetrics:7,rawSevenDaySamples:88,averages:4,svgSegments:3,mqttLimit:50,retentionPrunedRows:beforeAir},null,2))
for(const connection of opened.values())connection.close()
