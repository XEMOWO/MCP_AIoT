import {airReadings,externalIssue} from '../config/environment.js'
// One request at a time; foreground data page only; no replay on reconnect.
export function createAirQuery({query,connected,changed=()=>{},now=()=>Date.now(),interval=30000,timeout=10000}){
 let appActive=true,pageActive=false,timer=null,pending=null,lastSent=-Infinity
 const state={pending:false,status:'idle',message:'',lastQueryAt:null,lastFailureAt:0}
 const update=v=>{Object.assign(state,v);changed({...state})}
 function finish(status,message){if(!pending)return;clearTimeout(pending.timer);const resolve=pending.resolve;pending=null;update({pending:false,status,message,...(['timeout','failed','no_data'].includes(status)?{lastFailureAt:now()}:status==='received'?{lastFailureAt:0}:{})});resolve({status,message})}
 function stopTimer(){clearInterval(timer);timer=null}
 function schedule(){stopTimer();if(appActive && pageActive){request();timer=setInterval(request,interval)}}
 function request(){
  if(pending)return pending.promise
  if(!appActive || !pageActive)return Promise.resolve({status:'inactive',message:'数据页不在前台'})
  if(!connected())return Promise.resolve({status:'offline',message:'MQTT 未连接，未发送查询'})
  if(now()-lastSent<interval)return Promise.resolve({status:'limited',message:'查询间隔内，保留最近真实数据'})
  let resolve;const promise=new Promise(r=>resolve=r)
  pending={promise,resolve,timer:setTimeout(()=>finish('timeout','空气查询未收到反馈'),timeout)}
  lastSent=now();update({pending:true,status:'sending',message:'正在查询外部温湿度',lastQueryAt:lastSent})
  // A synchronous/mock response can arrive before the publish callback.
  Promise.resolve().then(()=>query('air=query')).then(()=>{if(pending)update({status:'waiting',message:'已发送，等待设备空气数据'})}).catch(e=>finish('failed','空气查询发送失败：'+e.message))
  return promise
 }
 function receive(message){
  if(!message.types.includes('air'))return
  const values=airReadings(message.fields),external='M702_temp' in values || 'M702_hum' in values
  if(pending && externalIssue(message.fields)){message.source='air_query';finish('no_data','外部温湿度数据待核实，保留最近有效采样');return}
  message.source=pending && external?'air_query':'periodic'
  if(pending && (message.fields.air==='no_data' || external))finish(message.fields.air==='no_data'?'no_data':'received',message.fields.air==='no_data'?'暂无有效数据':'已收到外部环境数据')
 }
 return {state,request,receive,connectionReady(){lastSent=-Infinity;return request()},setPageActive(value){pageActive=value;if(!value)finish('unconfirmed','页面离开，停止等待');schedule()},setAppActive(value){appActive=value;if(!value)finish('unconfirmed','App进入后台，停止等待');schedule()},connectionLost(){finish('unconfirmed','连接已断开，未自动重放查询')},dispose(){stopTimer();finish('unconfirmed','查询已停止')}}
}
