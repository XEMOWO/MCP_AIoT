<template>
 <view class="system-diagnostics">
  <view class="row spread"><text class="card-title">STM32 运行状态</text><button class="link" :disabled="pending" @click="refresh">{{pending?'查询中':'刷新'}}</button></view>
  <text class="subtle block system-updated">{{fresh?'兼容协议真实数据':state.system.lastUpdate?'历史缓存 · 非实时状态':'当前固件未提供运行状态数据'}}{{state.system.lastUpdate?' · '+formatTime(state.system.lastUpdate):''}}</text>
  <text v-if="feedback" class="subtle block" role="status">{{feedback}}</text>
  <view class="system-main">
   <view class="system-tile"><text>CPU 占用率</text><text class="system-number">{{state.system.values.cpu===undefined?'—':state.system.values.cpu+'%'}}</text><progress v-if="state.system.values.cpu!==undefined" :percent="state.system.values.cpu" :show-info="false" activeColor="#175d52" stroke-width="4"/></view>
   <view class="system-tile"><text>MCU 运行时间</text><text class="system-number uptime">{{uptime}}</text></view>
   <view class="system-tile"><text>当前剩余堆内存</text><text class="system-number">{{memory(state.system.values.hf)}}</text></view>
   <view class="system-tile"><text>FreeRTOS 任务</text><text class="system-number">{{state.system.values.tasks ?? '—'}}</text></view>
  </view>
  <view class="detail-row"><text>MCU 主频</text><text>{{state.system.values.clk===undefined?'—':state.system.values.clk+' MHz'}}</text></view>
  <view class="detail-row"><text>复位原因</text><text :class="{watchdog}">{{state.system.values.rst===undefined?'—':resetReason(state.system.values.rst)}}</text></view>
  <view class="detail-row"><text>历史最低堆内存</text><text>{{memory(state.system.values.hm)}}</text></view>
  <button class="link system-expand" :aria-expanded="expanded" @click="expanded=!expanded">{{expanded?'收起诊断':'详细诊断 ›'}}</button>
  <view v-if="expanded"><view v-for="metric in detailMetrics" :key="metric[0]" class="detail-row"><text>{{metric[1]}}</text><text>{{state.system.values[metric[0]] ?? '—'}} {{state.system.values[metric[0]]===undefined?'':metric[2]}}</text></view><text class="subtle block">协议未提供堆总容量，不计算使用比例。</text></view>
 </view>
</template>
<script setup>
import {ref,computed,watch,onBeforeUnmount} from 'vue'
import {onShow,onHide} from '@dcloudio/uni-app'
import {state,formatTime} from '../store/device.js'
import {systemMetrics,resetReason} from '../services/systemDiagnostics.js'
const props=defineProps({active:{type:Boolean,default:true}})
const pending=ref(false),feedback=ref(''),expanded=ref(false),clock=ref(Date.now());let timer,tick,visible=true
const fresh=computed(()=>state.mqttConnected && state.deviceOnline===true && clock.value-Date.parse(state.system.lastUpdate)<=130000)
const detailMetrics=systemMetrics.filter(m=>['sd','ss','sw','ue','as','al','ml'].includes(m[0]))
const uptime=computed(()=>{const n=state.system.values.up;if(n===undefined)return '—';return `${Math.floor(n/86400)}天 ${Math.floor(n%86400/3600)}时 ${Math.floor(n%3600/60)}分`})
const memory=n=>n===undefined?'—':n+' B'
const watchdog=computed(()=>typeof state.system.values.rst==='string' && (parseInt(state.system.values.rst,16)&24)!==0)
function refresh(){feedback.value='最新协议未提供诊断查询；仅展示设备主动上报的兼容数据'}
watch(()=>state.system.lastUpdate,()=>{if(pending.value){clearTimeout(timer);pending.value=false;feedback.value='已收到诊断数据'}})
function start(){clearInterval(tick);clock.value=Date.now();if(visible && props.active)tick=setInterval(()=>clock.value=Date.now(),5000)}
watch(()=>props.active,start,{immediate:true});onShow(()=>{visible=true;start()});onHide(()=>{visible=false;clearInterval(tick)});onBeforeUnmount(()=>{clearTimeout(timer);clearInterval(tick)})
</script>
<style scoped>
.system-diagnostics{min-width:0}.system-updated{margin-top:6px;font-size:11px}.system-main{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:16px 0}.system-tile{padding:14px 12px;background:#f1f6f3;border-radius:10px;font-size:12px;min-height:100px;min-width:0}.system-number{display:block;font-size:24px;font-weight:550;margin:10px 0 4px;overflow-wrap:anywhere;line-height:1.4}.system-number.uptime{font-size:18px}.watchdog{color:#b06b17}.system-expand{width:100%;margin-top:10px}
</style>
