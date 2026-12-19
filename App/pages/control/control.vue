<template>
  <PageShell class="controls-screen" compact eyebrow="DEVICE CONTROL" title="控制中心" subtitle="选择设备，调节桌面。">
    <view class="device-tabs" role="tablist"><button v-for="device in devices" :key="device.id" role="tab" :aria-selected="selected === device.id" :class="{ active: selected === device.id }" @click="selected = device.id"><AppIcon :name="device.icon" /><text>{{ device.name }}</text></button></view>
    <view class="control-surface"><LedControl v-if="selected === 'led'" /><AcControl v-else-if="selected === 'ac'" /><ClockControl v-else /></view>

  </PageShell>
</template>
<script setup>
import { ref } from 'vue'
import PageShell from '../../components/PageShell.vue'
import AppIcon from '../../components/AppIcon.vue'
import LedControl from '../../components/LedControl.vue'
import AcControl from '../../components/AcControl.vue'
import ClockControl from '../../components/ClockControl.vue'
import {onShow} from '@dcloudio/uni-app'
const devices = [{ id: 'led', name: 'RGB 灯带', icon: 'light' }, { id: 'ac', name: '空调', icon: 'ac' }, { id: 'clock', name: '网络时钟', icon: 'clock' }]
const selected = ref('led')
onShow(()=>{const entry=uni.getStorageSync('terminal-control-entry');if(devices.some(d=>d.id===entry)){selected.value=entry;uni.removeStorageSync('terminal-control-entry')}})

</script>
