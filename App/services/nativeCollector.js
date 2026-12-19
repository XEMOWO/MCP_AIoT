import { mqttConfig } from './mqtt/config.js'
export const collectorState={supported:false,running:false,serviceState:'stopped',storageState:'initializing',storageError:'',mqttError:'',enabled:false,autoStart:false,connected:false,status:'initializing',lastSeen:0,error:'',notificationAllowed:true,batteryExempt:false}
const observers=new Set()
export function watchCollector(fn){observers.add(fn);return ()=>observers.delete(fn)}
const CLASS='com.multimodal.collector.TerminalBridge'
let native=false,context,visible=true,timer=null,consumer=null,started=false,snapshotNeeded=true
export function nativeCollectorAvailable(){
 if(native)return true
 // #ifdef APP-PLUS
 try{if(globalThis.plus?.android?.importClass){plus.android.importClass(CLASS);context=plus.android.runtimeMainActivity();native=true}}catch(e){collectorState.error='当前安装包未包含原生采集模块，请安装新版 APK'}
 // #endif
 return native
}
function invoke(method,...args){return plus.android.invoke(CLASS,method,...args)}
function parsed(method,...args){const value=invoke(method,...args);return typeof value==='string'?JSON.parse(value):value}
function status(value){if(value){Object.assign(collectorState,value);for(const fn of observers)fn(collectorState)}}
export function beginNativeCollector(callback){
 consumer=callback
 if(!nativeCollectorAvailable())return false
 try{
  const directory=plus.io.convertLocalFileSystemURL('_doc/').replace(/[\\/]$/,'')
  status(parsed('start',context,directory,JSON.stringify(mqttConfig)))
  if(collectorState.error && !collectorState.supported)throw Error(collectorState.error)
  started=true;invoke('setVisible',visible);snapshotNeeded=true;poll();schedule()
  // Notification permission is independent of whether Android permits starting FGS.
  const requestNotification=()=>{
   const build=plus.android.importClass('android.os.Build$VERSION')
   if(Number(build.SDK_INT)>=33 && !collectorState.notificationAllowed)plus.android.requestPermissions(['android.permission.POST_NOTIFICATIONS'],()=>poll(),()=>{})
  }
  if(typeof uni!=='undefined' && uni.showModal && !uni.getStorageSync('collector-guidance-v3')){
   uni.showModal({title:'开启后台数据采集',content:'采集服务会在通知栏显示运行状态。请允许通知；如需锁屏后继续采集，可在“我的”中设置电池优化和自启动。强制停止应用后需要重新打开。',showCancel:false,success:()=>{uni.setStorageSync('collector-guidance-v3',true);requestNotification()}})
  }else requestNotification()
  return true
 }catch(e){console.error('[TerminalCollector] bridge start',e.stack || e);status({serviceState:'failed',status:'failed',error:e.message});callback({type:'error',error:e.message});return true}
}
function poll(){
 if(!native || !visible || !started)return
 try{
  const result=parsed('poll',context);status(result.status)
  let snapshotAt=0
  if(snapshotNeeded){
   snapshotNeeded=false
   const groups=new Map()
   for(const row of parsed('snapshot',context)||[]){const key=row.receivedAt+'|'+(row.topic || '');if(!groups.has(key))groups.set(key,{...row,raw:[]});groups.get(key).raw.push(row.raw);snapshotAt=Math.max(snapshotAt,row.receivedAt)}
   for(const row of [...groups.values()].sort((a,b)=>a.receivedAt-b.receivedAt))consumer?.({type:'snapshot',...row,raw:row.raw.join(';'),persisted:true})
  }
  for(const event of result.events || [])if(event.type!=='message'||event.receivedAt>snapshotAt||/result=|IR learn/.test(event.raw))consumer?.(event)
  consumer?.({type:'status',...result.status})
 }catch(e){status({error:e.message})}
}
function schedule(){clearInterval(timer);timer=null;if(visible&&started)timer=setInterval(poll,200)}
export function setCollectorVisible(value){visible=value;if(native && started){if(value)status(parsed('ensureRunning',context));invoke('setVisible',value)}if(value){snapshotNeeded=true;poll()}schedule()}
export function publishNative(id,raw){const result=parsed('publish',id,raw);if(result.error)throw Error(result.error)}
export function queryNativeAir(){try{return Promise.resolve(parsed('queryAir'))}catch(e){return Promise.resolve({status:'failed',message:e.message})}}
export function enableCollector(enabled){if(native){status(parsed('setEnabled',context,enabled));poll()}}
export function setCollectorAutoStart(value){if(native){invoke('setAutoStart',context,value);poll()}}
export function pauseNativeCollector(){if(native)enableCollector(false)}
// Read full stacks only on explicit diagnostics access, never in the 200ms poll.
export function getCollectorDiagnostics(){try{return native?parsed('diagnostics'):[]}catch(e){return [{stage:'bridge_diagnostics',detail:e.message,stack:e.stack || ''}]}}
export function openCollectorSettings(kind){
 // #ifdef APP-PLUS
 try{
  const Intent=plus.android.importClass('android.content.Intent'),Uri=plus.android.importClass('android.net.Uri')
  const action=kind==='battery'?'android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS':kind==='notification'?'android.settings.APP_NOTIFICATION_SETTINGS':'android.settings.APPLICATION_DETAILS_SETTINGS'
  const intent=new Intent(action)
  if(kind==='notification')intent.putExtra('android.provider.extra.APP_PACKAGE',context.getPackageName())
  if(kind==='app')intent.setData(Uri.parse('package:'+context.getPackageName()))
  context.startActivity(intent)
 }catch{uni.showToast({title:'请在系统设置中打开应用管理',icon:'none'})}
 // #endif
}
