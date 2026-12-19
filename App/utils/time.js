const OFFSET=8*3600000
const pad=n=>String(n).padStart(2,'0')
export function chinaParts(value) {
  const t=typeof value==='number'?value:Date.parse(value)
  if(!Number.isFinite(t))return null
  const d=new Date(t+OFFSET)
  return {year:d.getUTCFullYear(),month:pad(d.getUTCMonth()+1),day:pad(d.getUTCDate()),hour:pad(d.getUTCHours()),minute:pad(d.getUTCMinutes()),second:pad(d.getUTCSeconds())}
}
export function formatChinaTime(value,empty='暂无设备上报') {
  const p=chinaParts(value)
  return p?`${p.year}年${p.month}月${p.day}日 ${p.hour}:${p.minute}:${p.second}`:empty
}
export function parseChinaInput(date,time) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^\d{2}:\d{2}$/.test(time))return NaN
  const [y,m,d]=date.split('-').map(Number),[h,min]=time.split(':').map(Number)
  const value=Date.UTC(y,m-1,d,h,min)-OFFSET,p=chinaParts(value)
  return p && `${p.year}-${p.month}-${p.day}`===date && `${p.hour}:${p.minute}`===time?value:NaN
}
