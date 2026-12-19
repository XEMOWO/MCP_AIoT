import { beginNativeCollector,publishNative,pauseNativeCollector,collectorState,enableCollector } from '../nativeCollector.js'
// EventEmitter-shaped boundary keeps all existing command/learning/scene semantics.
// Android owns the transport and persistence. H5 continues using MQTT.js.
export function createNativeClient(){
 const handlers=new Map(),callbacks=new Map();let seq=0,closed=false,lastReady=false,needsConnect=true,lastStatus=''
 const emit=(event,...args)=>{for(const fn of handlers.get(event)||[])fn(...args)}
 const client={nativeCollector:true,connected:false,get clientId(){return collectorState.clientId},
  on(event,fn){if(!handlers.has(event))handlers.set(event,[]);handlers.get(event).push(fn);return client},
  removeAllListeners(){handlers.clear()},
  subscribe(topic,opts,cb){cb(null,(Array.isArray(topic)?topic:[topic]).map(topic=>({topic,qos:0})))},
  publish(topic,raw,opts,cb){
   if(!client.connected){cb(Error('MQTT 未连接'));return}
   const id='ui_'+Date.now()+'_'+(++seq),timer=setTimeout(()=>{callbacks.delete(id);cb(Error('发布回调超时；未自动重发'))},5000)
   callbacks.set(id,{cb,timer});try{publishNative(id,raw)}catch(e){clearTimeout(timer);callbacks.delete(id);cb(e)}
  },
  end(){closed=true;pauseNativeCollector();for(const entry of callbacks.values()){clearTimeout(entry.timer);entry.cb(Error('采集已暂停'))}callbacks.clear()}
 }
 // Defer so createMqttService can attach its listeners before first native poll.
 Promise.resolve().then(()=>{
  if(closed)return
  if(collectorState.supported && !collectorState.enabled)enableCollector(true)
  beginNativeCollector(event=>{
   if(closed)return
   if(event.type==='published'){const entry=callbacks.get(event.id);if(entry){clearTimeout(entry.timer);callbacks.delete(event.id);entry.cb(event.error?Error(event.error):null)}}
   if(event.type==='error')emit('error',Error(event.error))
   if(event.type==='message'||event.type==='snapshot')emit('message',event.topic || 'home/your-device/demo/status',event.raw,{qos:0,retain:false,native:event,snapshot:event.type==='snapshot'})
   if(event.type==='status'){
    const ready=event.connected===true;client.connected=ready
    const signature=[event.status,event.mqttError,event.error].join('|')
    if(ready && (!lastReady||needsConnect)){needsConnect=false;emit('connect')}
    else if(!ready && lastReady)emit('close')
    if(signature!==lastStatus){lastStatus=signature;emit('nativeStatus',{status:event.status,error:event.mqttError || event.error || ''})}
    lastReady=ready
   }
  })
 })
 return client
}
