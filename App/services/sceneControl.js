import {encode} from './mqtt/protocol.js'
export function sceneCommands(scene){return [{target:'scene',operation:scene.operation,params:{},raw:encode('scene',scene.operation)}]}
// No App device command follows a scene, so later manual input cannot be
// overwritten by a delayed App scene step. MCU results are not execution proof.
export function createSceneControl({definitions,send,connected,learned=()=>null,changed=()=>{},timeout=10000}){
 const state={busy:false,id:null,published:0,total:1,status:'idle',message:'',results:{}}
 const waiting=new Map()
 const update=v=>{Object.assign(state,v);changed({...state,results:{...state.results}})}
 function save(id,status,message){const result={id,status,message,time:new Date().toISOString()};update({...(state.id===id?{status,message}:{}),results:{...state.results,[id]:result}});return result}
 async function execute(id){
  const scene=definitions.find(s=>s.id===id);if(!scene || state.busy)return null
  if(waiting.has(scene.operation))return state.results[id] || null
  if(!connected())return save(id,'failed','MQTT 未连接，场景未发送')
  update({busy:true,id,published:0,status:'sending',message:'正在发送一键场景'})
  const item={id,timer:null};waiting.set(scene.operation,item)
  try{
   const result=await send(sceneCommands(scene)[0],scene)
   if(result?.status!=='published'){waiting.delete(scene.operation);return save(id,'failed',result?.feedback || '场景发送失败')}
   update({published:1})
   if(!waiting.has(scene.operation))return state.results[id]
   item.timer=setTimeout(()=>{waiting.delete(scene.operation);save(id,'unconfirmed','已发送，未收到设备场景反馈；不自动重发')},timeout)
   return save(id,'published','已发送，等待设备返回结果')
  }catch(error){clearTimeout(item.timer);waiting.delete(scene.operation);return save(id,'failed','场景发送失败：'+error.message)}finally{update({busy:false})}
 }
 function receive(message){const f=message.fields,item=waiting.get(f.scene);if(!item || !['ok','error'].includes(f.result))return;clearTimeout(item.timer);waiting.delete(f.scene)
  const caveat=learned()===0?' · 未学习空调码，空调动作可能未执行；灯带和时钟以真实上报为准':' · 此回复不证明各设备实际动作，尤其空调需实测'
  save(item.id,f.result==='ok'?'firmware_ok':'rejected',`设备返回 scene=${f.scene};result=${f.result}`+caveat)
 }
 function stop(){for(const [key,item] of waiting){clearTimeout(item.timer);save(item.id,'unconfirmed','已停止本地等待；已发出的场景不能撤回');waiting.delete(key)}}
 return {state,execute,receive,stop,interruptTarget(){/* No queued scene device steps. */}}
}
