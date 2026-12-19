<template>
 <PageShell title="我的">
  <view class="card profile-card"><view class="profile-logo"><BrandLogo/></view><view class="grow"><text class="profile-title">{{brand.appName}}</text><text class="subtle block">软件版本 {{brand.version}}</text></view></view>
  <BackgroundCollection/>
  <view class="card settings-card"><button class="settings-row" @click="detailsOpen=!detailsOpen"><AppIcon name="control"/><text class="grow">设备信息</text><text>›</text></button><view v-if="detailsOpen" class="details-card"><view v-for="item in details" :key="item.label" class="detail-row"><text class="muted">{{item.label}}</text><text>{{item.value}}</text></view></view><button class="settings-row" @click="diagnosticsOpen=true"><AppIcon name="data"/><text class="grow">连接诊断</text><text>›</text></button><button class="settings-row" @click="confirmReset"><AppIcon name="reset"/><text class="grow">重置控制偏好</text><text>›</text></button><button class="settings-row" @click="showAbout"><AppIcon name="info"/><text class="grow">关于{{brand.appName}}</text><text>›</text></button></view>
  <ControlSheet :open="diagnosticsOpen" title="连接诊断" @close="closeDiagnostics"><view class="sheet-content"><view class="detail-row"><text>MQTT 连接</text><text>{{mqttStatusText(state)}}</text></view><view class="detail-row"><text>最后设备上报</text><text>{{formatTime(state.lastSeen)}}</text></view><view class="connection-actions"><button class="btn secondary" @click="startMqtt">连接</button><button class="btn secondary" @click="stopMqtt">断开</button></view><CollectorDiagnostics v-if="diagnosticsOpen"/><button class="link" @click="showAdvanced">高级诊断信息</button></view></ControlSheet>
 </PageShell>
</template>
<script setup>
import {computed,ref} from 'vue'
import PageShell from '../../components/PageShell.vue'
import AppIcon from '../../components/AppIcon.vue'
import BrandLogo from '../../components/BrandLogo.vue'
import BackgroundCollection from '../../components/BackgroundCollection.vue'
import ControlSheet from '../../components/ControlSheet.vue'
import CollectorDiagnostics from '../../components/CollectorDiagnostics.vue'
import {formatNetworkTime} from '../../utils/presentation.js'
import {mqttStatusText} from '../../utils/connection.js'
import brand from '../../config/brand.json'
import {deviceConfig} from '../../config/device.js'
import {state,formatTime,resetPreferences,startMqtt,stopMqtt} from '../../store/device.js'
const detailsOpen=ref(false),diagnosticsOpen=ref(false)
const details=computed(()=>[{label:'Wi-Fi',value:state.wifiConnected===null?'等待数据':state.wifiConnected?'已连接':'未连接'},{label:'设备状态',value:state.deviceOnline===null?'等待数据':state.deviceOnline?'在线':'离线'},{label:'最后在线',value:formatTime(state.lastSeen)},{label:'空调学习组',value:state.acCount ?? '待查询'},{label:'网络时间',value:formatNetworkTime(state.ntp)}])
const info=(title,content)=>uni.showModal({title,content,showCancel:false,confirmColor:brand.primaryColor})
const showAbout=()=>info('关于'+brand.appName,brand.productName+'\n'+brand.englishName+'\n版本 '+brand.version)
const showAdvanced=()=>info('高级诊断信息','型号：'+deviceConfig.model+'\n通信模块：'+deviceConfig.communicationModule+'\n传感器：'+deviceConfig.sensor+'\n客户端：'+(state.clientId?state.clientId.slice(0,8)+'…'+state.clientId.slice(-4):'暂无')+'\n最近错误：'+(state.mqttError || '无')+'\n公共 Broker 不具备私有隔离。空气质量标签是项目自定义实时参考，不是官方 AQI 或国家标准达标评价；eCO₂ 是估算值。')
const confirmReset=()=>uni.showModal({title:'重置控制偏好',content:'恢复颜色、亮度和空调目标设置。不会清除环境历史或改变设备实际状态。',success:r=>{if(r.confirm)resetPreferences()}})
function closeDiagnostics(){diagnosticsOpen.value=false;}
</script>
