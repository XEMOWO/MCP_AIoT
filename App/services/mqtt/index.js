import {ledDiagnostics} from './ledDiagnostics.js'
import { mqttConfig, clientId } from './config.js'
import { parseMessage } from './parser.js'
import {redactDiagnosticPayload} from '../systemDiagnostics.js'
import { encode, initialQueries, matchesAc, validateQuery } from './protocol.js'
import { UniSocket } from './uniSocket.js'
import {nativeCollectorAvailable} from '../nativeCollector.js'
import {createNativeClient} from './nativeClient.js'
// App 5.34 emits one IIFE and cannot split dynamic-import chunks.
// Its static dependency is made safe by appRuntime, before MQTT.js evaluates.
// #ifdef APP-PLUS
import { connectMqtt } from './client.js'
// #endif
const loadClient = () => {
  // #ifdef APP-PLUS
  return Promise.resolve(connectMqtt)
  // #endif
  // #ifdef H5
  return import('./client.js').then(module => module.connectMqtt)
  // #endif
}
export function createMqttService(connect, load = loadClient) {
  let client, subscribed=false, generation=0, handlers={}, stopped=false
  let loading, loadGeneration=0
  const publications=new Set()
  const timers=new Set(), pending=new Set(), logs=[],queryTimers=new Map()
  const later=(fn,ms)=>{const t=setTimeout(()=>{timers.delete(t);fn()},ms);timers.add(t);return t}
  function log(message) {logs.unshift({time:new Date().toISOString(),message:String(message).slice(0,600)});logs.splice(80);handlers.log?.(logs.slice())}
  function communication(entry) {
    if(client?.nativeCollector)return // Native collector already committed this event once.
    try { handlers.communication?.(entry) } catch(error) { log('通信记录保存异常：'+error.message) }
  }
  function publish(raw) {return new Promise((resolve,reject)=>{
    const timestamp=Date.now()
    let settled=false,timeout
    const complete=error=>{
      if(settled)return
      if(String(raw).startsWith('led='))ledDiagnostics.record('publish_callback',{raw,error:!!error});
      settled=true;publications.delete(complete);clearTimeout(timeout);timers.delete(timeout)
      communication({direction:'tx',topic:mqttConfig.commandTopic,payload:String(raw),timestamp,qos:0,publish_status:error?'failed':'published',error:error?.message || ''})
      error?reject(error):resolve()
    }
    if(typeof raw!=='string' || /[\s"，；]/.test(raw) || raw.length>=130)return complete(Error('指令格式或长度非法，未发送'))
    if(!client?.connected || !subscribed)return complete(Error('发送失败：MQTT 未连接'))
    publications.add(complete)
    timeout=later(()=>complete(Error('MQTT 发布回调超时，未自动重发')),5000)
    try { if(raw.startsWith('led='))ledDiagnostics.record('mqtt_publish',{raw});client.publish(mqttConfig.commandTopic,raw,{qos:0,retain:false},complete) } catch(error) { complete(error) }
  })}
  function failPending(reason) {for(const p of [...pending])p.finish('unconfirmed',reason)}
  function start(callbacks) {
    if(callbacks)handlers=callbacks
    if(client) return client
    if(loading) return loading
    stopped=false
    const attempt=++loadGeneration
    let platform='app'
    // #ifdef H5
    platform='h5'
    // #endif
    const options={...mqttConfig,clientId:clientId(platform)}
    // #ifdef APP-PLUS
    options.createWebsocket=(url,protocols)=>new UniSocket(url,protocols)
    options.forceNativeWebSocket=true
    options.timerVariant='native'
    // #endif
    handlers.connection?.({mqttConnected:false,mqttStatus:'connecting',clientId:options.clientId})
    communication({direction:'event',category:'connection',topic:'',payload:'mqtt=connecting',timestamp:Date.now()})
    function failed(error) {
      if(stopped || attempt!==loadGeneration)return
      client=null;subscribed=false
      const message=String(error?.message || error)
      log('MQTT 初始化失败: '+message)
      handlers.connection?.({mqttConnected:false,mqttStatus:'failed',mqttError:message})
      later(()=>{if(!stopped && attempt===loadGeneration)start()},mqttConfig.reconnectPeriod)
    }
    // Defer connection setup and contain loader/constructor errors in the service.
    if(connect) {
      try{return attach(connect)}catch(error){failed(error);return null}
    }
    loading=Promise.resolve().then(load).then(implementation=>{
      if(stopped || attempt!==loadGeneration)return null
      return attach(implementation)
    }).catch(failed).finally(()=>{if(attempt===loadGeneration)loading=null})
    return loading
    function attach(implementation) {
      client=!connect && nativeCollectorAvailable()?createNativeClient():implementation(mqttConfig.url,options)
      client.on('connect',()=>{
        const epoch=++generation;subscribed=false
        handlers.connection?.({mqttConnected:true,mqttStatus:'subscribing'})
        client.subscribe([mqttConfig.statusTopic,mqttConfig.systemTopic],{qos:0},(err,grants)=>{
          if(epoch!==generation || stopped)return
          if(err || !grants?.length || grants.some(g=>g.qos===128)) {log('订阅失败');handlers.connection?.({mqttStatus:'subscription_error'});client.end(true,()=>{client=null;if(!stopped)later(()=>start(handlers),3000)});return}
          subscribed=true;handlers.connection?.({mqttConnected:true,mqttStatus:'ready',mqttError:'',clientId:client.clientId || options.clientId})
          communication({direction:'event',category:'connection',topic:mqttConfig.statusTopic,payload:'mqtt=ready',timestamp:Date.now()})
          if(!client.nativeCollector)initialQueries.forEach((raw,i)=>later(()=>{if(epoch===generation)publish(raw).catch(e=>log(e.message))},i*300))
        })
      })
      client.on('message',(topic,payload,packet)=>{
        if(topic!==mqttConfig.statusTopic && topic!==mqttConfig.systemTopic)return
        const message=parseMessage(payload.toString())
        message.topic=topic
        if(packet?.native){message.receivedAt=packet.native.receivedAt;message.source=packet.native.source;message.persisted=packet.native.persisted===true;message.nativeOwned=true;message.snapshot=packet.snapshot===true}
        communication({direction:'rx',category:message.types.includes('system')?'system':message.types.some(t=>['ac_ack','ac_learning','scene_ack'].includes(t))?'reply':'telemetry',topic,payload:redactDiagnosticPayload(payload.toString()),timestamp:Date.now(),qos:packet?.qos ?? null,publish_status:null,retained:packet?.retain===true})
        if(packet?.retain) {log('忽略 retained 状态，避免历史消息冒充在线设备');return}
        if(message.errors.length){log('格式异常: '+redactDiagnosticPayload(message.errors.join(' | ')));communication({direction:'event',category:'parse_error',topic,payload:redactDiagnosticPayload(message.raw),error:redactDiagnosticPayload(message.errors.join(' | ')),timestamp:Date.now()})}
        handlers.message?.(message)
        if(message.snapshot)return // Never treat restoration as a new command response.
        for(const item of [...pending])item.receive(message)
      })
      const lost=()=>{if(stopped)return;const wasReady=subscribed;for(const complete of [...publications])complete(Error('连接中断，未自动重发'));subscribed=false;generation++;failPending('连接中断，未自动重发');handlers.connection?.({mqttConnected:false,mqttStatus:'reconnecting'});if(wasReady)communication({direction:'event',category:'connection',topic:'',payload:'mqtt=disconnected',timestamp:Date.now()})}
      client.on('close',lost);client.on('offline',lost)
      client.on('reconnect',()=>handlers.connection?.({mqttConnected:false,mqttStatus:'reconnecting'}))
      client.on('nativeStatus',value=>{if(value.status!=='ready')handlers.connection?.({mqttConnected:client.connected,mqttStatus:value.status,mqttError:value.error})})
      client.on('error',e=>{log(e.message);handlers.connection?.({mqttError:String(e.message),...(!client.connected?{mqttStatus:'failed'}:{})})})
      return client
    }
  }
  async function command(raw,{target,operation,params={},update=()=>{}}={}) {
    try { if(encode(target,operation,params)!==raw)throw Error('指令与统一协议生成器不一致，未发送') }
    catch(error) { update('failed',error.message);return {status:'failed',feedback:error.message} }
    // Ordinary commands end at the MQTT publish callback. Telemetry never settles them.
    if(target==='airConditioner' && operation!=='learn') {
      if(pending.size){const feedback='空调指令处理中，请等待';update('failed',feedback);return {status:'failed',feedback}}
      const ack=waitMessage(f=>matchesAc(f,operation,params),10000)
      try{
        await publish(raw)
        update('sending','MQTT 已发布，等待设备应答；非空调运行状态')
        const response=await ack.promise
        if(response.status!=='received'){update(response.status,response.feedback);return response}
        if(response.fields.result!=='ok'){const feedback='设备拒绝：'+response.raw;update('rejected',feedback);return {status:'rejected',feedback}}
        if(operation==='clear'){
          update('sending','设备已应答清空，正在验证实际列表')
          const list=await acGroups()
          if(list.fields.ac_count!==0 || Object.keys(list.fields).some(k=>/^g[1-8]$/.test(k)&&list.fields[k]!=='FFFF'))throw Error('清空后设备列表仍包含码组，未确认清空')
        }
        const feedback=operation==='clear'?'设备清空已应答，列表确认为空；名称仅为槽位标签，重新学习后生效':'设备已应答接收指令；空调实际运行请现场确认'
        update('firmware_ok',feedback);return {status:'firmware_ok',feedback}
      }catch(error){ack.cancel();update('failed',error.message);return {status:'failed',feedback:error.message}}
    }
    if(target!=='airConditioner') {
      try {
        await publish(raw)
        const feedback='已发送 · 仅表示 MQTT 发布，不代表硬件执行'
        update('published',feedback)
        if(['led','clock'].includes(target)){const previous=queryTimers.get(target);clearTimeout(previous);timers.delete(previous);queryTimers.set(target,later(()=>{queryTimers.delete(target);publish(target+'=query').catch(error=>log(error.message))},250))}
        if(target==='airConditioner' && operation==='clear')later(()=>publish('ac=list').catch(error=>log(error.message)),250)
        return {status:'published',feedback}
      } catch(error) { update('failed',error.message);return {status:'failed',feedback:error.message} }
    }
    // IR learning is a protocol-specific multi-message workflow, not a generic ACK lane.
    if(pending.size) {const feedback='已有红外学习流程，请结束后再学习';update('failed',feedback);return {status:'failed',feedback}}
    let item
    const completed=new Promise(resolve=>{
      const finish=(status,feedback)=>{
        if(!pending.delete(item))return
        clearTimeout(item.timeout);timers.delete(item.timeout)
        update(status,feedback);resolve({status,feedback})
      }
      const timeout=()=>finish('timeout','21 秒内未收到有效学习结果；不自动重学')
      item={finish,armed:false,receive:message=>{
        if(!item.armed)return
        const f=message.fields
        if(matchesAc(f,'learn',params)) {
          if(f.result==='start') {
            if(!item.started){item.started=true;clearTimeout(item.timeout);timers.delete(item.timeout);item.timeout=later(timeout,21000)}
            update('learning','学习已开始，21 秒内对准模块按遥控器电源键')
          } else if(f.result==='ok'){item.savedAck=true;update('learning','固件已应答，等待保存后的设备码组列表');publish('ac=list').catch(error=>log(error.message))}
          else finish('rejected',message.raw)
        }
        if(message.types.includes('ac_learning') && f.group===params.group) {
          if(f.learnResult==='waiting'){update('learning','收到 FF FF，继续等待有效学习码（总等待 21 秒）');return}
          item.candidate=f.learnCode
          update('learning','收到学习码，正在查询设备保存的码组列表')
          publish('ac=list').catch(error=>log(error.message))
        }
        if(f.ac_count!==undefined && item.started){
          const code=f['g'+params.group]
          if(typeof code==='string' && /^[0-9a-f]{4}$/i.test(code) && code.toUpperCase()!=='FFFF' && (item.candidate===code.toUpperCase() || item.savedAck || code.toUpperCase()!==String(params.previousCode || '').toUpperCase()))finish('observed',`设备列表确认槽位 ${params.group} 已保存 ${code.toUpperCase()}；红外实际控制仍需实测`)
        }
      }}
      pending.add(item);item.timeout=later(timeout,21000)
    })
    try {item.armed=true;await publish(raw);if(pending.has(item))update('learning','已发布学习指令 · 等待专用学习流程')}
    catch(error){item.finish('failed',error.message)}
    return completed
  }
  function waitMessage(match,timeout=8000){
    let item,resolve
    const promise=new Promise(r=>resolve=r)
    const finish=(status,feedback,extra={})=>{if(!pending.delete(item))return;clearTimeout(item.timeout);timers.delete(item.timeout);resolve({status,feedback,...extra})}
    item={finish,receive:message=>{if(match(message.fields))finish('received','收到设备反馈',{fields:message.fields,raw:message.raw})}}
    pending.add(item);item.timeout=later(()=>finish('timeout','等待设备应答超时；未自动重发'),timeout)
    return {promise,cancel:()=>finish('failed','发布失败')}
  }
  async function acGroups(){
    const waiter=waitMessage(f=>Number.isInteger(f.ac_count)&&f.ac_count>=0&&f.ac_count<=8)
    try{await publish('ac=list');const result=await waiter.promise;if(result.status!=='received')throw Error(result.feedback);return result}
    catch(e){waiter.cancel();throw e}
  }
  function stop(){stopped=true;for(const complete of [...publications])complete(Error('连接已主动断开，未自动重发'));queryTimers.clear();generation++;loadGeneration++;loading=null;for(const t of timers)clearTimeout(t);timers.clear();failPending('连接已主动断开');subscribed=false;const previous=client;client=null;previous?.removeAllListeners();previous?.on('error',()=>{});previous?.end(true);handlers.connection?.({mqttConnected:false,mqttStatus:'disconnected'})}
  return {start,stop,command,acGroups,query:raw=>{try{return publish(validateQuery(raw))}catch(e){return Promise.reject(e)}},logs}
}
export const mqttService=createMqttService()
