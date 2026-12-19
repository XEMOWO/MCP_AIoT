<template>
 <view class="card comparison-card">
  <view class="row spread"><text class="card-title">内外环境对比</text><button class="link" @click="load">刷新</button></view>
  <HistoryFilters :metrics="comparisonMetrics" :metric="metric" :hours="hours" @metric="metric=$event" @range="hours=$event"/>
  <view v-if="loading" class="empty-state">读取历史记录…</view>
  <view v-else-if="error" class="empty-state">历史对比暂不可用，请在 Android App 中刷新</view>
  <view v-else-if="!allRows.length" class="empty-state">暂无真实历史数据</view>
  <view v-else>
   <view class="comparison-legend"><view><view class="legend-line internal"/><text>内部</text></view><view><view class="legend-line external"/><text>外部</text></view></view>
   <text class="subtle block gap-hint">淡色点虚线表示采集中断，仅连接已有观测</text>
   <view class="comparison-layout"><view class="comparison-axis"><text v-for="n in [0,1,2]" :key="n" :style="{bottom:(10+n*40)+'%'}">{{(lower+(upper-lower)*n/2).toFixed(1)}}{{unit}}</text></view><view class="comparison-plot">
    <view v-for="n in [0,1,2]" :key="n" class="comparison-grid" :style="{bottom:(10+n*40)+'%'}"/>
    <image v-for="(series,i) in seriesData" :key="i" class="comparison-line" :src="series.line" mode="scaleToFill" aria-hidden="true"/>
    <view v-for="(series,i) in seriesData" :key="i"><button v-for="(p,j) in series.points" :key="j" class="comparison-point" :class="{chosen:selectedPoint?.t===p.t&&selectedPoint?.source===(i?'external':'internal'),external:i===1}" :style="{left:p.x+'%',top:(100-p.y)+'%'}" :aria-label="'查看'+(i?'外部':'内部')+'对比采样 '+j" @click.stop="selectPoint(p,i)"><view/></button></view>
    <text v-for="tick in ticks" :key="tick.time" class="comparison-tick" :class="{first:tick.x<10,last:tick.x>90}" :style="{left:tick.x+'%'}">{{tickText(tick.time)}}</text>
   </view></view>
   <view class="comparison-stats"><text v-for="(s,i) in stats" :key="i">{{i?'外部':'内部'}}：{{s.count?'最低 '+s.min.toFixed(1)+' / 最高 '+s.max.toFixed(1)+' / 平均 '+s.average.toFixed(1)+unit+' · '+s.count+' 条采样':'暂无历史'}}</text></view>
  </view>
  <view v-if="selectedPoint" class="comparison-inspection" role="status">{{selectedPoint.name}} {{selectedPoint.value.toFixed(2)}}{{selectedPoint.unit}} · {{formatChinaTime(selectedPoint.t)}} · {{selectedPoint.samples}} 条采样均值<text class="block">{{selectedPoint.metric}} · {{selectedPoint.quality}}</text><button class="link inspection-close" aria-label="关闭对比采样详情" @click="selected=null">关闭详情 ×</button></view>
 </view>
</template>
<script setup>
import {ref,computed,watch,onMounted,onBeforeUnmount} from 'vue'
import {chartSnapshot} from '../services/chartSelection.js'
import {onShow,onHide} from '@dcloudio/uni-app'
import {environmentHistory,historyState} from '../store/history.js'
import {airHistory,airHistoryState} from '../store/airHistory.js'
import HistoryFilters from './HistoryFilters.vue'
const comparisonMetrics=[{key:'temperature',name:'温度 ℃'},{key:'humidity',name:'湿度 %'}]
import {historyLineSvg,historyStatistics,timeTicks} from '../services/historyChart.js'
import {chinaParts,formatChinaTime} from '../utils/time.js'
const metric=ref('temperature'),hours=ref(6),data=ref([]),loading=ref(false),error=ref(false),selected=ref(null)
let generation=0,active=true,timer,loadedFilter=''
const unit=computed(()=>metric.value==='temperature'?'℃':'%'),allRows=computed(()=>data.value.flatMap(s=>s.rows))
const lower=computed(()=>allRows.value.length?Math.min(...allRows.value.map(r=>r.value))-padding.value:0)
const upper=computed(()=>allRows.value.length?Math.max(...allRows.value.map(r=>r.value))+padding.value:1)
const padding=computed(()=>allRows.value.length?Math.max(metric.value==='temperature'?.5:1,(Math.max(...allRows.value.map(r=>r.value))-Math.min(...allRows.value.map(r=>r.value)))*.15):1)
const seriesData=computed(()=>data.value.map((s,i)=>{const points=s.rows.map(r=>({...r,t:r.timestamp,x:(r.timestamp-s.start)/(s.end-s.start)*100,y:10+(r.value-lower.value)/(upper.value-lower.value)*80}));return {points,line:historyLineSvg(points,s.gaps || [],s.step,s.start,i?'#2563EB':'#D97706',i===0)}}))
const stats=computed(()=>data.value.map(s=>historyStatistics(s.rows)))
const selectedPoint=selected
function selectPoint(p,i){selected.value={...chartSnapshot(p,metric.value,i?'external':'internal',unit.value),name:i?'外部':'内部'}}
watch([metric,hours],()=>{selected.value=null;loading.value=true})
const ticks=computed(()=>data.value.length?timeTicks(data.value[0].start,data.value[0].end,hours.value,4).filter(t=>t.labelled):[])
const tickText=t=>{const p=chinaParts(t);return hours.value>24?`${p.month}月${p.day}日`:`${p.hour}:${p.minute}`}
async function load(){const epoch=++generation,key=metric.value+'|'+hours.value;loading.value=!data.value.length || loadedFilter!==key;error.value=false;const end=Date.now(),range={start:end-hours.value*3600000,end};try{const result=await Promise.all([environmentHistory.query(range,metric.value),airHistory.query(range,metric.value==='temperature'?'M702_temp':'M702_hum')]);if(epoch===generation){data.value=result;loadedFilter=key}}catch{if(epoch===generation){data.value=[];error.value=true}}finally{if(epoch===generation)loading.value=false}}
function schedule(){clearTimeout(timer);if(active)timer=setTimeout(load,40)}
watch([metric,hours,()=>historyState.revision,()=>airHistoryState.revision],schedule)
onMounted(schedule);onShow(()=>{active=true;schedule()});onHide(()=>{selected.value=null;active=false;generation++;clearTimeout(timer)});onBeforeUnmount(()=>{generation++;clearTimeout(timer)})
</script>
<style scoped>
.comparison-card{padding:16px;margin-bottom:16px}.comparison-legend{display:flex;gap:18px;font-size:12px;margin-top:12px;color:#D97706}.comparison-layout{display:flex;margin:16px 6px 34px 0}.comparison-axis{position:relative;width:54px;height:180px;flex-shrink:0;font-size:10px;color:#75847d}.comparison-axis text{position:absolute;right:8px;transform:translateY(50%)}.comparison-plot{position:relative;flex:1;min-width:0;height:180px}.comparison-grid{position:absolute;left:0;right:0;height:1px;background:#e3ebe7}.comparison-line{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}.comparison-point{position:absolute;width:28px;height:28px;min-height:0;padding:0;transform:translate(-50%,-50%);background:transparent;border:0;z-index:2}.comparison-point::after{border:0}.comparison-point>view{position:absolute;width:4px;height:4px;top:50%;left:50%;transform:translate(-50%,-50%);border-radius:50%;background:#D97706}.comparison-point.external>view{background:#2563EB}.comparison-point.chosen>view{width:8px;height:8px;box-shadow:0 0 0 3px #d9e8e4}.comparison-tick{position:absolute;bottom:-22px;transform:translateX(-50%);font-size:10px;white-space:nowrap;color:#75847d}.comparison-tick.first{transform:none}.comparison-tick.last{transform:translateX(-100%)}.comparison-stats{font-size:11px;color:#677d75;line-height:1.8}.comparison-stats text{display:block}.comparison-inspection{font-size:12px;padding:10px;background:#eef5f1;margin-bottom:8px;border-radius:8px}
.comparison-legend>view{display:flex;gap:6px;align-items:center}.legend-line{width:20px;border-top:2px solid #2563EB}.legend-line.internal{border-top:2px dashed #D97706}.comparison-legend>view:first-child{color:#D97706}.comparison-legend>view:last-child{color:#2563EB}.gap-hint{font-size:10px;margin-top:8px}
</style>
