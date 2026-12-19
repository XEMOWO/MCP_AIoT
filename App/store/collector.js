import {reactive,readonly} from 'vue'
import {collectorState,watchCollector} from '../services/nativeCollector.js'
const state=reactive({...collectorState})
watchCollector(value=>Object.assign(state,value))
export const backgroundState=readonly(state)
export {enableCollector,setCollectorAutoStart,openCollectorSettings} from '../services/nativeCollector.js'
