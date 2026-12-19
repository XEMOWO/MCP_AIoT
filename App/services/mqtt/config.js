export const mqttConfig = Object.freeze({ url: 'wss://broker.emqx.io:8084/mqtt', statusTopic: 'home/your-device/demo/status', systemTopic: 'home/your-device/demo/sys', commandTopic: 'home/your-device/demo/cmd', protocolVersion: 4, clean: true, keepalive: 30, connectTimeout: 10000, reconnectPeriod: 3000, resubscribe: false, queueQoSZero: false })
// One ID per platform and JS session: retries/reconnects keep it; another app/tab
// gets a different session nonce, even if it shares the same local preferences.
const sessionIds=new Map()
export function clientId(platform) {
  if(!sessionIds.has(platform)){
    let value
    // App installation identity is auxiliary local metadata, never device state.
    if(platform==='app')try{const saved=uni.getStorageSync('multimodal-mqtt-app-id-v1');if(/^mmt_app_[a-z0-9_]+$/.test(saved))value=saved}catch(_){}
    value ||= `mmt_${platform}_${Date.now().toString(36)}_${Array.from({length:16},()=>Math.floor(Math.random()*16).toString(16)).join('')}`
    if(platform==='app')try{uni.setStorageSync('multimodal-mqtt-app-id-v1',value)}catch(_){}
    sessionIds.set(platform,value)
  }
  return sessionIds.get(platform)
}
