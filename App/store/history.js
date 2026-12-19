import { reactive,readonly } from 'vue'
import { createEnvironmentHistory } from '../services/environmentHistory.js'
const internal=reactive({status:'idle',error:'',revision:0})
export const historyState=readonly(internal)
export const environmentHistory=createEnvironmentHistory({changed:value=>Object.assign(internal,value)})
export function notifyNativeHistory(){internal.revision++}
export function initHistory(){
  // #ifdef APP-PLUS
  environmentHistory.init().catch(()=>{})
  // #endif
}
