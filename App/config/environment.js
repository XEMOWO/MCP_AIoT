// Wire names are deliberately distinct: an external value never substitutes SHT30.
export const AIR_METRICS=Object.freeze([
 {key:'M702_temp',name:'外部温度',unit:'℃',min:-40,max:125,freshness:130000},
 {key:'M702_hum',name:'外部湿度',unit:'%',min:0,max:100,freshness:130000},
 {key:'eco2',name:'eCO₂',unit:'ppm',min:0,max:100000,freshness:15000},
 {key:'ch2o',name:'甲醛 CH₂O',unit:'μg/m³',min:0,max:1000000,freshness:15000},
 {key:'tvoc',name:'TVOC',unit:'μg/m³',min:0,max:1000000,freshness:15000},
 {key:'pm25',name:'PM2.5',unit:'μg/m³',min:0,max:1000000,freshness:15000},
 {key:'pm10',name:'PM10',unit:'μg/m³',min:0,max:1000000,freshness:15000}
])
export const validReading=(value,min,max)=>typeof value==='number' && Number.isFinite(value) && value>=min && value<=max
// A simultaneous 0°C / 0% pair has no validity bit in the current wire protocol.
// Quarantine this ambiguous pair, not all zero temperatures (0°C + 50% is valid).
export function externalIssue(fields){return fields.air==='no_data'?'no_data':fields.M702_temp===0&&fields.M702_hum===0?'suspect_zero_pair':''}
export function airReadings(fields){return fields.air==='no_data'?{}:Object.fromEntries(AIR_METRICS.filter(m=>validReading(fields[m.key],m.min,m.max)&&(!m.key.startsWith('M702_')||!externalIssue(fields))).map(m=>[m.key,fields[m.key]]))}
