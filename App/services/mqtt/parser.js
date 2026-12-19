// Keep identifiers and learned group words as strings (including leading zeroes).
const numeric = new Set(['up','cpu','clk','tasks','hf','hm','sd','ss','sw','ue','as','al','ml','SHT30_temp','SHT30_hum','M702_temp','M702_hum','eco2','ch2o','tvoc','pm25','pm10','presence','present','enter','leave','relay','r','g','b','brightness','speed','ac_count','group','groups','value'])
export function parseMessage(input) {
  const raw = String(input).trim(), fields = {}, errors = []
  // Actual WB2/STM32 payloads carry a C-string NUL terminator. Preserve raw for
  // diagnosis, strip ONLY terminal NUL bytes for parsing (never embedded bytes).
  const wire=raw.replace(/\u0000+$/,'').trim()
  if (wire === 'selftest') return { raw, fields, types:['selftest'], errors }
  // Firmware emits this asynchronous line without key=value framing.
  const learned=wire.match(/^IR learn OK slot=([1-8]):\s*([0-9a-f]{2})\s+([0-9a-f]{2})$/i)
  if(learned){const code=(learned[2]+learned[3]).toUpperCase();return {raw,fields:{group:Number(learned[1]),learnCode:code,learnResult:code==='FFFF'?'waiting':'ok'},types:['ac_learning'],errors}}
  if(/^IR learn\b/i.test(wire))return {raw,fields,types:[],errors:['malformed IR learning result: '+raw]}
  for (const part of wire.split(';')) {
    if (!part.trim()) continue
    const at = part.indexOf('=')
    if (at < 1) { errors.push(part); continue }
    const key = part.slice(0,at).trim(), value = part.slice(at+1).trim()
    if (!key || !value || Object.prototype.hasOwnProperty.call(fields,key) || ['__proto__','constructor','prototype'].includes(key)) { errors.push(part); continue }
    fields[key] = numeric.has(key) && /^-?(?:\d+\.?\d*|\.\d+)$/.test(value) ? Number(value) : value
  }
  const types=[]
  if (['up','rst','cpu','clk','tasks','hf','hm','sd','ss','sw','ue','as','al','ml','uid'].some(k=>k in fields)) types.push('system')
  if ('SHT30_temp' in fields || 'SHT30_hum' in fields) types.push('environment')
  if (['M702_temp','M702_hum','eco2','ch2o','tvoc','pm25','pm10','air'].some(k=>k in fields)) types.push('air')
  if ([0,1].includes(fields.presence)) types.push('radar')
  if ('radar_auto' in fields) types.push('radar_auto')
  if ('scene' in fields && 'result' in fields) types.push('scene_ack')
  if ('led' in fields) types.push('led')
  if ('clock' in fields || 'relay' in fields) types.push('clock')
  if ('ac_count' in fields || Object.keys(fields).some(k=>/^g[1-8]$/.test(k))) types.push('ac_groups')
  if ('ac' in fields && 'result' in fields) types.push('ac_ack')
  if ('wifi' in fields || 'mqtt' in fields) types.push('network')
  if ('ntp' in fields) types.push('ntp')
  if ('cmd' in fields && !('ac' in fields)) types.push('help')
  if (!Object.keys(fields).length && !errors.length) errors.push('empty message')
  return { raw, fields, types, errors }
}
