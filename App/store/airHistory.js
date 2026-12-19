import {reactive,readonly} from 'vue'
import {createAirHistory} from '../services/airHistory.js'
const internal=reactive({status:'idle',error:'',revision:0})
export const airHistoryState=readonly(internal)
export const airHistory=createAirHistory({changed:value=>Object.assign(internal,value)})
export function notifyNativeAirHistory(){internal.revision++}
export function initAirHistory(){
 // #ifdef APP-PLUS
 airHistory.init().catch(()=>{})
 // #endif
}
