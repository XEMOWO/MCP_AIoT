// Separate sensor values and timestamps; never fall back across sensors.
export function homeEnvironment(state, internal=false) {
  return internal
    ? [{key:'SHT30_temp',name:'内部温度',unit:'°C',value:state.environment.temperature,updatedAt:state.environment.temperatureUpdatedAt,freshness:15000},
       {key:'SHT30_hum',name:'内部湿度',unit:'%',value:state.environment.humidity,updatedAt:state.environment.humidityUpdatedAt,freshness:15000}]
    : ['M702_temp','M702_hum'].map((key,i)=>({key,name:i?'外部湿度':'外部温度',unit:i?'%':'°C',value:state.air.values[key],updatedAt:state.air.updatedAt[key],freshness:130000}))
}
