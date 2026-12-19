<template>
 <view class="page-shell v3-shell" :class="{'compact-shell':compact}">
  <view class="topbar"><view class="brand"><view class="brand-mark"><BrandLogo/></view><text>{{title || '智能控制终端'}}</text></view><view class="connection-summary"><text class="mqtt-summary">{{mqttStatusText(state)}}</text><view class="device-indicator" :class="{online:state.deviceOnline===true}"><view class="status-dot" :class="{idle:state.deviceOnline!==true}"/><text>{{connectionText}}</text></view></view></view>
  <view v-if="cache.saveError" class="inline-warning">本地偏好暂未保存</view><slot/>
 </view>
</template>
<script setup>
import {computed} from 'vue'
import BrandLogo from './BrandLogo.vue'
import {state,cache} from '../store/device.js'
import {mqttStatusText} from '../utils/connection.js'
defineProps({title:String,compact:Boolean,eyebrow:String,subtitle:String,showConnection:Boolean,footerNote:String})
const connectionText=computed(()=>state.deviceOnline===true?'设备在线':state.deviceOnline===false?'设备离线':'等待设备')
</script>
<style scoped>
.connection-summary{display:flex;flex-direction:column;align-items:flex-end;gap:4px;flex-shrink:0}.mqtt-summary{font-size:10px;color:#71847a}.topbar .brand{min-width:0}
</style>
