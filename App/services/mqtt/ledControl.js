import { encode } from './protocol.js'
import { ledDiagnostics as trace } from './ledDiagnostics.js'
// Dispatch order is MQTT/WebSocket order, never completion callback order.
export function createLedControl({send,throttleMs=150,changed=()=>{}}){
 let pending=null,timer=null,queued=false,epoch=0,sequence=0,lastRaw='',latestId=0
 const flights=new Map(),powers=[],lastTimes={}
 const state={pendingCommand:null,commandStatus:'idle',pendingCount:0,inFlight:0,merged:0,dropped:0}
 const report=()=>{Object.assign(state,{pendingCommand:pending?{operation:pending.operation,params:{...pending.params}}:null,pendingCount:(pending?1:0)+powers.length,inFlight:flights.size});changed({...state});trace.record('queue', {pending:state.pendingCount,inFlight:state.inFlight,merged:state.merged,dropped:state.dropped})}
 function settle(r,result){if(r && !r.settled){r.settled=true;r.resolve(result)}}
 function schedule(){if(queued)return;queued=true;Promise.resolve().then(()=>{queued=false;drain()})}
 function drain(){
  clearTimeout(timer);timer=null
  if(flights.size>=4)return
  const r=powers[0] || pending;if(!r)return
  const interval=r.channel==='brightness'?90:r.channel==='speed'?120:throttleMs
  const delay=r.throttle && !r.final?Math.max(0,interval-(Date.now()-(lastTimes[r.channel] || 0))):0
  if(delay){timer=setTimeout(drain,delay);return}
  if(powers.length)powers.shift();else pending=null
  let raw;try{raw=encode('led',r.operation,r.params)}catch(e){settle(r,{status:'failed',feedback:e.message});state.commandStatus='failed';report();schedule();return}
  if(!['on','off'].includes(r.operation) && raw===lastRaw){latestId=[...flights.values()].find(f=>f.raw===raw)?.id || r.id;state.commandStatus=flights.size?'sending':'published';settle(r,{status:'deduplicated'});state.dropped++;report();schedule();return}
  r.raw=raw;lastRaw=raw;lastTimes[r.channel]=Date.now();flights.set(r.id,r);state.commandStatus='sending';report();trace.record('dispatch',{id:r.id,raw})
  const generation=epoch
  // Do not await: a stalled publish callback cannot serialize newer intents.
  let result;try{result=send(r.operation,r.params)}catch(e){result=Promise.reject(e)}
  Promise.resolve(result).catch(e=>({status:'failed',feedback:e.message})).then(value=>{
   if(generation!==epoch)return
   flights.delete(r.id);settle(r,value);trace.record('callback',{id:r.id,status:value?.status})
   if(r.id===latestId){state.commandStatus=value?.status || 'failed';if(value?.status==='failed')lastRaw=''}
   report();schedule()
  });schedule()
 }
 function request(operation,params,{throttle=false,final=false,channel}={}){
  return new Promise(resolve=>{
   const r={id:++sequence,operation,params:{...params},throttle,final,channel:channel || (operation==='brightness'?'brightness':'color'),resolve};latestId=r.id
   if(['on','off'].includes(operation)){
    if(pending){settle(pending,{status:'superseded'});state.dropped++;pending=null}
    // Explicit on/off are absolute goals. Keep only the newest UNSENT power
    // intent, rather than replaying a burst of old switch positions.
    for(const old of powers){settle(old,{status:'superseded'});state.dropped++}
    powers.length=0
    powers.push(r)
   }else{
    if(pending){if(operation==='brightness' && pending.operation!=='brightness')r.operation=pending.operation;settle(pending,{status:'superseded'});state.merged++}
    pending=r
   }
   report();trace.record('enqueue',{id:r.id,operation:r.operation});schedule()
  })
 }
 function cancel(){epoch++;clearTimeout(timer);timer=null;for(const r of [pending,...powers,...flights.values()])settle(r,{status:'cancelled'});pending=null;powers.length=0;flights.clear();lastRaw='';state.commandStatus='cancelled';report()}
 return {request,cancel,state}
}
