// 通用目标模型，不区分品牌；范围与学习码映射由后续固件协议确认。
export const temperatureRange = Object.freeze({ min: 16, max: 31 })
export const modes = [{ id: 'auto', name: '自动', symbol: 'A' }, { id: 'cool', name: '制冷', symbol: '❄' }, { id: 'heat', name: '制热', symbol: '☀' }, { id: 'dry', name: '除湿', symbol: '◒' }, { id: 'fan', name: '送风', symbol: '≋' }]
export const fans = [{ id: 'auto', name: '自动' }, { id: 'low', name: '低风' }, { id: 'medium', name: '中风' }, { id: 'high', name: '高风' }]
export const verticalDirections = [{ id: 'up', name: '向上' }, { id: 'middle', name: '居中' }, { id: 'down', name: '向下' }, { id: 'auto', name: '自动摆风' }]
export const horizontalDirections = [{ id: 'left', name: '向左' }, { id: 'middle', name: '居中' }, { id: 'right', name: '向右' }, { id: 'auto', name: '左右摆风' }]
export const quickFeatures = [{ id: 'strong', name: '强力', symbol: 'ϟ' }, { id: 'sleep', name: '睡眠', symbol: '☾' }, { id: 'eco', name: '节能', symbol: '♧' }, { id: 'quiet', name: '静音', symbol: '◌' }, { id: 'light', name: '空调灯光', symbol: '☼' }, { id: 'display_temperature', name: '显示温度', symbol: '°' }]
export const moreFeatures = [{ id: 'auxiliary_heat', name: '辅助加热', symbol: '♨' }, { id: 'health', name: '健康模式', symbol: '♡' }, { id: 'ventilation', name: '空气交换', symbol: '⇄' }]
export const featureKeys = [...quickFeatures, ...moreFeatures].map(item => item.id)
export const defaultAcTarget = () => ({ power: true, temperature: 26, mode: 'cool', fanSpeed: 'auto', swingVertical: 'middle', swingHorizontal: 'middle', features: Object.fromEntries(featureKeys.map(key => [key, false])) })
export function isAcTarget(value) {
  return !!value && typeof value.power === 'boolean' && Number.isInteger(value.temperature) && value.temperature >= temperatureRange.min && value.temperature <= temperatureRange.max && modes.some(item => item.id === value.mode) && fans.some(item => item.id === value.fanSpeed) && verticalDirections.some(item => item.id === value.swingVertical) && horizontalDirections.some(item => item.id === value.swingHorizontal) && value.features && featureKeys.every(key => typeof value.features[key] === 'boolean')
}
export const defaultAcPresets = () => [
  { id: 'cool-quick', name: '快速制冷', target: { ...defaultAcTarget(), temperature: 24 } },
  { id: 'night', name: '夜间睡眠', target: { ...defaultAcTarget(), fanSpeed: 'low', features: { ...defaultAcTarget().features, sleep: true } } },
  { id: 'heat-quick', name: '快速制热', target: { ...defaultAcTarget(), temperature: 26, mode: 'heat', fanSpeed: 'high' } }
]
// encoding / codeGroupId 永远为空：没有学习数据，不生成占位十六进制码。
export const irLearning = Object.freeze({ strategy: 'firmware_decides', functions: Object.fromEntries([
  'power', 'mode_auto', 'mode_cool', 'mode_heat', 'mode_dry', 'mode_fan', 'temperature',
  'fan_auto', 'fan_low', 'fan_medium', 'fan_high', 'swing_up', 'swing_middle', 'swing_down', 'swing_auto',
  'swing_left', 'swing_right', 'swing_horizontal', ...featureKeys
].map(key => [key, Object.freeze({ status: 'unlearned', codeGroupId: null, encoding: null })])) })
