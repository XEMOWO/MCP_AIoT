import {computed} from 'vue'
import {ledDiagnostics} from '../services/mqtt/ledDiagnostics.js'
import { formatChinaTime } from '../utils/time.js'
import { reactive, readonly } from 'vue'
import { createDeviceModel } from './deviceModel.js'
import { scenes } from '../config/scenes.js'
import { mqttService } from '../services/mqtt/index.js'
import { createLedControl } from '../services/mqtt/ledControl.js'
import { environmentHistory,initHistory,notifyNativeHistory } from './history.js'
import { initMqttHistory, recordCommunication } from './mqttHistory.js'
import { encode } from '../services/mqtt/protocol.js'
import { createSceneControl } from '../services/sceneControl.js'
import {createAirQuery} from '../services/airQuery.js'
import {createAcQueue} from '../services/acQueue.js'
import {airHistory,initAirHistory,notifyNativeAirHistory} from './airHistory.js'
import {nativeCollectorAvailable,setCollectorVisible,queryNativeAir,collectorState} from '../services/nativeCollector.js'
function clientSource() {
  let value = '手机 App'
  // #ifdef H5
  value = 'Web 网页'
  // #endif
  return value
}
const model = createDeviceModel({ reactive, readonly,
  storage: { get: key => uni.getStorageSync(key), set: (key, value) => uni.setStorageSync(key, value) },
  now: () => new Date(), source: clientSource,
  notify: detail => uni.showToast({ title: String(detail).includes('未连接')?'设备未连接，请稍后重试':'操作未完成，请到设备诊断查看原因', icon: 'none' }), sceneDefinitions: scenes, submit: submitMqtt
})
export const { state, preferences, cache, setPreference, previewScene, resetPreferences, clearHistory, library, toggleFavoriteColor, saveAcPreset, removeAcPreset, applyAcPreset, saveTimer, removeTimer } = model
export { statusLabels, targetLabels } from './deviceModel.js'
export const formatTime=formatChinaTime
export const powerText = value => value === true ? '开启（设备上报）' : value === false ? '关闭（设备上报）' : '暂无数据'

let group,  telemetryTimer, ledTimer, ledOperation,appVisible=true
export const selectedGroup=reactive({value:0})
export const acListState=reactive({revision:0})
export function selectAcGroup(value){if(Number.isInteger(value)&&value>=0&&value<=8){group=value===0?undefined:value;selectedGroup.value=value}}
function submitMqtt(request) {
  const p=request.params, operation=p.operation || (request.target==='led'?(p.on?'set':'off'):request.target==='clock'?(p.power?'on':'off'):'temp')
  let raw
  try {raw=encode(request.target,operation,p)}catch(e){return {status:'sending',begin:update=>update('failed',e.message)}}
  return {status:'sending',raw,begin:update=>mqttService.command(raw,{target:request.target,operation,params:p,update:(status,feedback)=>update(status,raw+' → '+feedback)})}
}
let lastProbe=0
export function refreshDeviceStatus(){if(!appVisible)return;model.sweep();if(state.mqttConnected && state.mqttStatus==='ready' && (!state.lastSeen || Date.now()-Date.parse(state.lastSeen)>15000) && Date.now()-lastProbe>5000){lastProbe=Date.now();mqttService.query('status=query').catch(()=>{})}}
export function startMqtt(){if(!nativeCollectorAvailable()){initHistory();initAirHistory();initMqttHistory()}mqttService.start({communication:recordCommunication,connection:values=>{model.connectionChanged(values);if(values.mqttStatus==='ready' && !nativeCollectorAvailable())airQuery.connectionReady();if(values.mqttConnected===false){acQueue.cancel();ledControl.cancel();airQuery.connectionLost()}},message:message=>{message.receivedAt ??=Date.now();if(!message.nativeOwned && !message.persisted)airQuery.receive(message);model.applyTelemetry(message);if(!message.snapshot)sceneControl.receive(message);if(message.types.includes('led'))ledDiagnostics.record('reported',{...message.fields});
// #ifdef APP-PLUS
if(!message.nativeOwned && !message.persisted){environmentHistory.ingest(message);airHistory.ingest(message)}else if(message.persisted && !message.snapshot){notifyNativeHistory();notifyNativeAirHistory()}
// #endif
if(!message.snapshot && message.types.includes('ac_groups') && Number.isInteger(message.fields.ac_count) && message.fields.ac_count>=0 && message.fields.ac_count<=8)acListState.revision++
},log:logs=>model.connectionChanged({logs})});if(!telemetryTimer)telemetryTimer=setInterval(refreshDeviceStatus,1000)}
export function stopMqtt(){acQueue.cancel();sceneControl.stop();mqttService.stop();clearInterval(telemetryTimer);telemetryTimer=null;clearTimeout(ledTimer);ledOperation=null;ledControl.cancel();model.flushLedCache()}
export function flushLedPreferences(){model.flushLedCache()}
export {ledDiagnostics}
export const ledCommand=reactive({pendingCommand:null,commandStatus:'idle',pendingCount:0,inFlight:0,merged:0,dropped:0})
export const ledState={targetColor:computed(()=>preferences.led.rgb),targetBrightness:computed(()=>preferences.led.brightness),reportedColor:computed(()=>state.led.rgb),reportedBrightness:computed(()=>state.led.brightness),pendingCommand:computed(()=>ledCommand.pendingCommand),commandStatus:computed(()=>ledCommand.commandStatus)}
const ledControl=createLedControl({
  changed:values=>Object.assign(ledCommand,values),
  getState:()=>state.led, getPreferences:()=>preferences.led,
  send:(operation,params)=>model.waitForCommand(model.previewCommand('led',{...params,operation}))
})
export function control(target,operation,extra={}) {
  const requestedRoute=Object.prototype.hasOwnProperty.call(extra,'group')?extra.group:group
  if(target==='airConditioner')return acQueue.enqueue([{operation,...extra}],requestedRoute)
  if(sceneInternal.busy)sceneControl.interruptTarget(target)
  if(target==='led') {
    if(['on','off'].includes(operation)){clearTimeout(ledTimer);ledOperation=null}
    const params={...preferences.led,...extra}
    return ledControl.request(operation,params)
  }
  const params={operation,group,...extra}
  if(target==='clock' && ['on','off'].includes(operation))params.power=operation==='on'
  return model.previewCommand(target,params)
}
export function previewCommand(target,overrides={}) {
  if(target==='led')return control('led',['breath','gradient','rainbow'].includes(preferences.led.effect)?preferences.led.effect:'set',overrides)
  if(target==='airConditioner')return applyAcSettings()
  return model.previewCommand(target,overrides)
}
export function applyAcSettings(requestedGroup=group,settings=model.preferences.airConditioner){
  // Independent user commands; never include or retry the potentially toggling power key.
  return sendSettings({...settings},requestedGroup)
}
export function queueLedControl(operation='set',final=false,channel='color'){
 if(sceneInternal.busy)sceneControl.interruptTarget('led')
 return ledControl.request(operation,{...preferences.led},{throttle:!final,final,channel})
}
export async function queryAcGroups(){try{await mqttService.query('ac=list')}catch(e){uni.showToast({title:e.message,icon:'none'})}}

export const acBatchState=reactive({busy:false,message:''})
const acQueue=createAcQueue({connected:()=>state.mqttConnected && state.mqttStatus==='ready' && state.deviceOnline===true,list:()=>mqttService.acGroups(),send:p=>model.waitForCommand(model.previewCommand('airConditioner',p)),changed:v=>Object.assign(acBatchState,v)})
function sendSettings(p,requestedGroup){return acQueue.enqueue([{operation:'temp',value:p.temperature},{operation:'mode',value:p.mode},{operation:'fan',value:p.fanSpeed}],requestedGroup)}

export const connectionLabels={disconnected:'已断开',connecting:'连接中',subscribing:'订阅中',ready:'通信就绪',reconnecting:'正在重连',subscription_error:'订阅失败'}

export async function queryPresence(){
 const result=await model.waitForCommand(model.previewCommand('radar',{operation:'query'}))
 return result.feedback || result.status
}
export const waitForCommand=model.waitForCommand
export function queueAcBase(operation,value,requestedGroup=group){return acQueue.enqueue([{operation,value}],requestedGroup)}

const sceneInternal=reactive({busy:false,id:null,published:0,total:0,status:'idle',message:'',results:{}})
export const sceneState=readonly(sceneInternal)
const sceneControl=createSceneControl({definitions:scenes,connected:()=>state.mqttConnected && state.mqttStatus==='ready',learned:()=>state.acCount,
 send:(_command,scene)=>model.waitForCommand(model.previewScene(scene.id)),changed:values=>Object.assign(sceneInternal,values)})
export function executeScene(id){
 if(sceneInternal.busy)return Promise.resolve(null)
 acQueue.cancel()
 clearTimeout(ledTimer);ledOperation=null;ledControl.cancel()
 return sceneControl.execute(id)
}

export const stopScene=()=>sceneControl.stop()
export const airQueryState=reactive({pending:false,status:'idle',message:'',lastQueryAt:null})
const airQuery=createAirQuery({query:raw=>mqttService.query(raw),connected:()=>state.mqttConnected && state.mqttStatus==='ready',changed:value=>Object.assign(airQueryState,value)})
// Foreground polling is app-scoped, including Control/My. Native owns background sampling.
export const setDataPageActive=value=>{if(!nativeCollectorAvailable())airQuery.setPageActive(true)}
export const setAppActive=value=>{appVisible=value;setCollectorVisible(value);if(!nativeCollectorAvailable())airQuery.setAppActive(value);else if(!value){clearInterval(telemetryTimer);telemetryTimer=null}else if(!telemetryTimer)telemetryTimer=setInterval(refreshDeviceStatus,1000)}
export const queryAir=()=>nativeCollectorAvailable()?queryNativeAir():airQuery.request()
export async function queryAcStatus(){try{await mqttService.query('ac=query')}catch(e){uni.showToast({title:e.message,icon:'none'})}}
export const querySystem=()=>Promise.reject(Error('当前协议未提供运行状态查询'))
