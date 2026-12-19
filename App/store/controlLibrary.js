import { defaultAcPresets, isAcTarget } from '../config/airConditioner.js'
const copy = value => JSON.parse(JSON.stringify(value))
export function createControlLibrary({ reactive, readonly, persist, now }) {
  const data = reactive({ favoriteColors: [], acPresets: defaultAcPresets(), timers: [] })
  let sequence = 0
  const id = prefix => { let key; do { key = `${prefix}-${now().getTime()}-${++sequence}` } while ([...data.acPresets,...data.timers].some(item => item.id === key)); return key }
  const validColor = value => typeof value === 'string' && /^#[0-9A-F]{6}$/i.test(value)
  const validName = value => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 24
  const validTimer = value => value && ['on','off'].includes(value.action) && typeof value.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value.time) && Array.isArray(value.weekdays) && value.weekdays.length <= 7 && value.weekdays.every(day => Number.isInteger(day) && day >= 0 && day <= 6) && new Set(value.weekdays).size === value.weekdays.length && typeof value.enabled === 'boolean' && isAcTarget(value.target)
  function restore(saved) {
    if (!saved || typeof saved !== 'object') return
    if (Array.isArray(saved.favoriteColors)) data.favoriteColors = [...new Set(saved.favoriteColors.filter(validColor).map(color => color.toUpperCase()))].slice(0,24)
    if (Array.isArray(saved.acPresets)) data.acPresets = saved.acPresets.filter(item => item && typeof item.id === 'string' && validName(item.name) && isAcTarget(item.target)).slice(0,20).map(item => ({ id: item.id, name: item.name.trim(), target: copy(item.target) })).filter((item,index,array) => array.findIndex(other => other.id === item.id) === index)
    if (Array.isArray(saved.timers)) data.timers = saved.timers.filter(item => item && typeof item.id === 'string' && validTimer(item)).slice(0,50).map(item => ({ id: item.id, action: item.action, time: item.time, weekdays: [...item.weekdays], enabled: item.enabled, target: { ...copy(item.target), power: item.action === 'on' }, status: 'local_only' })).filter((item,index,array) => array.findIndex(other => other.id === item.id) === index)
  }
  function toggleColor(color) {
    if (!validColor(color)) return false
    color = color.toUpperCase()
    const index = data.favoriteColors.indexOf(color)
    if (index >= 0) data.favoriteColors.splice(index,1)
    else { if (data.favoriteColors.length >= 24) return false; data.favoriteColors.push(color) }
    persist(); return true
  }
  function savePreset(name, target, key = '') {
    if (!validName(name) || !isAcTarget(target)) return false
    const index = data.acPresets.findIndex(item => item.id === key)
    if (key && index < 0 || !key && data.acPresets.length >= 20) return false
    const item = { id: key || id('preset'), name: name.trim(), target: copy(target) }
    if (index >= 0) data.acPresets.splice(index,1,item); else data.acPresets.push(item)
    persist(); return item.id
  }
  function removePreset(key) { const index = data.acPresets.findIndex(item => item.id === key); if (index < 0) return false; data.acPresets.splice(index,1); persist(); return true }
  function saveTimer(value, key = '') {
    if (!validTimer(value)) return false
    const index = data.timers.findIndex(item => item.id === key)
    if (key && index < 0 || !key && data.timers.length >= 50) return false
    const item = { id: key || id('timer'), action: value.action, time: value.time, weekdays: [...value.weekdays].sort(), enabled: value.enabled, target: { ...copy(value.target), power: value.action === 'on' }, status: 'local_only' }
    if (index >= 0) data.timers.splice(index,1,item); else data.timers.push(item)
    persist(); return item.id
  }
  function removeTimer(key) { const index = data.timers.findIndex(item => item.id === key); if (index < 0) return false; data.timers.splice(index,1); persist(); return true }
  return { data: readonly(data), restore, snapshot: () => copy(data), toggleColor, savePreset, removePreset, saveTimer, removeTimer }
}
