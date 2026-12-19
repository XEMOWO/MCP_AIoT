// Only documented MCU observations. Never fill an absent diagnostic with zero.
export const systemMetrics=Object.freeze([
 ['up','运行时间','秒'],['cpu','CPU 占用','%'],['clk','主频','MHz'],['tasks','任务数量',''],
 ['hf','当前堆剩余','B'],['hm','历史最低堆','B'],['sd','主任务栈剩余','B'],['ss','OLED 栈剩余','B'],['sw','灯带栈剩余','B'],
 ['ue','USART2 错误','次'],['as','AI Start','次'],['al','距 AI 串口消息','秒'],['ml','距 MCP 事件','秒']
])
export const maskIdentifier=value=>String(value).length>12?String(value).slice(0,4)+'…'+String(value).slice(-4):'已隐藏'
export function systemReadings(fields){
 const result={}
 for(const [key] of systemMetrics){const v=fields[key];if(typeof v==='number' && Number.isSafeInteger(v) && v>=0 && (key!=='cpu'||v<=100))result[key]=v}
 if(typeof fields.rst==='string' && /^[0-9a-f]{1,2}$/i.test(fields.rst))result.rst=fields.rst.toUpperCase()
 if(typeof fields.uid==='string' && /^[0-9a-f]{24}$/i.test(fields.uid))result.uid=maskIdentifier(fields.uid.toUpperCase())
 return result
}
export function resetReason(raw){
 if(typeof raw!=='string'||! /^[0-9a-f]{1,2}$/i.test(raw))return '暂无数据'
 const bits=parseInt(raw,16),labels=[[1,'上电复位'],[2,'复位脚'],[4,'软件复位'],[8,'独立看门狗'],[16,'窗口看门狗'],[32,'低功耗']].filter(([bit])=>bits&bit).map(([,label])=>label)
 if(bits&~63)labels.push('未知复位位')
 return labels.length?labels.join(' / '):'无已定义复位位'
}
export function redactDiagnosticPayload(raw){return String(raw).replace(/(^|;)uid=([^;\u0000]*)/g,(_all,prefix,id)=>prefix+'uid='+maskIdentifier(id))}
