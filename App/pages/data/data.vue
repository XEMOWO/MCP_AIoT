<template>
 <PageShell title="环境数据">
  <scroll-view scroll-x class="analysis-nav"><view class="segment analysis-tabs"><button v-for="item in tabs" :key="item.id" :class="{selected:tab===item.id}" @click="tab=item.id">{{item.label}}</button></view></scroll-view>
  <view v-show="tab==='compare'"><EnvironmentComparison/></view>
  <view v-show="tab==='air'"><EnvironmentHistory dataset="air"/></view>
  <view v-show="tab==='system'" class="card system-card"><SystemDiagnostics :active="tab==='system'"/></view>
  <MqttMonitor v-if="tab==='mqtt'"/>
  <view v-show="tab==='compare'"><EnvironmentHistory/></view>
 </PageShell>
</template>
<script setup>
import {ref} from 'vue'
import SystemDiagnostics from '../../components/SystemDiagnostics.vue'
import MqttMonitor from '../../components/MqttMonitor.vue'
const tab=ref('compare'),tabs=[{id:'compare',label:'温湿度对比'},{id:'air',label:'空气质量'},{id:'system',label:'运行状态'},{id:'mqtt',label:'MQTT记录'}]
import {onShow,onHide,onUnload} from '@dcloudio/uni-app'
import PageShell from '../../components/PageShell.vue'
import EnvironmentComparison from '../../components/EnvironmentComparison.vue'
import EnvironmentHistory from '../../components/EnvironmentHistory.vue'
import {setDataPageActive} from '../../store/device.js'
onShow(()=>setDataPageActive(true));onHide(()=>setDataPageActive(false));onUnload(()=>setDataPageActive(false))
</script>
