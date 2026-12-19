// 型号仅用于设备详情；设备身份、版本由后续真实上报提供。
export const deviceConfig = Object.freeze({ model: 'X2', clockModule: 'AiPi-Clock-Mini', sensor: 'SHT30（内部） / M702B（外部）', communicationModule: 'WB2-01S' })
export const commandSources = Object.freeze(['手机 App', 'Web 网页', 'AI 语音 / MCP'])
export const colorPresets = Object.freeze([
  { name: '暖白', rgb: '#FFDDA0' }, { name: '冷白', rgb: '#E8F4FF' }, { name: '红色', rgb: '#FF0000' },
  { name: '橙色', rgb: '#FF8800' }, { name: '黄色', rgb: '#FFDD00' }, { name: '绿色', rgb: '#22CC55' },
  { name: '薄荷绿', rgb: '#65C9A5' }, { name: '青色', rgb: '#00D4DD' }, { name: '蓝色', rgb: '#3366FF' },
  { name: '紫色', rgb: '#9944EE' }, { name: '粉色', rgb: '#FF88BB' }
])
export const lightingEffects = Object.freeze([
  { id: 'steady', name: '常亮', available: true }, { id: 'breath', name: '呼吸', available: true },
  { id: 'gradient', name: '渐变', available: true }, { id: 'rainbow', name: '彩虹循环', available: true },
  { id: 'custom', name: '自定义颜色', available: true }
])
export { modes as acModes, fans as fanSpeeds } from './airConditioner.js'
