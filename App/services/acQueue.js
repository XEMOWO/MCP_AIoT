import {learnedAcGroups} from './acRouting.js'
// One lane for every AC action. Routes/settings are captured when queued.
export function createAcQueue({connected,list,send,changed=()=>{}}){
 let tail=Promise.resolve(),count=0,generation=0
 function enqueue(actions,route){
  if(count>=12)return Promise.resolve({status:'failed',message:'空调队列已满，请等待'})
  const epoch=generation
  const captured=actions.map(a=>({...a}));count++;changed({busy:true,message:'空调指令排队中'})
  const run=async()=>{
   const results=[];let total=0
   try{
    if(epoch!==generation || !connected())throw Error('设备离线或队列已取消，未发送')
    let groups
    if(captured.some(a=>['temp','mode','fan'].includes(a.operation))){
     const reply=await list();const fields=reply.fields
     groups=learnedAcGroups(Object.fromEntries(Array.from({length:8},(_,i)=>[i+1,fields['g'+(i+1)]])))
     if(!groups.length)throw Error('没有有效已学习码组')
     if(route && !groups.includes(route))throw Error('所选码组尚未学习')
    }
    const commands=captured.flatMap(a=>['temp','mode','fan'].includes(a.operation)?(route?[route]:groups).map(group=>({...a,group})):[{...a,group:route || undefined}])
    total=commands.length
    for(const command of commands){
     if(epoch!==generation || !connected())throw Error('连接中断或队列已取消，停止剩余指令')
     const result=await send(command);results.push({...command,...result})
     if(result.status!=='firmware_ok' && result.status!=='observed')throw Error(result.feedback || '设备未确认，停止剩余指令')
    }
    const message='设备已应答 '+results.length+'/'+total+' 条；实际红外效果请现场确认'
    changed({message});return {status:'firmware_ok',results,total,message}
   }catch(e){const success=results.filter(r=>['firmware_ok','observed'].includes(r.status)).length;const message=(total?'已确认 '+success+'/'+total+' 条；':'')+e.message+'；未自动重发';changed({message});return {status:success?'partial':'failed',results,total,message}}
   finally{count--;changed({busy:count>0})}
  }
  const result=tail.then(run);tail=result.catch(()=>{});return result
 }
 return {enqueue,cancel(){generation++}}
}
