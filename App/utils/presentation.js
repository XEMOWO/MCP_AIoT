import {formatChinaTime,chinaParts} from './time.js'
export function conciseError(raw){const s=String(raw || '');return /timed? out|timeout/i.test(s)?'连接超时，正在重试':/abort|socket|connection|mqtt/i.test(s)?'网络连接中断，正在重试':'连接暂不可用，请稍后重试'}
export function formatNetworkTime(raw){
 const s=String(raw || '').replace(/[\u0000-\u001f\u007f]/g,'').trim()
 // Firmware ctime is already China wall time, irrespective of the phone timezone.
 const m=s.match(/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{1,2}) (\d{2}):(\d{2}):(\d{2}) (20\d{2})$/)
 let t
 if(m){
  const month=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].indexOf(m[1])+1
  const [, ,day,h,min,sec,year]=m
  t=Date.UTC(+year,month-1,+day,+h,+min,+sec)-8*3600000
  const p=chinaParts(t)
  if(+year<2020 || +h>23 || +min>59 || +sec>59 || +p.month!==month || +p.day!==+day)return '尚未同步'
 }else if(/^20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(s)){
  const [year,month,day,h,min,sec]=s.slice(0,19).split(/[-T:]/).map(Number),date=new Date(Date.UTC(year,month-1,day))
  if(date.getUTCFullYear()!==year || date.getUTCMonth()+1!==month || date.getUTCDate()!==day || h>23 || min>59 || sec>59)return '尚未同步'
  t=Date.parse(s)
 }
 else return '尚未同步'
 return Number.isFinite(t)&&new Date(t).getUTCFullYear()>=2020?formatChinaTime(t):'尚未同步'
}
