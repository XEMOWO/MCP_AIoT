import {parseMessage} from './parser.js'
import {normalizeLedMode} from '../../utils/telemetry.js'
export const communicationCategory=entry=>entry.category || (entry.direction==='tx'?'command':entry.direction==='event'?'connection':'telemetry')
export const categoryLabels={command:'App发布命令',telemetry:'设备状态上报',reply:'设备指令回复',connection:'MQTT连接事件',parse_error:'数据解析错误',storage_error:'本地存储错误'}
export function communicationSummary(entry){
 entry={...entry,payload:String(entry.payload || '').replace(/[\u0000-\u001f\u007f]/g,'')} 
 const category=communicationCategory(entry)
 if(category==='connection'){const {fields}=parseMessage(entry.payload);return 'MQTT：'+(({ready:'已连接并订阅',connecting:'正在连接',disconnected:'连接中断'})[fields.mqtt] || '连接事件')}
 if(category==='parse_error')return '设备报文部分字段格式异常，原文见详情'
 if(category==='storage_error')return '本地通信记录保存异常，已恢复后补记'
 const {fields:f}=parseMessage(entry.payload),rx=entry.direction==='rx'
 const mode={set:'常亮',static:'常亮',steady:'常亮',breath:'呼吸',gradient:'渐变',rainbow:'彩虹循环',off:'关闭',none:'常亮'}
 if(rx){
  if(['cpu','hf','tasks','up'].some(k=>f[k]!==undefined))return 'STM32系统诊断更新'
  if(f.scene!==undefined)return `场景设备回复：${({read:'阅读',home:'回家',sleep:'睡眠',away:'离开'})[f.scene] || '未知场景'} · ${({ok:'已应答',fail:'设备拒绝'})[f.result] || '已接收'}`
  if(f.air==='no_data')return 'M702B：暂无有效数据'
  const environment=[]
  if(typeof f.SHT30_temp==='number')environment.push(`内部${f.SHT30_temp}℃`)
  if(typeof f.SHT30_hum==='number')environment.push(`内部湿度${f.SHT30_hum}%`)
  if(environment.length)return 'SHT30上报：'+environment.join('、')
  if(['M702_temp','M702_hum','eco2','ch2o','tvoc','pm25','pm10'].some(k=>typeof f[k]==='number'))return 'M702B外部环境与空气指标 · 查看详情'
  if(f.result!==undefined)return `空调固件回执：${f.result} · 非实际运行状态`
  if(f.led!==undefined)return `灯带状态：${f.led==='on'?'开启':f.led==='off'?'关闭':'收到反馈'}${f.brightness!==undefined?' · '+f.brightness+'%':''}${mode[normalizeLedMode(f.mode)]?' · '+mode[normalizeLedMode(f.mode)]:''}`
  if(f.clock!==undefined || f.relay!==undefined)return '时钟供电：'+(f.clock==='on'||f.relay===1?'开启':f.clock==='off'||f.relay===0?'关闭':'收到反馈')
  if(f.radar_auto!==undefined)return '雷达自动联动：'+(f.radar_auto==='on'?'开启':'关闭')
  if([0,1].includes(f.presence))return '人体检测：'+(f.presence?'有人':'无人')
  if(f.ac_count!==undefined)return `学习组：${f.ac_count}组`
  if(f.wifi!==undefined || f.mqtt!==undefined)return '设备网络状态上报'
  if(f.ntp!==undefined)return '设备网络时间上报'
  return '设备消息 · 查看详情'
 }
 const names={on:'开启',off:'关闭',set:'颜色设置',brightness:'亮度设置',breath:'呼吸灯',gradient:'渐变灯',rainbow:'彩虹灯',query:'状态查询',temp:'温度设置',mode:'模式设置',fan:'风速设置',auto:'自动联动',list:'学习组查询',learn:'红外学习',clear:'清除学习组'}
 if(f.scene)return '一键场景：'+({read:'阅读',home:'回家',sleep:'睡眠',away:'离开'})[f.scene]
 const key=['led','clock','ac','radar','air','net','status','sensor','env','ntp'].find(k=>f[k]!==undefined)
 const target={led:'灯带',clock:'时钟电源',ac:'空调',radar:'人体雷达',air:'M702B',net:'网络',status:'设备',sensor:'环境',env:'环境',ntp:'网络时间'}[key]
 return key?`${target}：${names[f[key]] || '控制/查询'}${f.value!==undefined?' · '+f.value:''}${entry.publish_status==='failed'?' · 发送失败':''}`:'App消息 · 查看详情'
}
