<template>
 <view v-if="compact" class="card presence-compact"><view class="row"><AppIcon name="radar"/><text>人体雷达</text><text class="subtle">{{state.presence.value===null?'等待数据':state.presence.value===1?'有人':'无人'}}</text></view><button class="link" @click="expanded=true">查询与联动 ›</button></view>
 <ControlSheet :open="!compact || expanded" title="雷达与设备联动" @close="expanded=false"><view class="sheet-content"><view class="control-card presence-card"><view class="row spread"><view><view class="row"><AppIcon name="radar"/><text class="card-title">人体雷达</text></view><text class="presence-value block">{{state.presence.value===null?'等待首次上报':state.presence.value===1?'有人':'无人'}}</text></view><button class="link" :disabled="busy" @click="query">{{busy?'发送中':'主动查询'}}</button></view>
  <text class="subtle block">最近检测：{{formatTime(state.presence.lastSeen)}}</text>
  
  <view><view class="row spread auto-row"><text class="control-label">设备自动联动</text><text class="pill neutral">{{state.presence.auto===null?'等待设备回复':state.presence.auto?'已开启':'已关闭'}}</text></view>
  <view class="auto-inputs"><view><text class="subtle">有人持续 / 秒</text><input type="number" v-model="enter" aria-label="雷达有人持续秒数"/></view><view><text class="subtle">无人持续 / 秒</text><input type="number" v-model="leave" aria-label="雷达无人持续秒数"/></view></view>
  <view class="row"><button class="btn secondary" @click="setAuto(true)">开启联动</button><button class="btn secondary" @click="setAuto(false)">关闭联动</button></view>
  <text v-if="state.presence.autoUpdatedAt" class="subtle block">设备参数：{{state.presence.enter ?? '—'}} / {{state.presence.leave ?? '—'}} 秒 · {{formatTime(state.presence.autoUpdatedAt)}}</text></view><text v-if="feedback" class="subtle block">{{feedback}}</text>
 </view></view></ControlSheet>
</template>
<script setup>
import {ref} from 'vue'
import AppIcon from './AppIcon.vue'
import ControlSheet from './ControlSheet.vue'
import {state,queryPresence,formatTime,control,waitForCommand} from '../store/device.js'
const busy=ref(false),feedback=ref(''),enter=ref('1'),leave=ref('5')
defineProps({compact:{type:Boolean,default:false}})
const expanded=ref(false)
async function query(){busy.value=true;try{const result=await queryPresence();feedback.value=/失败|未连接|超时/.test(result)?'查询未完成，请检查连接':'等待设备反馈'}finally{busy.value=false}}
async function setAuto(on){const a=Number(enter.value),b=Number(leave.value);if(on && (![a,b].every(n=>Number.isInteger(n)&&n>=1&&n<=86400))){feedback.value='请填写1～86400的整数秒数';return}const r=await waitForCommand(control('radar',on?'autoOn':'autoOff',on?{enter:a,leave:b}:{}));feedback.value=r.status==='published'?'等待设备反馈':r.feedback || '发送失败'}
</script>
<style scoped>
.presence-compact>.link{display:flex;align-items:center;justify-content:center;align-self:stretch;min-height:44px;line-height:1.4;padding:8px 4px;flex-shrink:0}
.auto-row{margin-top:22rpx}.auto-inputs{display:flex;gap:16rpx;margin:16rpx 0}.auto-inputs>view{flex:1;min-width:0}.auto-inputs input{padding:16rpx;background:#eff5f2;border-radius:10rpx;margin-top:8rpx;min-height:44px;box-sizing:border-box}.presence-card .btn{flex:1;min-width:0;font-size:24rpx}
</style>
