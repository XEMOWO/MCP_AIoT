import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdirSync,writeFileSync,readFileSync,readdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {createDeviceModel} from '../store/deviceModel.js'
import {parseMessage} from '../services/mqtt/parser.js'
import {createAirHistory} from '../services/airHistory.js'
import {airReadings} from '../config/environment.js'
import {evaluateAirQuality,qualityLimits,createQualityStabilizer} from '../services/airQuality.js'
import {chartSnapshot} from '../services/chartSelection.js'
import {createAirQuery} from '../services/airQuery.js'
const out='unpackage/verification/app32/history';mkdirSync(out,{recursive:true})
let now=Date.now();const time=now,storage={get(){},set(){}}
const model=createDeviceModel({reactive:x=>x,readonly:x=>x,storage,now:()=>new Date(now),notify(){},source:()=> 'test',sceneDefinitions:[],submit:()=>({status:'local_only'})})
const receive=raw=>{now+=1000;const message={...parseMessage(raw),receivedAt:now};model.applyTelemetry(message);return message}
receive('M702_temp=25.5;M702_hum=62.1');const stamp=model.state.air.updatedAt.M702_temp
for(const raw of ['SHT30_temp=28;SHT30_hum=52;eco2=500','M702_temp=;M702_hum=','M702_temp=null;M702_hum=null','air=no_data','M702_temp=0;M702_hum=0;pm25=11']){receive(raw);assert.equal(model.state.air.values.M702_temp,25.5);assert.equal(model.state.air.values.M702_hum,62.1);assert.equal(model.state.air.updatedAt.M702_temp,stamp)}
assert.equal(model.state.air.externalIssue,'suspect_zero_pair');assert.equal(model.state.air.values.pm25,11)
receive('M702_temp=0;M702_hum=50');assert.equal(model.state.air.values.M702_temp,0);assert.equal(model.state.air.values.M702_hum,50);assert.equal(model.state.air.externalIssue,'')
assert.deepEqual(airReadings({M702_temp:null,M702_hum:'',eco2:undefined}),{});assert.deepEqual(airReadings({M702_temp:0,M702_hum:0,pm25:0}),{pm25:0})
const query=createAirQuery({query:()=>Promise.resolve(),connected:()=>true,now:()=>now,interval:100000,timeout:20});query.setPageActive(true);await new Promise(r=>setTimeout(r,40));assert.equal(query.state.status,'timeout');assert.equal(query.state.lastFailureAt,now);query.dispose()
const dbFile=out+'/quality-history.db';const db=new DatabaseSync(dbFile);db.exec('DROP TABLE IF EXISTS air_samples;DROP TABLE IF EXISTS air_observations')
const sqlite={isOpenDatabase:()=>true,openDatabase:o=>o.success(),executeSql(o){try{db.exec(o.sql);o.success()}catch(e){o.fail(e)}},selectSql(o){try{o.success(db.prepare(o.sql).all())}catch(e){o.fail(e)}}}
const history=createAirHistory({sqlite:()=>sqlite,now:()=>now});await history.init()
// Preserved legacy rows: same-message 0/0 is uncertain, isolated 0°C is valid.
const insert=db.prepare('INSERT INTO air_samples VALUES(?,?,?,?,?)')
for(const [t,temp,hum] of [[time-120000,24,50],[time-90000,0,0],[time-60000,0,50]])for(const [metric,value] of [['M702_temp',temp],['M702_hum',hum]])insert.run(Math.floor(t/30000),metric,t,value,'air_query')
const oldCount=db.prepare('SELECT COUNT(*) n FROM air_samples').get().n
const bad={...parseMessage('M702_temp=0;M702_hum=0;pm25=11\0'),receivedAt:now,source:'air_query'}
await history.ingest(bad);await history.flush()
assert.equal(db.prepare("SELECT COUNT(*) n FROM air_samples WHERE metric LIKE 'M702_%'").get().n,oldCount)
const observation=(await history.observations())[0];assert.equal(observation.quality,'suspect_zero_pair');assert.equal(JSON.parse(observation.raw),bad.raw);assert(!('M702_temp' in JSON.parse(observation.parsed).accepted))
for(const range of [1,6,12,24,168,720]){const result=await history.query(range,'M702_temp');assert.equal(result.rows.reduce((n,r)=>n+r.samples,0),2);assert.equal(Math.min(...result.rows.map(r=>r.min)),0);const mean=result.rows.reduce((n,r)=>n+r.value*r.samples,0)/2;assert.equal(mean,12)}
assert.equal(db.prepare('SELECT COUNT(*) n FROM air_samples').get().n,oldCount+1)
db.close();const reopened=new DatabaseSync(dbFile);assert.equal(reopened.prepare('SELECT COUNT(*) n FROM air_samples').get().n,oldCount+1);reopened.close()
let boundaries=0
const args=()=>({values:{pm25:1,pm10:1,ch2o:1,tvoc:1},updatedAt:Object.fromEntries(Object.keys(qualityLimits).map(k=>[k,new Date(now).toISOString()])),online:true,connected:true,now})
for(const [key,limits] of Object.entries(qualityLimits))for(let i=0;i<3;i++){for(const [value,expected] of [[limits[i],i],[limits[i]+.01,i+1]]){const input=args();input.values[key]=value;assert.equal(evaluateAirQuality(input).level,expected);boundaries++}}
for(const k of ['pm25','pm10','ch2o','tvoc']){const a=args();delete a.values[k];assert.equal(evaluateAirQuality(a).level,0);a.values[k]=NaN;assert.equal(evaluateAirQuality(a).level,0);a.values[k]=null;assert.equal(evaluateAirQuality(a).level,0)}
for(const patch of [{online:false},{connected:false},{now:now+15001}])assert.equal(evaluateAirQuality({...args(),...patch}).level,null)
const worst=args();worst.values.tvoc=601;assert.equal(evaluateAirQuality(worst).label,'一般')
const stabilize=createQualityStabilizer();const excellent=evaluateAirQuality(args()),fair=evaluateAirQuality(worst);assert.equal(stabilize(excellent,0).level,null);assert.equal(stabilize(excellent,2000).level,0);assert.equal(stabilize(fair,2001).level,3);assert.equal(stabilize(excellent,2100).level,3);assert.equal(stabilize(excellent,4100).level,0);assert.equal(stabilize(evaluateAirQuality({...args(),online:false}),4101).level,null)
const original={t:now,value:26,min:25,max:27,samples:2},snapshot=chartSnapshot(original,'M702_temp','external','℃');original.value=0;assert.equal(snapshot.value,26);assert(Object.isFrozen(snapshot));assert.equal(snapshot.id,`external|M702_temp|${now}`)
console.log('PASS App3.2 history: actual SQLite, legacy data retained, missing/zero-pair rejection, valid zero retained, six ranges, reopened data, immutable chart detail snapshot')
