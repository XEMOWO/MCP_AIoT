export function mqttStatusText(state){
 if(state.mqttConnected)return '已连接'
 return ({network_unavailable:'网络不可用',initializing:'初始化中',unsupported:'初始化中',connecting:'正在连接',subscribing:'正在连接',ready:'已连接',reconnecting:'正在重连',failed:'连接失败',subscription_error:'连接失败',disconnected:'已断开',paused:'已暂停'})[state.mqttStatus || state.status] || '初始化中'
}
