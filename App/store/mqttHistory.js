import { reactive,readonly } from 'vue'
import { createMqttHistory } from '../services/mqttHistory.js'
const internal=reactive({status:'idle',error:'',items:[],backend:'Android SQLite'})
let preview=false
// #ifdef H5
preview=true
// #endif
export const mqttHistoryState=readonly(internal)
let storageFailure=null
export const mqttHistory=createMqttHistory({preview,storage:{get:key=>uni.getStorageSync(key),set:(key,value)=>uni.setStorageSync(key,value)},changed:value=>{
 Object.assign(internal,value)
 if(value.status==='error')storageFailure=value.detailError || value.error
 else if(value.status==='ready' && storageFailure){const error=storageFailure;storageFailure=null;setTimeout(()=>recordCommunication({direction:'event',category:'storage_error',topic:'',payload:'storage=recovered',error,timestamp:Date.now()}),0)}
}})
export function initMqttHistory(){return mqttHistory.init().catch(()=>{})}
export function recordCommunication(entry){mqttHistory.append(entry).catch(()=>{})}
export function refreshMqttHistory(){return mqttHistory.refresh().catch(()=>{})}
export function confirmClearMqttHistory() {
  uni.showModal({title:'清空 MQTT 通信记录',content:'仅删除本机最多 50 条 MQTT 收发记录，不影响温湿度历史、控制偏好和设备状态。',confirmText:'清空记录',success:async result=>{
    if(!result.confirm)return
    try{await mqttHistory.clear();uni.showToast({title:'通信记录已清空',icon:'none'})}
    catch{uni.showToast({title:'清空失败，请检查本地数据库',icon:'none'})}
  }})
}
