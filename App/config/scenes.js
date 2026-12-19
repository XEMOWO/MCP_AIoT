// Descriptions only. The MCU executes one scene command; App never fans it out.
export const scenes = [
  { id: 'study', operation:'read', name: '阅读', caption: '清晰的光，留给专注的你', icon: 'focus', tone: 'mint', commands: [
    { target: 'led', action: 'set', params: { on: true, rgb: '#FFFFFF', brightness: 90 }, summary: '灯带开启 · 白光 · 亮度 90%' },
    { target: 'airConditioner', action: 'infrared', params: { power: true, temperature: 25, mode: 'cool', fanSpeed: 'auto' }, summary: '空调红外：开机 / 制冷 / 25°C / 自动风速' },
    { target: 'clock', action: 'power', params: { power: true }, summary: '彩屏时钟继电器供电开启' }
  ] },
  { id: 'rest', operation:'home', name: '回家', caption: '调柔光线，让桌面慢下来', icon: 'home', tone: 'blue', commands: [
    { target: 'led', action: 'set', params: { on: true, rgb: '#FFDDA0', brightness: 50 }, summary: '灯带开启 · 暖白 · 亮度 50%' },
    { target: 'airConditioner', action: 'infrared', params: { power: true, temperature: 26, mode: 'cool', fanSpeed: 'low' }, summary: '空调红外：开机 / 制冷 / 26°C / 低风' },
    { target: 'clock', action: 'power', params: { power: true }, summary: '彩屏时钟继电器供电开启' }
  ] },
  { id: 'sleep', operation:'sleep', name: '睡眠', caption: '收起光亮，准备安心入睡', icon: 'moon', tone: 'lavender', commands: [
    { target: 'led', action: 'set', params: { on: false, rgb: '#FFDDA0', brightness: 15 }, summary: '灯带关闭' },
    { target: 'airConditioner', action: 'infrared', params: { power: true, temperature: 26, mode: 'cool', fanSpeed: 'low' }, summary: '空调红外：开机 / 制冷 / 26°C / 低风' },
    { target: 'clock', action: 'power', params: { power: false }, summary: '彩屏时钟继电器供电关闭' }
  ] },
  { id: 'away', operation:'away', name: '离开', caption: '离开桌面，也收好这一刻', icon: 'away', tone: 'sand', commands: [
    { target: 'led', action: 'set', params: { on: false, rgb: '#FFFFFF', brightness: 0 }, summary: '灯带关闭' },
    { target: 'airConditioner', action: 'infrared', params: { power: false, temperature: 26, mode: 'cool', fanSpeed: 'auto' }, summary: '空调红外：关机指令' },
    { target: 'clock', action: 'power', params: { power: false }, summary: '彩屏时钟继电器供电关闭' }
  ] }
]
