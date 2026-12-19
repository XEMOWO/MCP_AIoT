<template>
 <view class="device-panel clock-control">
  <view class="panel-head"><view><text class="panel-title">网络时钟</text><text class="panel-status">继电器电源控制</text></view><switch :disabled="pending" :checked="preferences.clock.power" :color="brand.primaryColor" aria-label="网络时钟目标电源" @change="toggle" /></view>
  <view class="clock-orbit"><button class="clock-outline" :disabled="pending" aria-label="切换网络时钟目标电源" @click="setPower(!preferences.clock.power)"><text>◷</text><text>POWER</text></button></view>
  <text class="clock-state">{{state.clock.power===null?'等待设备反馈':state.clock.power?'电源已开启':'电源已关闭'}}</text>
  <text class="clock-target">目标{{preferences.clock.power?'开启':'关闭'}}</text><text v-if="feedback" class="clock-feedback" role="status">{{feedback}}</text>
 </view>
</template>
<script setup>
import brand from '../config/brand.json'
import {computed} from 'vue'
import {state,preferences,setPreference,control} from '../store/device.js'
const entry=computed(()=>state.commandHistory.find(r=>r.target==='clock'))
const pending=computed(()=>entry.value?.status==='sending')
const feedback=computed(()=>!entry.value || entry.value.cached?'':entry.value.status==='failed'?'操作未完成，请检查连接':pending.value?'正在提交':entry.value.status==='published' && state.clock.power!==preferences.clock.power?'等待设备反馈':'')
function setPower(on){if(pending.value)return;setPreference('clock','power',on);control('clock',on?'on':'off')}
function toggle(e){setPower(e.detail.value===true || e.detail.value==='true' || e.detail.value===1)}
</script>
<style scoped>
.clock-control{min-height:0;padding-bottom:24px}.clock-control .clock-orbit{width:160px;height:160px;margin:20px auto 16px}.clock-control .clock-outline{padding:0;line-height:1;min-height:0;margin:0;flex-shrink:0}.clock-target,.clock-feedback{display:block;text-align:center;font-size:12px;color:#71847a;margin-top:12px}.clock-feedback{color:#9a7141}.clock-outline:active{opacity:.8}
</style>
