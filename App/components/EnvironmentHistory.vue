<template>
 <view class="card chart-card" :class="dataset==='air'?'external-chart':'internal-chart'">
  <view class="row spread"><text class="card-title">{{ dataset==='air'?'外部环境历史':'内部环境历史' }}</text><button class="link" @click="load">刷新</button></view>
  <HistoryFilters :metrics="metrics" :metric="metric" :hours="customRange?null:hours" @metric="metric=$event" @range="chooseRange"/>
  <button class="link" @click="customOpen=true">{{ customRange?'更改历史日期范围':'按历史日期和时间查询' }}</button>
  <text v-if="customRange" class="subtle block">{{ formatChinaTime(customRange.start) }} 至 {{ formatChinaTime(customRange.end) }}</text>
  <text v-if="historyState.error && !error" class="inline-warning">采样暂未保存，请稍后刷新</text>
  <text v-if="error" class="inline-warning">{{ displayError }}</text>
  <view v-else-if="loading" class="empty-state">读取历史记录…</view>
  <view v-else-if="!points.length" class="empty-chart"><text>暂无{{ metricInfo.name }}历史数据</text><text class="subtle">等待真实设备采样</text></view>
  <view v-else>
   <view class="chart-stats"><text>最低 {{ stats.min.toFixed(1) }}{{ unit }}</text><text>最高 {{ stats.max.toFixed(1) }}{{ unit }}</text><text>平均 {{ stats.average.toFixed(1) }}{{ unit }}</text></view>
   <text class="subtle block chart-range">{{ formatChartTime(start) }} 至 {{ formatChartTime(end) }}</text>
   <text class="subtle block">{{ stats.count }} 条有效采样 · {{ points.length }} 个区间均值</text>
   <view class="chart-layout"><view class="y-axis"><text v-for="tick in yTicks" :key="tick.y" :style="{bottom:tick.y+'%'}">{{ tick.value.toFixed(1) }}{{ unit }}</text></view><view class="history-plot">
    <view v-for="tick in yTicks" :key="tick.y" class="grid-line" :style="{bottom:tick.y+'%'}"/>
    <view v-for="tick in ticks" :key="tick.time" class="x-tick" :class="{first:tick.x<10,last:tick.x>90}" :style="{left:tick.x+'%'}"><text v-if="tick.labelled">{{ tickLabel(tick.time) }}</text></view>
    <image v-if="lineImage" class="history-line-image" :src="lineImage" mode="scaleToFill" aria-hidden="true" />
    <button v-for="(p,i) in points" :key="i" class="history-point" :class="{chosen:selectedPoint?.t===p.t}" :style="{left:p.x+'%',top:(100-p.y)+'%'}" :aria-label="'查看采样 '+tickLabel(p.t)+' '+p.value.toFixed(1)+unit" @click.stop="selectPoint(p)"><view class="history-dot"/></button>
   </view></view>
   <text class="subtle block">点击圆点查看详情 · 淡色点虚线表示采集缺口</text>
  </view>
  <view v-if="selectedPoint" class="chart-inspection" role="status"><text>{{selectedPoint.value.toFixed(2)}}{{selectedPoint.unit}} · {{selectedPoint.samples>1?'区间平均':'采样值'}}</text><text>{{formatChartTime(selectedPoint.t)}} · {{selectedPoint.samples}} 条采样</text><text>最低 {{selectedPoint.min.toFixed(2)}}{{selectedPoint.unit}} · 最高 {{selectedPoint.max.toFixed(2)}}{{selectedPoint.unit}}</text><text>{{selectedPoint.source==='air'?'外部':'内部'}} · {{selectedPoint.metric}} · {{selectedPoint.quality}}</text><button class="link inspection-close" aria-label="关闭采样详情" @click="selected=null">关闭详情 ×</button></view>
  <ControlSheet :open="customOpen" title="历史日期和时间（UTC+8）" @close="customOpen=false"><view class="sheet-content">
    <text class="control-label">开始时间</text><view class="row"><picker mode="date" :value="fromDate" @change="fromDate=$event.detail.value"><view class="range-input">{{ fromDate }}</view></picker><picker mode="time" :value="fromTime" @change="fromTime=$event.detail.value"><view class="range-input">{{ fromTime }}</view></picker></view>
    <text class="control-label">结束时间</text><view class="row"><picker mode="date" :value="toDate" @change="toDate=$event.detail.value"><view class="range-input">{{ toDate }}</view></picker><picker mode="time" :value="toTime" @change="toTime=$event.detail.value"><view class="range-input">{{ toTime }}</view></picker></view>
    <text v-if="rangeError" class="inline-warning">{{ rangeError }}</text><text class="subtle block">选择过去最多30天的区间。缺失采样不会补齐。</text><button class="btn primary" @click="applyRange">查询历史</button>
  </view></ControlSheet>
 </view>
</template>
<script setup>
import {ref,computed,watch,onMounted,onBeforeUnmount} from 'vue'
import {chartSnapshot} from '../services/chartSelection.js'
import {onShow,onHide} from '@dcloudio/uni-app'
import {environmentHistory,historyState as internalHistoryState} from '../store/history.js'
import {airHistory,airHistoryState} from '../store/airHistory.js'
import {AIR_METRICS} from '../config/environment.js'
import HistoryFilters from './HistoryFilters.vue'
import ControlSheet from './ControlSheet.vue'
import {formatChinaTime,chinaParts,parseChinaInput} from '../utils/time.js'
import {historyStatistics,timeTicks,historyLineSvg} from '../services/historyChart.js'
const props=defineProps({dataset:{type:String,default:'internal'}})
const metrics=computed(()=>props.dataset==='air'?AIR_METRICS:[{key:'temperature',name:'内部温度',unit:'℃'},{key:'humidity',name:'内部湿度',unit:'%'}])
const historyState=computed(()=>props.dataset==='air'?airHistoryState:internalHistoryState)
const metric=ref(props.dataset==='air'?'M702_temp':'temperature'),hours=ref(6),rows=ref([]),gaps=ref([]),start=ref(0),end=ref(0),step=ref(30000),loading=ref(false),error=ref(''),selected=ref(null)
const metricInfo=computed(()=>metrics.value.find(m=>m.key===metric.value) || metrics.value[0])
const customOpen=ref(false),customRange=ref(null),rangeError=ref('')
const dateInput=t=>{const p=chinaParts(t);return `${p.year}-${p.month}-${p.day}`},timeInput=t=>{const p=chinaParts(t);return `${p.hour}:${p.minute}`}
const fromDate=ref(dateInput(Date.now()-6*3600000)),fromTime=ref(timeInput(Date.now()-6*3600000)),toDate=ref(dateInput(Date.now())),toTime=ref(timeInput(Date.now()))
function chooseRange(h){customRange.value=null;hours.value=h}
function applyRange(){const start=parseChinaInput(fromDate.value,fromTime.value),end=parseChinaInput(toDate.value,toTime.value);if(!Number.isFinite(start)||!Number.isFinite(end)||start>=end||end>Date.now()||end-start>30*86400000){rangeError.value='请选择有效的过去时间范围（最多30天）';return}rangeError.value='';customRange.value={start,end};customOpen.value=false}
const displayError=computed(()=>{
 let message='历史记录暂时无法读取，请稍后重试'
 // #ifdef H5
 message='历史记录保存在 Android App 本机，请在 App 中查看。'
 // #endif
 return message
})
let generation=0,loadedFilter=''
const filterKey=()=>JSON.stringify([props.dataset,metric.value,customRange.value || hours.value])
async function load(){const epoch=++generation,key=filterKey();loading.value=!rows.value.length || loadedFilter!==key;error.value='';try{const data=await (props.dataset==='air'?airHistory:environmentHistory).query(customRange.value || hours.value,metric.value);if(epoch===generation){rows.value=data.rows;gaps.value=data.gaps || [];start.value=data.start;end.value=data.end;step.value=data.step;loadedFilter=key}}catch(e){if(epoch===generation){rows.value=[];error.value='read_error';console.error('[Environment history]',e)}}finally{if(epoch===generation)loading.value=false}}
let refreshTimer=null,disposed=false,active=true
function scheduleLoad(){clearTimeout(refreshTimer);if(active)refreshTimer=setTimeout(()=>{if(!disposed && active)load()},30)}
watch([metric,hours,customRange,()=>historyState.value.revision],scheduleLoad);onMounted(scheduleLoad);onShow(()=>{active=true;scheduleLoad()});onHide(()=>{selected.value=null;active=false;generation++;clearTimeout(refreshTimer)})
onBeforeUnmount(()=>{disposed=true;generation++;clearTimeout(refreshTimer)})
const unit=computed(()=>metricInfo.value.unit),stats=computed(()=>historyStatistics(rows.value))
const displayBounds=computed(()=>({min:Math.min(...rows.value.map(r=>r.value)),max:Math.max(...rows.value.map(r=>r.value))}))
const padding=computed(()=>Math.max(metric.value==='temperature'?.5:1,(displayBounds.value.max-displayBounds.value.min)*.15))
const lower=computed(()=>displayBounds.value.min-padding.value),upper=computed(()=>displayBounds.value.max+padding.value)
const yTicks=computed(()=>[0,1,2].map(i=>({y:10+i*40,value:lower.value+(upper.value-lower.value)*i/2})))
const ticks=computed(()=>timeTicks(start.value,end.value,(end.value-start.value)/3600000,4))
function tickLabel(time){const p=chinaParts(time),first=chinaParts(start.value);if(!p)return '';const span=(end.value-start.value)/3600000;return span>24?`${Number(p.month)}月${Number(p.day)}日`:p.day!==first?.day && p.hour==='00'?`${Number(p.month)}月${Number(p.day)}日`:`${p.hour}:${p.minute}`}
const points=computed(()=>rows.value.map(r=>({x:(r.timestamp-start.value)/(end.value-start.value)*100,y:10+(r.value-lower.value)/(upper.value-lower.value || 1)*80,t:r.timestamp,value:r.value,samples:r.samples,min:r.min,max:r.max,query_samples:r.query_samples || 0,periodic_samples:r.periodic_samples || 0})))
const selectedPoint=selected
function selectPoint(p){selected.value=chartSnapshot(p,metric.value,props.dataset,unit.value)}
watch([metric,hours,customRange],()=>{selected.value=null;loading.value=true})
function formatChartTime(time){const p=chinaParts(time);return p?`${p.year}年${p.month}月${p.day}日 ${p.hour}:${p.minute}`:''}
const lineImage=computed(()=>historyLineSvg(points.value,gaps.value,step.value,start.value))
</script>
<style scoped>
.range-input{padding:20rpx;background:#edf5f2;border-radius:8rpx;font-size:26rpx}


.chart-stats{display:flex;gap:12rpx;flex-wrap:wrap;font-size:23rpx;color:#24574f;margin-top:22rpx}.chart-layout{display:flex;margin:42rpx 12rpx 62rpx 0;min-width:0}.y-axis{position:relative;width:98rpx;flex-shrink:0;font-size:20rpx;color:#677f79;height:180px}.y-axis text{position:absolute;right:12rpx;transform:translateY(50%);white-space:nowrap}.history-plot{height:180px;position:relative;flex:1;min-width:0;border-bottom:0}.history-plot::after{content:'';position:absolute;left:0;right:0;bottom:0;height:1px;background:#b7cec6;pointer-events:none}.grid-line{position:absolute;left:0;right:0;height:1px;background:#dde8e3}.x-tick{position:absolute;bottom:0;height:5px;border-left:1px solid #b7cec6}.x-tick.first text{transform:none}.x-tick.last text{transform:translateX(-100%)}.x-tick text{position:absolute;top:10px;transform:translateX(-50%);white-space:nowrap;font-size:18rpx;color:#6b807b}.history-point{position:absolute;width:28px;height:28px;min-height:0;padding:0;background:transparent;overflow:visible;transform:translate(-50%,-50%);z-index:2;border:0;line-height:1}.history-point::after{border:0}.history-dot{position:absolute;width:4px;height:4px;left:50%;top:50%;transform:translate(-50%,-50%);border-radius:50%;background:#137c69;border:0}.chosen .history-dot{width:8px;height:8px;background:#175d52;box-shadow:0 0 0 3px #d5eae4}.point-label{position:absolute;bottom:24px;left:50%;transform:translateX(-50%);font-size:20rpx;color:#165d52;white-space:nowrap}.history-line-image{position:absolute;left:0;top:0;width:100%;height:100%;z-index:1;pointer-events:none}.chart-inspection{padding:16rpx;background:#edf5f2;border-radius:10rpx;margin-bottom:12rpx;font-size:23rpx;line-height:1.7}.chart-inspection text{display:block}
</style>
