import { normalizeLedMode } from '../utils/telemetry.js'
import { defaultAcTarget, isAcTarget, modes, fans, temperatureRange } from '../config/airConditioner.js'
import { createControlLibrary } from './controlLibrary.js'
import { AIR_METRICS, airReadings, validReading, externalIssue } from '../config/environment.js'
import { matchesAc } from '../services/mqtt/protocol.js'
import {systemReadings} from '../services/systemDiagnostics.js'
// 独立状态模型：真实遥测、待发送意图、辅助缓存分别管理。
export const STORAGE_KEY = 'xiaoan-desktop-cache-v2'
// Firmware reports every 5 seconds; device expiry is independent of radar.
export const DEVICE_REPORT_INTERVAL_MS=5000
export const DEVICE_OFFLINE_TIMEOUT_MS=3*DEVICE_REPORT_INTERVAL_MS
export const statusLabels = Object.freeze({
  cached: '历史缓存 · 非实时反馈', sending: '正在发布', published: '已发送', learning: '学习中', observed: '收到状态反馈 · 非执行证明', firmware_ok: '固件流程返回 ok · 非空调运行状态', unconfirmed: '未确认', local_only: '本地预览 · 未发送', pending: '正在发布',
  acknowledged: '设备已应答', timeout: '未收到设备确认', rejected: '设备返回失败', failed: '发送失败'
})
export const targetLabels = Object.freeze({ led: 'RGB 灯带', airConditioner: '空调红外', clock: '彩屏时钟电源', radar: '人体存在查询', scene: 'STM32 场景' })
const clone = value => JSON.parse(JSON.stringify(value))
const defaults = () => ({ led: { on: true, rgb: '#65C9A5', brightness: 70, lastNonZeroBrightness: 70, effect: 'steady', speed: 5 }, airConditioner: defaultAcTarget(), clock: { power: false } })
const validRgb = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
const inRange = (value, min, max) => typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value >= min && value <= max
export function validCommand(target, action, params) {
  if (!params || typeof params !== 'object') return false
  if (target === 'led' && action === 'set') return typeof params.on === 'boolean' && validRgb(params.rgb) && inRange(params.brightness, 0, 100)
  if (target === 'clock' && action === 'power') return typeof params.power === 'boolean'
  if (target === 'airConditioner' && action === 'infrared') return typeof params.power === 'boolean' && inRange(params.temperature, temperatureRange.min, temperatureRange.max) && isAcTarget({ ...defaultAcTarget(), ...params, features: { ...defaultAcTarget().features, ...params.features } })
  return false
}
export function createDeviceModel({ reactive, readonly, storage, now, source, notify, sceneDefinitions, submit }) {
  const internal = reactive({
    deviceOnline: null, mqttConnected: false, lastSeen: null, lastUpdateTime: null,
    mqttStatus: 'disconnected', mqttError: '', clientId: '', logs: [], deviceMqtt: null, ntp: null, relay: null, acGroups: {}, acCount: null, acReceipt: null, deviceId: null, wifiConnected: null, hardwareVersion: null, firmwareVersion: null,
    led: { on: null, rgb: null, brightness: null, mode: null }, acLearning: null,
    airConditioner: { actualPower: null, lastCommand: null },
    presence: {value:null,lastSeen:null,auto:null,enter:null,leave:null,autoUpdatedAt:null}, clock: { power: null }, environment: { temperature: null, humidity: null, temperatureUpdatedAt: null, humidityUpdatedAt: null },
    air:{values:Object.fromEntries(AIR_METRICS.map(m=>[m.key,null])),updatedAt:{},sources:{},status:'waiting',lastValidAt:null,noDataAt:null,externalIssue:''},
    system:{values:{},updatedAt:{},lastUpdate:null}, commandHistory: [], commandChannel: { transportEnabled: false, pendingIds: [] }
  })
  const prefs = reactive(defaults())
  const cache = reactive({ restored: false, savedAt: null, saveError: false })
  const libraryModel = createControlLibrary({ reactive, readonly, persist, now })
  const setPreference = (target, field, value, save = true) => {
    const current = prefs[target]
    if (!current || !Object.prototype.hasOwnProperty.call(current, field)) return false
    const candidate = { ...current, [field]: value }
    const action = target === 'led' ? 'set' : target === 'clock' ? 'power' : 'infrared'
    if (target === 'led' && (!['steady','custom','breath','gradient','rainbow'].includes(candidate.effect) || !inRange(candidate.lastNonZeroBrightness,1,100) || !inRange(candidate.speed,1,10))) return false
    if (!validCommand(target, action, candidate)) return false
    current[field] = value
    if(target==='led' && field==='brightness' && value>0)current.lastNonZeroBrightness=value
    if (save) {if(target==='led')persistLed();else persist()}
    return true
  }
  try {
    const saved = storage.get(STORAGE_KEY)
    if (saved && [2,3].includes(saved.schemaVersion)) {
      for (const target of Object.keys(defaults())) {
        for (const field of Object.keys(defaults()[target])) {
          if (saved.preferences?.[target] && Object.prototype.hasOwnProperty.call(saved.preferences[target], field)) setPreference(target, field, saved.preferences[target][field], false)
        }
      }
      // 缓存记录只允许恢复本地预览；绝不从缓存恢复在线、遥测、发送或 ACK 状态。
      if (Array.isArray(saved.commandHistory)) internal.commandHistory = saved.commandHistory.filter(item =>
        item && typeof item.id === 'string' && typeof item.createdAt === 'string' && Number.isFinite(Date.parse(item.createdAt)) &&
        ['手机 App', 'Web 网页', 'AI 语音 / MCP'].includes(item.source) && Object.prototype.hasOwnProperty.call(targetLabels, item.target) &&
        typeof item.content === 'string' && item.status === 'local_only'
      ).slice(0, 30).map(item => ({ id: item.id, createdAt: item.createdAt, source: item.source, target: item.target, content: item.content.slice(0, 800), status: 'local_only', restoredFromCache: true }))
      if(Array.isArray(saved.auditHistory))internal.commandHistory=[...saved.auditHistory.filter(r=>r&&typeof r.id==='string'&&typeof r.content==='string'&&['手机 App','Web 网页','AI 语音 / MCP'].includes(r.source)&&Object.prototype.hasOwnProperty.call(targetLabels,r.target)&&Number.isFinite(Date.parse(r.createdAt))).slice(0,30).map(r=>({id:r.id,createdAt:r.createdAt,source:r.source,target:r.target,content:r.content.slice(0,800),feedback:String(r.feedback||'历史记录').slice(0,1000),status:'cached',restoredFromCache:true})),...internal.commandHistory].slice(0,30)
      libraryModel.restore(saved.library)
      cache.restored = true
      cache.savedAt = typeof saved.savedAt === 'string' ? saved.savedAt : null
    }
  } catch (error) { cache.saveError = true }
  internal.airConditioner.lastCommand = internal.commandHistory.find(item => item.target === 'airConditioner') || null
  function persist() {
    try {
      const savedAt = now().toISOString()
      storage.set(STORAGE_KEY, { schemaVersion: 3, savedAt, preferences: clone(prefs), commandHistory: clone(internal.commandHistory), library: libraryModel.snapshot(), ...(internal.commandHistory.some(r=>r.status!=='local_only')?{auditHistory:clone(internal.commandHistory.filter(r=>r.status!=='local_only').map(r=>({id:r.id,createdAt:r.createdAt,source:r.source,target:r.target,content:r.content,feedback:(r.restoredFromCache?'':statusLabels[r.status]+' / ')+(r.feedback||'')})))}:{}) })
      cache.savedAt = savedAt; cache.saveError = false
    } catch (error) { cache.saveError = true }
  }
  let ledCacheTimer=null
  function persistLed(){if(!ledCacheTimer)ledCacheTimer=setTimeout(()=>{ledCacheTimer=null;persist()},200)}
  function flushLedCache(){clearTimeout(ledCacheTimer);ledCacheTimer=null;persist()}
  const completions = new WeakMap()
  let sequence = 0
  function record(target, action, params, content) {
    const response = submit({ target, action, params: clone(params) })
    if (!['local_only','sending'].includes(response.status)) throw new Error('非法传输响应')
    const time = now()
    let id
    do { id = `${time.getTime()}-${++sequence}` } while (internal.commandHistory.some(item => item.id === id))
    const item = { id, createdAt: time.toISOString(), source: source(), target, content:response.raw || content, action, params: clone(params), status: response.status, restoredFromCache: false }
    internal.commandHistory.unshift(item)
    if(response.status==='sending')internal.commandChannel.pendingIds.push(id)
    internal.commandHistory = internal.commandHistory.slice(0, 30)
    if (target === 'airConditioner') internal.airConditioner.lastCommand = item
    if(target==='led')persistLed();else persist()
    const completion = response.begin?.((status,feedback) => {if(!['sending','learning'].includes(status))internal.commandChannel.pendingIds=internal.commandChannel.pendingIds.filter(key=>key!==id);const entry=internal.commandHistory.find(r=>r.id===id);if(entry){entry.status=status;entry.feedback=feedback;entry.updatedAt=now().toISOString();if(target==='led')persistLed();else persist()}if(status==='failed' && target!=='led')notify(feedback)})
    if(cache.saveError && target!=='led')notify('缓存保存失败')
    const view=readonly(item)
    completions.set(view,Promise.resolve(completion).then(result=>result || {status:view.status}))
    return view
  }
  function previewCommand(target, overrides = {}) {
    if (target === 'radar' && ['query','autoOn','autoOff'].includes(overrides.operation)) return record('radar', overrides.operation, overrides, '人体雷达控制')
    if (!['led', 'airConditioner', 'clock'].includes(target)) return null
    const action = target === 'led' ? 'set' : target === 'airConditioner' ? 'infrared' : 'power'
    let params = { ...clone(prefs[target]), ...overrides }
    if (!validCommand(target, action, params)) return null
    const mode = Object.fromEntries(modes.map(item => [item.id,item.name])), fan = Object.fromEntries(fans.map(item => [item.id,item.name]))
    const content = target === 'led' ? `灯带${params.on ? '开启' : '关闭'} / RGB ${params.rgb} / 亮度 ${params.brightness}%` : target === 'clock' ? `网络时钟电源${params.power ? '开启' : '关闭'}` : `红外${params.power ? '开机' : '关机'} / ${mode[params.mode]} / ${params.temperature}°C / ${fan[params.fanSpeed]} · 红外单向控制 · 执行状态以空调实际响应为准`
    return record(target, action, params, content)
  }
  function previewScene(id) {
    const scene = sceneDefinitions.find(item => item.id === id)
    if (!scene) return null
    return record('scene', 'apply', { sceneId: id, operation:scene.operation }, `scene=${scene.operation}`)
  }
  function resetPreferences() {
    Object.assign(prefs, defaults()); persist()
    notify(cache.saveError ? '偏好已重置；缓存保存失败' : '本地偏好已重置')
  }
  function clearHistory() {
    internal.commandHistory = []; internal.airConditioner.lastCommand = null; persist()
    notify(cache.saveError ? '记录已清空；缓存保存失败' : '本地记录已清空')
  }
  function applyAcPreset(key) {
    const preset = libraryModel.data.acPresets.find(item => item.id === key)
    if (!preset || !isAcTarget(preset.target)) return false
    Object.assign(prefs.airConditioner, clone(preset.target)); persist(); return true
  }
  function connectionChanged(values) { Object.assign(internal,values);if('mqttStatus' in values)internal.commandChannel.transportEnabled=values.mqttStatus==='ready' }
  function applyTelemetry(message) {
    if(!message.types.length)return
    const f=message.fields, time=new Date(Number.isFinite(message.receivedAt)?message.receivedAt:now().getTime()).toISOString()
    if(message.types.includes('system')){
      const values=systemReadings(f)
      for(const [key,value] of Object.entries(values)){internal.system.values[key]=value;internal.system.updatedAt[key]=time}
      if(Object.keys(values).length)internal.system.lastUpdate=time
      // System telemetry does not refresh any sensor or its freshness timestamp.
    }
    const finite=(v,a,b)=>typeof v==='number'&&Number.isFinite(v)&&v>=a&&v<=b
    const air=airReadings(f)
    if('M702_temp' in f || 'M702_hum' in f || f.air==='no_data')internal.air.externalIssue=externalIssue(f)
    const validAck=['ok','error','no_group','start'].includes(f.result)&&/^(temp|mode|fan|learn|clear|all|group[1-8])$/.test(f.ac || '')
    const valid=finite(f.SHT30_temp,-40,125)||finite(f.SHT30_hum,0,100)||Object.keys(air).length||f.air==='no_data'||['on','off'].includes(f.radar_auto)||[0,1].includes(f.presence)||[0,1].includes(f.relay)||['on','off'].includes(f.led)||['on','off'].includes(f.clock)||inRange(f.ac_count,0,8)||['ok','error','fail','disconnected'].includes(f.wifi)||['ok','error'].includes(f.mqtt)||typeof f.ntp==='string'||message.types.includes('selftest')||message.types.includes('ac_learning')||validAck||(['read','home','sleep','away'].includes(f.scene)&&['ok','error'].includes(f.result))
    if(!valid)return
    if(!internal.lastSeen || Date.parse(time)>=Date.parse(internal.lastSeen)){internal.deviceOnline=now().getTime()-Date.parse(time)<=DEVICE_OFFLINE_TIMEOUT_MS;internal.lastSeen=time;internal.lastUpdateTime=time}
    if(finite(f.SHT30_temp,-40,125)){internal.environment.temperature=f.SHT30_temp;internal.environment.temperatureUpdatedAt=time}
    if(finite(f.SHT30_hum,0,100)){internal.environment.humidity=f.SHT30_hum;internal.environment.humidityUpdatedAt=time}
    if(f.air==='no_data'){internal.air.status='no_data';internal.air.noDataAt=time}
    else if(Object.keys(air).length){for(const [key,value] of Object.entries(air)){internal.air.values[key]=value;internal.air.updatedAt[key]=time;internal.air.sources[key]=message.source || ('M702_temp' in f || 'M702_hum' in f?'air_query':'periodic')}internal.air.lastValidAt=time;internal.air.status='reporting';internal.air.noDataAt=null}
    if(message.types.includes('led')){
      if(['on','off'].includes(f.led))internal.led.on=f.led==='on'
      if(['r','g','b'].every(k=>Number.isInteger(f[k])&&finite(f[k],0,255)))internal.led.rgb='#'+['r','g','b'].map(k=>f[k].toString(16).padStart(2,'0')).join('').toUpperCase()
      if(Number.isInteger(f.brightness)&&finite(f.brightness,0,100))internal.led.brightness=f.brightness
      if(typeof f.mode==='string')internal.led.mode=normalizeLedMode(f.mode)
    }
    if([0,1].includes(f.presence)){internal.presence.value=f.presence;internal.presence.lastSeen=time}
    if(['on','off'].includes(f.radar_auto)){internal.presence.auto=f.radar_auto==='on';internal.presence.autoUpdatedAt=time;if(finite(f.enter,0,86400))internal.presence.enter=f.enter;if(finite(f.leave,0,86400))internal.presence.leave=f.leave}
    if(['on','off'].includes(f.clock))internal.clock.power=f.clock==='on'
    if([0,1].includes(f.relay)){internal.relay=f.relay;internal.clock.power=f.relay===1}
    if(Number.isInteger(f.ac_count)&&finite(f.ac_count,0,8)) {internal.acCount=f.ac_count;if(f.ac_count===0)internal.acLearning=null;internal.acGroups={};for(let i=1;i<=8;i++)if(typeof f['g'+i]==='string')internal.acGroups[i]=f['g'+i]}
    if(validAck){
      internal.acReceipt={...f,receivedAt:time}
      if(f.result!=='start'){
        const entry=internal.commandHistory.find(r=>r.target==='airConditioner' && r.status==='published' && now().getTime()-Date.parse(r.createdAt)<15000 && matchesAc(f,r.params.operation,r.params))
        if(entry && entry.params.operation!=='learn'){entry.status=f.result==='ok'?'firmware_ok':'rejected';entry.feedback=`设备返回 result=${f.result} · 非空调实际运行状态`;entry.updatedAt=time;persist()}
      }
    }
    if(f.ac==='learn' && f.result==='start' && inRange(f.group,1,8))internal.acLearning={group:f.group,result:'waiting',startedAt:time,endsAt:now().getTime()+21000}
    if(message.types.includes('ac_learning'))internal.acLearning={...internal.acLearning,group:f.group,result:f.learnResult,code:f.learnCode,receivedAt:time}
    if(['ok','error','fail','disconnected'].includes(f.wifi))internal.wifiConnected=f.wifi==='ok'
    if(typeof f.mqtt==='string')internal.deviceMqtt=f.mqtt
    if(typeof f.ntp==='string')internal.ntp=f.ntp
  }
  function sweep(){
    if(internal.lastSeen && now().getTime()-Date.parse(internal.lastSeen)>DEVICE_OFFLINE_TIMEOUT_MS)internal.deviceOnline=false
    if(internal.air.lastValidAt && internal.air.status!=='no_data'){
      const fresh=AIR_METRICS.filter(m=>!m.key.startsWith('M702_')).some(m=>internal.air.updatedAt[m.key] && now().getTime()-Date.parse(internal.air.updatedAt[m.key])<=m.freshness)
      internal.air.status=fresh?'reporting':'timeout'
    }
  }
  return { flushLedCache, waitForCommand: item=>completions.get(item) || Promise.resolve({status:item?.status}), connectionChanged, applyTelemetry, sweep, library: libraryModel.data, toggleFavoriteColor: libraryModel.toggleColor, saveAcPreset: libraryModel.savePreset, removeAcPreset: libraryModel.removePreset, saveTimer: libraryModel.saveTimer, removeTimer: libraryModel.removeTimer, applyAcPreset, state: readonly(internal), preferences: readonly(prefs), cache: readonly(cache), setPreference, previewCommand, previewScene, resetPreferences, clearHistory }
}
