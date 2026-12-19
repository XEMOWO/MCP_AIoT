<template>
 <view class="history-filters">
  <scroll-view scroll-x class="filter-scroll" :show-scrollbar="false" :scroll-into-view="id+'-m-'+metric"><view class="compact-segments metric-segments" :class="{paired:metrics.length===2}" role="group" aria-label="历史指标">
   <button v-for="item in metrics" :key="item.key" :id="id+'-m-'+item.key" :class="{selected:metric===item.key}" :aria-pressed="metric===item.key" @click="$emit('metric',item.key)">{{item.name}}</button>
  </view></scroll-view>
  <scroll-view scroll-x class="filter-scroll" :show-scrollbar="false" :scroll-into-view="hours?id+'-r-'+hours:''"><view class="compact-segments range-segments" role="group" aria-label="历史时间范围">
   <button v-for="item in historyRanges" :key="item.hours" :id="id+'-r-'+item.hours" :class="{selected:hours===item.hours}" :aria-pressed="hours===item.hours" @click="$emit('range',item.hours)">{{item.label}}</button>
  </view></scroll-view>
 </view>
</template>
<script setup>
import {historyRanges} from '../services/environmentHistory.js'
import {getCurrentInstance} from 'vue'
const id='history-filter-'+getCurrentInstance().uid
defineProps({metrics:Array,metric:String,hours:Number})
defineEmits(['metric','range'])
</script>
<style scoped>
.history-filters{margin:8px 0 4px;display:flex;flex-direction:column;gap:4px;min-width:0}
.filter-scroll{width:100%;white-space:nowrap}
.compact-segments{display:flex;flex-wrap:nowrap;gap:2px;padding:2px;background:#eef4ef;border-radius:8px;width:max-content;min-width:100%;box-sizing:border-box}
.compact-segments>button{flex:1 0 auto;min-width:44px;min-height:44px;margin:0;padding:8px 10px;line-height:28px;font-size:12px;color:#74867c;border-radius:6px;background:transparent;white-space:nowrap;box-sizing:border-box}
.compact-segments>button::after{border:0}
.compact-segments>button.selected{background:white;color:#185b50;box-shadow:0 1px 4px #264c3210}
.paired{width:100%}.paired>button{flex:1 1 0}
</style>
