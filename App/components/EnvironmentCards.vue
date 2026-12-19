<template>
 <view class="internal-environment"><view class="grid two"><view v-for="item in metrics" :key="item.key" class="card metric"><text class="muted">{{item.name}}</text><view class="metric-value">{{state.environment[item.key] ?? '--'}}<text class="unit">{{item.unit}}</text></view><text v-if="stale(item)" class="subtle">较早数据</text></view></view><text class="region-update">{{updated}}</text></view>
</template>
<script setup>
import {computed} from 'vue'
import {state} from '../store/device.js'
import {chinaParts} from '../utils/time.js'
const metrics=[{key:'temperature',name:'内部温度',unit:'℃'},{key:'humidity',name:'内部湿度',unit:'%'}]
const updated=computed(()=>{const times=metrics.map(m=>Date.parse(state.environment[m.key+'UpdatedAt'])).filter(Number.isFinite),p=chinaParts(Math.max(...times));return p?'更新时间 '+p.hour+':'+p.minute:'等待首次数据'})
const stale=item=>state.environment[item.key]!==null && state.deviceOnline===false
</script>
