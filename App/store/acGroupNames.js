import {reactive} from 'vue'
import {mqttConfig} from '../services/mqtt/config.js'
import {createAcGroupNames} from '../services/acGroupNames.js'
// This app has one configured device route. Do not use the per-session ClientID.
const repository=createAcGroupNames({deviceKey:mqttConfig.url+'|'+mqttConfig.commandTopic,storage:{get:key=>uni.getStorageSync(key),set:(key,value)=>uni.setStorageSync(key,value)}})
const names=reactive(repository.snapshot())
export const acGroupName=group=>names[group] || '码组'+group
function commit(snapshot){for(const key of Object.keys(names))delete names[key];Object.assign(names,snapshot)}
export function saveAcGroupName(group,value){commit(repository.set(group,value))}
export function resetAcGroupName(group){commit(repository.reset(group))}
