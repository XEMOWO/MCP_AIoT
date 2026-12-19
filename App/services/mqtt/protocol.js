const int=(v,a,b)=>Number.isInteger(v)&&v>=a&&v<=b
export function encode(target,operation,p={}) {
  if(target==='led') {
    if(['on','off','query'].includes(operation)) return `led=${operation}`
    if(operation==='brightness' && int(p.brightness,0,100)) return `led=brightness;value=${p.brightness}`
    if(operation==='set' && /^#[0-9a-f]{6}$/i.test(p.rgb) && int(p.brightness,0,100)) {const c=p.rgb.slice(1).match(/../g).map(v=>parseInt(v,16));return `led=set;r=${c[0]};g=${c[1]};b=${c[2]};brightness=${p.brightness}`}
    if(['breath','gradient','rainbow'].includes(operation)) {
      let raw=`led=${operation}`
      if(['breath','gradient'].includes(operation) && p.rgb!==undefined){if(!/^#[0-9a-f]{6}$/i.test(p.rgb))throw Error('颜色非法');const c=p.rgb.slice(1).match(/../g).map(v=>parseInt(v,16));raw+=`;r=${c[0]};g=${c[1]};b=${c[2]}`}
      if(p.brightness!==undefined){if(!int(p.brightness,0,100))throw Error('亮度范围 0–100');raw+=`;brightness=${p.brightness}`}
      if(p.speed!==undefined){if(!int(p.speed,1,10))throw Error('动画速度范围 1–10');raw+=`;speed=${p.speed}`}
      return raw
    }
  }
  if(target==='clock' && ['on','off','toggle','query'].includes(operation)) return `clock=${operation}`
  if(target==='radar' && operation==='query')return 'radar=query'
  if(target==='radar' && operation==='autoOff')return 'radar=auto;off'
  if(target==='radar' && operation==='autoOn' && int(p.enter,1,86400) && int(p.leave,1,86400))return `radar=auto;on;enter=${p.enter};leave=${p.leave}`
  if(target==='air' && operation==='query')return 'air=query'
  if(target==='scene' && ['read','home','sleep','away'].includes(operation))return `scene=${operation}`
  if(target==='airConditioner') {
    if(['list','query','clear'].includes(operation)) return `ac=${operation}`
    const group=p.group
    if(['on','off'].includes(operation) && group===0) return `ac=${operation}`
    if(group!==undefined && !int(group,1,8)) throw Error('请选择 1–8 号码组')
    if(operation==='learn' && group===undefined)throw Error('学习请选择码组')
    if(['on','off','learn'].includes(operation)) return `ac=${operation}`+(group===undefined?'':`;group=${group}`)
    let value=p.value
    if(operation==='fan' && value==='medium') value='mid'
    if(operation==='temp' && int(value,16,31) || operation==='mode' && ['auto','cool','heat','dry','fan'].includes(value) || operation==='fan' && ['auto','low','mid','high'].includes(value)) return `ac=${operation};value=${value}`+(group===undefined?'':`;group=${group}`)
  }
  if(['status','sensor','env','net','ntp'].includes(target) && operation==='query')return `${target}=query`
  if(target==='system' && operation==='help')return 'help'
  throw Error('固件协议不支持此指令')
}
// Only documented query forms may bypass the command/confirmation queue.
export function validateQuery(raw){
  if(!['status=query','sensor=query','env=query','net=query','ntp=query','radar=query','air=query','air','led=query','clock=query','ac=list','ac=query','help'].includes(raw))throw Error('非查询或协议未定义的指令，已阻止发送')
  return raw
}
export const initialQueries=['status=query','led=query','clock=query','ac=list','net=query','radar=query']
export function matchesAc(f,op,p) {
  if(!f.ac || !f.result) return false
  if(['clear','learn'].includes(op))return f.ac===op && (op==='clear' || f.group===p.group)
  if(p.group===undefined) {
    if(['on','off'].includes(op))return f.cmd===op && f.ac==='all'
    return f.ac===op && (f.group===undefined || f.group===1) && String(f.value)===String(op==='fan'&&p.value==='medium'?'mid':p.value)
  }
  if(['on','off'].includes(op)) return f.cmd===op && (p.group===0 ? f.ac==='all' : f.ac===`group${p.group}`)
  return f.ac===op && f.group===p.group && (op==='learn' || String(f.value)===String(op==='fan'&&p.value==='medium'?'mid':p.value))
}
