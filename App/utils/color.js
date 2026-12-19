export function hsvToHex(h, s, v = 1) {
  h = ((h % 360) + 360) % 360; s = Math.max(0, Math.min(1, s)); v = Math.max(0, Math.min(1, v))
  const c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c
  const rgb = h < 60 ? [c,x,0] : h < 120 ? [x,c,0] : h < 180 ? [0,c,x] : h < 240 ? [0,x,c] : h < 300 ? [x,0,c] : [c,0,x]
  return '#' + rgb.map(n => Math.round((n + m) * 255).toString(16).padStart(2,'0')).join('').toUpperCase()
}
export function hexToHsv(hex) {
  const [r,g,b] = [1,3,5].map(i => parseInt(hex.slice(i,i+2),16) / 255)
  const max = Math.max(r,g,b), min = Math.min(r,g,b), d = max-min
  let h = d === 0 ? 0 : max === r ? 60 * (((g-b)/d) % 6) : max === g ? 60 * ((b-r)/d+2) : 60 * ((r-g)/d+4)
  return { h: (h+360)%360, s: max === 0 ? 0 : d/max, v: max }
}
export function pointToColor(x,y,radius) {
  return hsvToHex(Math.atan2(y,x) * 180 / Math.PI, Math.min(1, Math.hypot(x,y)/radius))
}
export function colorName(hex) {
  const {h,s,v} = hexToHsv(hex)
  if (v < .1) return '深色'
  if (s < .09) return '冷白'
  return h < 15 || h >= 345 ? '红色' : h < 42 ? '橙色' : h < 70 ? '黄色' : h < 150 ? '绿色' : h < 175 ? '薄荷绿' : h < 205 ? '青色' : h < 260 ? '蓝色' : h < 300 ? '紫色' : '粉色'
}
