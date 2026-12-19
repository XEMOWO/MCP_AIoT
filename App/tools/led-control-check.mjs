import assert from 'node:assert/strict'
import {createLedControl} from '../services/mqtt/ledControl.js'
const actual={on:false,brightness:0,mode:'rainbow'},calls=[]
let release
const controller=createLedControl({getState:()=>actual,getPreferences:()=>({lastNonZeroBrightness:42}),send:async(op,params)=>{
 calls.push({op,...params})
 if(params.hold)return new Promise(resolve=>release=resolve)
 return {status:'observed'}
}})
await controller.request('brightness',{brightness:0})
await controller.request('brightness',{brightness:42})
assert.deepEqual(calls.map(c=>c.op),['brightness','brightness'],'Brightness never inserts on/off or stops animation')
assert.equal(actual.brightness,0);assert.equal(actual.on,false);assert.equal(actual.mode,'rainbow')
await controller.request('off',{})
await controller.request('on',{})
await controller.request('rainbow',{brightness:0,speed:10})
assert.deepEqual(calls.slice(2).map(c=>c.op),['off','on','rainbow'])
const first=controller.request('brightness',{brightness:20,hold:true})
await Promise.resolve() // Let the first packet enter the transport; its callback may remain pending.
const replaced=controller.request('set',{rgb:'#FF0000',brightness:50})
const latest=controller.request('gradient',{speed:5,brightness:60})
assert.equal((await replaced).status,'superseded')
release({status:'observed'});await first;await latest
assert.equal(calls.at(-1).op,'gradient')
console.log('PASS ROUND8 LED: zero/nonzero brightness preserves animation, explicit power only, sequential latest queued intent, no invented telemetry')
