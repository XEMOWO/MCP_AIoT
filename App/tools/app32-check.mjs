import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {createMqttService} from '../services/mqtt/index.js'
import {createAcQueue} from '../services/acQueue.js'
import {encode,validateQuery,initialQueries} from '../services/mqtt/protocol.js'
import {evaluateAirQuality,qualityLimits} from '../services/airQuality.js'
import {parseMessage} from '../services/mqtt/parser.js'
import {airReadings} from '../config/environment.js'
import {createAcGroupNames} from '../services/acGroupNames.js'
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),sent=[]
class Client extends EventEmitter{connected=true;subscribe(topics,options,cb){cb(null,topics.map(topic=>({topic,qos:0})))}publish(topic,raw,o,cb){sent.push(raw);cb(null)}end(){}}
const client=new Client(),mqtt=createMqttService(()=>client)
mqtt.start({});client.emit('connect');await sleep(1900)
assert(!sent.includes('sys=query'));assert(!initialQueries.includes('sys=query'));assert.throws(()=>validateQuery('sys=query'));assert.throws(()=>encode('sys','query'))
const reply=raw=>client.emit('message','home/your-device/demo/status',raw,{retain:false})
let settled=false;const on=mqtt.command('ac=on',{target:'airConditioner',operation:'on',params:{}}).then(r=>{settled=true;return r})
await sleep(5);assert(!settled,'Publish callback must not settle AC command');reply('ac=group1;cmd=on;result=ok');await sleep(5);assert(!settled);reply('ac=all;cmd=on;groups=2;result=ok');assert.equal((await on).status,'firmware_ok');assert.equal(sent.filter(s=>s==='ac=on').length,1)
const off=mqtt.command('ac=off;group=3',{target:'airConditioner',operation:'off',params:{group:3}});reply('ac=group3;cmd=off;result=error');assert.equal((await off).status,'rejected')
let cleared=false;const before=sent.length;const clear=mqtt.command('ac=clear',{target:'airConditioner',operation:'clear',params:{}}).then(r=>{cleared=true;return r});await sleep(5);assert.deepEqual(sent.slice(before),['ac=clear']);reply('ac=clear;result=ok');await sleep(5);assert(!cleared);assert.equal(sent.at(-1),'ac=list');reply('ac_count=0');assert.equal((await clear).status,'firmware_ok')
const timeout=mqtt.command('ac=temp;value=26;group=1',{target:'airConditioner',operation:'temp',params:{value:26,group:1}});assert.equal((await timeout).status,'timeout')
const offline=mqtt.command('ac=off',{target:'airConditioner',operation:'off',params:{}});client.connected=false;client.emit('close');assert.equal((await offline).status,'unconfirmed');mqtt.stop()
const commands=[];let inFlight=0,max=0,connected=true,fail=false
const queue=createAcQueue({connected:()=>connected,list:async()=>({fields:{ac_count:2,g1:'033E',g3:'AABB'}}),send:async p=>{max=Math.max(max,++inFlight);commands.push(encode('airConditioner',p.operation,p));await sleep(2);inFlight--;return {status:fail&&p.group===3?'timeout':'firmware_ok'}}})
await Promise.all([queue.enqueue([{operation:'temp',value:26}],0),queue.enqueue([{operation:'on'}],0)])
assert.deepEqual(commands,['ac=temp;value=26;group=1','ac=temp;value=26;group=3','ac=on']);assert.equal(max,1)
commands.length=0;await queue.enqueue([{operation:'mode',value:'cool'},{operation:'fan',value:'low'}],3);assert.deepEqual(commands,['ac=mode;value=cool;group=3','ac=fan;value=low;group=3'])
fail=true;const partial=await queue.enqueue([{operation:'temp',value:26},{operation:'fan',value:'high'}],0);assert.equal(partial.status,'partial');assert.equal(partial.results.length,2)
connected=false;const n=commands.length;assert.equal((await queue.enqueue([{operation:'on'}],0)).status,'failed');assert.equal(commands.length,n)
connected=true;const cancelled=queue.enqueue([{operation:'off'}],0);queue.cancel();assert.equal((await cancelled).status,'failed');assert.equal(commands.length,n)
const time=Date.now(),input=(key,v)=>({values:{[key]:v},updatedAt:{[key]:new Date(time).toISOString()},now:time,online:true,connected:true})
let boundaries=0
for(const [key,limits] of Object.entries(qualityLimits))for(let i=0;i<3;i++){assert.equal(evaluateAirQuality(input(key,limits[i])).level,i);assert.equal(evaluateAirQuality(input(key,limits[i]+.01)).level,i+1);boundaries+=2}
for(const v of [null,'',NaN,undefined,-1])assert.equal(evaluateAirQuality(input('pm25',v)).level,null)
assert.equal(evaluateAirQuality({...input('pm25',0),now:time+15001}).level,null)
assert.equal(evaluateAirQuality({...input('pm25',0),values:{pm25:0,eco2:1001},updatedAt:{pm25:new Date(time).toISOString(),eco2:new Date(time).toISOString()}}).label,'一般')
assert.deepEqual(airReadings(parseMessage('air=no_data').fields),{});assert.deepEqual(airReadings({M702_temp:null,M702_hum:''}),{});assert.deepEqual(airReadings({M702_temp:0,M702_hum:0}),{})
const saved={};const names=createAcGroupNames({storage:{get:k=>saved[k],set:(k,v)=>saved[k]=v},deviceKey:'test'});for(let i=1;i<=8;i++){names.set(i,'空调'+i);assert.equal(names.name(i),'空调'+i)}
const manifest=JSON.parse(readFileSync('manifest.json')),brand=JSON.parse(readFileSync('config/brand.json'));assert.equal(manifest.versionName,'3.2');assert.equal(brand.version,'3.2');assert(+manifest.versionCode>110)
assert(!readFileSync('native/android/src/com/multimodal/collector/CollectorService.java','utf8').includes('"sys=query"'))
const out='unpackage/verification/app32';mkdirSync(out,{recursive:true});writeFileSync(out+'/logic.json',JSON.stringify({scope:'Local mocks of MQTT device replies and production queue; not physical hardware',ackNotPublish:true,sparseGroups:[1,3],serialized:max,clearVerified:true,timeout:true,offline:true,cancel:true,qualityBoundaries:boundaries,version:manifest.versionName,versionCode:manifest.versionCode},null,2));console.log('PASS App3.2: firmware ACK, clear verification, timeout/disconnect, sparse routes, serial queue, partial failure, cancellation, quality boundaries and invalid data, eight names, version')
