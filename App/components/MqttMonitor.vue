<template>
 <view class="card mqtt-monitor">
  <view class="monitor-top"><text class="card-title">MQTT 通信记录</text><text class="broker-pill" :class="{connected:state.mqttConnected}">{{state.mqttConnected?'已连接':'未连接'}} · {{history.items.length}}/50</text></view>
  <text v-if="history.error" class="inline-warning">记录暂时无法读取</text>
  <button class="link" @click="diagnosticsOpen=!diagnosticsOpen">{{diagnosticsOpen?'收起':'查看'}}后台采集诊断</button><CollectorDiagnostics v-if="diagnosticsOpen"/>
  <view class="monitor-follow"><text>{{following?'自动跟随最新消息':'已暂停自动跟随'}}</text><button class="link" @click="followLatest">{{following?'暂停跟随':'回到最新'}}</button></view>
  <scroll-view scroll-y class="monitor-scroll" :scroll-top="scrollTop" @scroll="onScroll" @touchmove.stop>
   <view v-if="!history.items.length" class="monitor-empty">暂无通信记录</view>
   <view v-for="entry in history.items" :key="entry.id" class="mqtt-entry" :class="[entry.direction,{failed:entry.publish_status==='failed'}]">
    <button class="entry-main" :aria-label="'展开通信详情 '+entry.id" :aria-expanded="detail===entry.id" @click="detail=detail===entry.id?null:entry.id">
     <view class="entry-header"><text class="direction-label">{{entry.direction==='tx'?'↑':entry.direction==='rx'?'↓':'·'}} {{categoryLabels[communicationCategory(entry)]}}</text><text class="entry-time">{{shortTime(entry.timestamp)}}</text><text class="entry-result">{{entry.direction==='tx'?(entry.publish_status==='failed'?'发送失败':'已下发'):entry.direction==='event'?'已记录':'已接收'}}</text></view>
     <text class="entry-summary">{{communicationSummary(entry)}}</text>
    </button>
    <view v-if="detail===entry.id" class="entry-detail"><text>{{formatTime(entry.timestamp)}}</text><text v-if="entry.topic" selectable>{{entry.topic}}</text><text selectable>{{displayPayload(entry.payload)}}</text><text v-if="entry.error" class="entry-error" selectable>{{safeError(entry.error)}}</text><text v-if="entry.retained">保留消息，不作为实时数据</text></view>
   </view>
  </scroll-view>
  <view class="monitor-bottom"><text>已下发不代表硬件执行</text><button class="link" @click="confirmClearMqttHistory">清空记录</button></view>
 </view>
</template>
<script setup>
import {ref,watch,nextTick,onMounted,onBeforeUnmount} from 'vue'
import CollectorDiagnostics from './CollectorDiagnostics.vue'
const diagnosticsOpen=ref(false)
import {onShow,onHide} from '@dcloudio/uni-app'
import {communicationSummary,communicationCategory,categoryLabels} from '../services/mqtt/summary.js'
import {formatChinaTime as formatTime,chinaParts} from '../utils/time.js'
import {state} from '../store/device.js'
import {mqttHistoryState as history,confirmClearMqttHistory,refreshMqttHistory} from '../store/mqttHistory.js'
const detail=ref(null),following=ref(true),scrollTop=ref(0)
const displayPayload=value=>String(value || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'')
function onScroll(e){if(e.detail.scrollTop>24)following.value=false}
async function latest(){scrollTop.value=1;await nextTick();scrollTop.value=0}
function followLatest(){if(following.value){following.value=false;return}following.value=true;detail.value=null;latest()}
watch(()=>history.items[0]?.id,()=>{if(following.value)latest()})
const shortTime=t=>{const p=chinaParts(t);return p?p.hour+':'+p.minute+':'+p.second:''}
const safeError=value=>String(value).replace(/[\u0000-\u001f\u007f]/g,' ')
let timer
function start(){clearInterval(timer);refreshMqttHistory();timer=setInterval(refreshMqttHistory,5000)}
onMounted(start);onShow(start);onHide(()=>clearInterval(timer))
onBeforeUnmount(()=>clearInterval(timer))
</script>
<style scoped>
.mqtt-monitor{padding:0;overflow:hidden;margin-top:12px;width:100%;min-width:0}.monitor-follow{display:flex;align-items:center;justify-content:space-between;padding:0 12px;font-size:11px;color:#718278}.monitor-follow .link{font-size:12px}.monitor-top{display:flex;justify-content:space-between;align-items:center;padding:12px;gap:6px}.broker-pill{font-size:10px;color:#718278;background:#eef2ef;padding:4px 7px;border-radius:5px}.broker-pill.connected{color:#226b58;background:#e9f5ef}.monitor-scroll{height:clamp(220px,42vh,360px);overscroll-behavior:contain;overflow-y:auto}.mqtt-entry{margin:0 10px 7px;background:#f3f8f5;border-radius:8px;border-left:3px solid #538a70;min-width:0}.mqtt-entry.rx{background:#f3f7fa;border-left-color:#648da9}.mqtt-entry.failed{border-left-color:#be6860}.entry-main{padding:9px 10px;text-align:left;background:transparent;border:0;line-height:1.4;min-height:58px;border-radius:0;width:100%}.entry-main::after{border:0}.entry-header{display:flex;align-items:center;gap:6px;font-size:10px;color:#7c8d83}.direction-label{font-size:11px;color:#386a54;flex:1;min-width:0}.entry-time,.entry-result{white-space:nowrap}.entry-summary{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:12px;color:#2b4738;margin-top:4px}.entry-detail{border-top:1px solid #e3ece5;padding:8px 10px;font-size:11px;line-height:1.5;overflow-wrap:anywhere;word-break:break-all}.entry-detail text{display:block;margin-top:4px}.entry-error{color:#af504b}.monitor-empty{padding:45px 10px;text-align:center;font-size:12px;color:#8a968f}.monitor-bottom{display:flex;justify-content:space-between;align-items:center;padding:0 12px;border-top:1px solid #edf1ee;font-size:10px;color:#819088}.monitor-bottom .link{font-size:12px}
</style>
