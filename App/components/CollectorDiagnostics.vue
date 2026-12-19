<template>
 <view class="collector-diagnostics">
  <text class="card-title block">App 后台连接诊断</text>
  <view v-for="row in connectionRows" :key="row.label" class="detail-row"><text>{{row.label}}</text><text>{{row.value}}</text></view>
  <view class="detail-row"><text>原生服务</text><text>{{backgroundState.serviceState}}</text></view>
  <view class="detail-row"><text>历史数据库</text><text>{{backgroundState.storageState}}</text></view>
  <text v-if="backgroundState.storageError" class="diagnostic-error" selectable>{{backgroundState.storageError}}</text>
  <text v-if="state.mqttError || backgroundState.error" class="diagnostic-error" selectable>{{state.mqttError || backgroundState.error}}</text>
  <button class="link" @click="refresh">刷新启动诊断日志</button>
  <button class="link" @click="readObservations">外部采样原始报文与校验</button><text v-if="observationError" class="subtle block">{{observationError}}</text><scroll-view v-if="observations.length" scroll-y class="startup-log"><view v-for="row in observations" :key="row.timestamp" class="startup-entry"><text class="block">{{formatTime(row.timestamp)}} · {{row.quality==='suspect_zero_pair'?'疑似 0/0 占位，未采纳':row.quality==='no_data'?'设备无有效数据':row.quality}}</text><text selectable class="block">原始：{{row.raw}}</text><text selectable class="block">解析：{{row.parsed}}</text></view></scroll-view>
  <scroll-view v-if="rows.length" scroll-y class="startup-log">
   <view v-for="(row,index) in rows" :key="index" class="startup-entry"><text class="block">{{formatTime(row.time)}} · {{row.stage}}</text><text selectable class="block">{{row.detail}}</text><text v-if="row.stack" selectable class="block mono">{{row.stack}}</text></view>
  </scroll-view>
  <text v-else class="subtle block">当前没有原生启动日志；Android 安装包中可查看。</text>
  <button class="link" @click="commandsOpen=!commandsOpen">{{commandsOpen?'收起':'查看'}}控制命令状态</button>
  <scroll-view v-if="commandsOpen" scroll-y class="startup-log"><view v-for="entry in state.commandHistory.slice(0,20)" :key="entry.id" class="startup-entry"><text class="block">{{entry.target}} · {{entry.status}}</text><text selectable>{{entry.feedback}}</text></view></scroll-view>
 </view>
</template>
<script setup>
import {ref,computed} from 'vue'
import {backgroundState} from '../store/collector.js'
import {state,formatTime} from '../store/device.js'
import {getCollectorDiagnostics} from '../services/nativeCollector.js'
import {airHistory} from '../store/airHistory.js'
const observations=ref([]),observationError=ref('')
async function readObservations(){try{observations.value=await airHistory.observations();observationError.value=observations.value.length?'':'尚无外部采样诊断记录'}catch{observationError.value='请在 Android App 中读取本机采样诊断'}}
const rows=ref([]),commandsOpen=ref(false)
const connectionRows=computed(()=>[
 {label:'网络类型',value:backgroundState.networkType || '未知'},
 {label:'后台持续采集',value:!backgroundState.enabled?'已关闭':backgroundState.running?'原生服务运行中':'服务未运行，请返回 App 恢复'},
 {label:'MQTT 连接',value:backgroundState.connected?'已连接':'未连接'},
 {label:'最后写入 SQLite',value:backgroundState.lastWriteAt?formatTime(backgroundState.lastWriteAt):'尚无成功写入记录'},
 {label:'最近接收缺口（超过90秒）',value:backgroundState.gapStart?formatTime(backgroundState.gapStart)+' 至 '+formatTime(backgroundState.gapEnd):'尚未检测到；不代表历史完整'},
 {label:'历史同步',value:backgroundState.historySyncStatus || '仅本机记录；无独立历史源，缺口不能补录'},
 {label:'订阅 status / sys',value:backgroundState.subscribed?'已订阅':'未订阅'},
 {label:'重连次数 / 等待',value:`${backgroundState.reconnectAttempt ?? 0} / ${Math.ceil((backgroundState.retryDelay || 0)/1000)} 秒`},
 ...[['服务启动','serviceStartedAt'],['最近前台','foregroundAt'],['进入后台','backgroundAt'],['连接成功','connectedAt'],['连接断开','disconnectedAt'],['最近消息','lastMessageAt'],['PINGRESP','lastPingAt']].map(([label,key])=>({label,value:backgroundState[key]?formatTime(backgroundState[key]):'尚无记录'})),
 {label:'最近断开原因',value:backgroundState.disconnectReason || '尚无记录'}
])
function refresh(){rows.value=getCollectorDiagnostics()}
refresh()
</script>
<style scoped>
.collector-diagnostics{margin:14px 0}.diagnostic-error{display:block;color:#a14e41;font-size:12px;white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0}.startup-log{height:260px;max-width:100%;background:#f3f7f4;border-radius:8px}.startup-entry{padding:12px;font-size:11px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere;border-bottom:1px solid #e3ebe6}
</style>
