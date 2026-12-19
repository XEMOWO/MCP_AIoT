<template>
 <PageShell class="dashboard-screen" title="智能控制终端">
  <AirQualityCards part="temperature" internal compact/><AirQualityCards part="temperature"/><AirQualityCards part="quality" compact dashboard/>
  <PresenceStatus compact/>
  <view class="section-head"><text class="section-title">快捷控制</text></view>
  <view class="quick-devices"><button v-for="device in devices" :key="device.id" class="card quick-device" @click="goControl(device.id)"><AppIcon :name="device.icon"/><text class="quick-title">{{device.name}}</text><text class="subtle">{{device.status}}</text></button></view>
  <view class="section-head"><text class="section-title">快捷场景</text><button class="link" @click="goScenes">全部场景 ›</button></view>
  <view class="home-scenes"><button v-for="scene in scenes" :key="scene.id" class="card home-scene" :disabled="sceneState.busy" @click="executeScene(scene.id)"><AppIcon :name="scene.icon"/><text>{{scene.name}}</text><text class="subtle">{{sceneState.id===scene.id?sceneLabel:'一键开启'}}</text></button></view>
  

 </PageShell>
</template>
<script setup>
import {computed} from 'vue'
import {onShow,onHide} from '@dcloudio/uni-app'
import PageShell from '../../components/PageShell.vue'
import AirQualityCards from '../../components/AirQualityCards.vue'
import PresenceStatus from '../../components/PresenceStatus.vue'
import AppIcon from '../../components/AppIcon.vue'
import {scenes} from '../../config/scenes.js'
import {state,sceneState,executeScene,setDataPageActive} from '../../store/device.js'
onShow(()=>setDataPageActive(true));onHide(()=>setDataPageActive(false))
const devices=computed(()=>[{id:'led',name:'RGB 灯带',icon:'light',status:state.led.on===null?'等待数据':state.led.on?'已开启':'已关闭'},{id:'ac',name:'空调',icon:'ac',status:'红外遥控'},{id:'clock',name:'网络时钟',icon:'clock',status:state.clock.power===null?'等待数据':state.clock.power?'已供电':'已断电'}])
const sceneLabel=computed(()=>({published:'等待设备反馈',firmware_ok:'设备已应答',rejected:'设备返回失败',unconfirmed:'等待确认',failed:'发送失败'})[sceneState.status] || (sceneState.busy?'发送中':'等待确认'))
function goControl(device){uni.setStorageSync('terminal-control-entry',device);uni.switchTab({url:'/pages/control/control'})}
const goScenes=()=>uni.switchTab({url:'/pages/scenes/scenes'})
</script>
