<template>
 <view class="external-environment" :class="{'temperature-environment':part!=='quality'}">
  <view class="section-head"><text class="section-title">{{part==='quality'?'空气质量':internal?'终端内部环境':'外部环境'}}</text><view v-if="part==='quality'" class="quality-actions"><button class="link quality-details" @click="qualityOpen=true">详情</button><text class="quality-badge" :class="rating.key" :aria-label="'空气质量实时参考：'+rating.label">{{rating.label}}</text></view><button v-else-if="!compact" class="link" :disabled="pending" @click="refresh">{{pending?'更新中':'刷新'}}</button></view>
  <view v-if="part!=='quality'" class="air-temperature grid two"><view v-for="item in environmentItems" :key="item.key" :data-sensor="item.key" class="card air-temperature-item"><view class="air-label-row"><text class="air-name">{{item.name}}</text><text v-if="environmentStatus(item)" class="air-delay">{{environmentStatus(item)}}</text></view><text class="air-value">{{item.value ?? '--'}}<text class="air-unit">{{item.unit}}</text></text></view></view>
  <view v-if="part!=='temperature'" class="card air-card"><view class="air-grid"><view v-for="item in (dashboard?['pm25','eco2','tvoc','ch2o','pm10'].map(key=>AIR_METRICS.find(m=>m.key===key)):AIR_METRICS.slice(2))" :key="item.key" class="air-cell"><view class="air-metric-head"><text class="air-name">{{item.name}}</text><text v-if="fieldStatus(item)" class="air-delay">{{fieldStatus(item)}}</text></view><view class="air-value small">{{displayValue(item)}}<text class="air-unit">{{item.unit}}</text></view></view></view><view class="air-update"><text>{{updated}}</text><text v-if="state.air.status==='no_data'">暂未收到有效数据</text></view></view>
  <ControlSheet fit :open="qualityOpen" title="空气质量参考等级" @close="qualityOpen=false"><view class="sheet-content"><view class="quality-table"><view class="quality-row"><text v-for="label in ['指标','优秀','正常','中等','一般']" :key="label">{{label}}</text></view><view v-for="row in qualityRows" :key="row[0]" class="quality-row"><text v-for="cell in row" :key="cell">{{cell}}</text></view></view><text class="sheet-note">按从左至右区间判定，取有效、未过期指标中最差等级；无有效指标时显示“暂无有效数据”。</text><text class="sheet-note">以上为本应用的实时环境参考等级，不代表国家官方 AQI。eCO₂ 为传感器估算值。</text></view></ControlSheet>
  <text v-if="feedback" class="inline-feedback" role="status">{{feedback}}</text>
 </view>
</template>
<script setup>
import {ref,computed,watch,onBeforeUnmount} from 'vue'
import ControlSheet from './ControlSheet.vue'
import {evaluateAirQuality,createQualityStabilizer} from '../services/airQuality.js'
import {onShow,onHide} from '@dcloudio/uni-app'
import {AIR_METRICS} from '../config/environment.js'
import {state,queryAir,airQueryState} from '../store/device.js'
import {backgroundState} from '../store/collector.js'
import {chinaParts} from '../utils/time.js'
import {homeEnvironment} from '../services/homeEnvironment.js'
const qualityOpen=ref(false)
const qualityRows=[['PM2.5 µg/m³','≤15','>15–≤35','>35–≤50','>50'],['PM10 µg/m³','≤30','>30–≤60','>60–≤100','>100'],['CH₂O µg/m³','≤20','>20–≤50','>50–≤80','>80'],['TVOC µg/m³','≤150','>150–≤350','>350–≤600','>600'],['eCO₂ ppm','≤600','>600–≤800','>800–≤1000','>1000']]
const props=defineProps({compact:Boolean,dashboard:Boolean,internal:Boolean,part:{type:String,default:'all'}})
const environmentItems=computed(()=>homeEnvironment(state,props.internal))
function environmentStatus(item){if(!item.updatedAt)return '暂无数据';const p=chinaParts(item.updatedAt),failure=Math.max(airQueryState.lastFailureAt || 0,backgroundState.lastAirFailureAt || 0);return (!props.internal && (state.air.status==='no_data'||state.air.externalIssue||failure>=Date.parse(item.updatedAt))) || clock.value-Date.parse(item.updatedAt)>item.freshness?'较早 '+p.hour+':'+p.minute:''}
const feedback=ref(''),clock=ref(Date.now()),pending=computed(()=>airQueryState.pending || backgroundState.airPending)
let timer
const stabilize=createQualityStabilizer(),rating=ref({level:null,label:'暂无有效数据',key:'unavailable'})
// A newly received sample can be newer than the one-second UI clock. Evaluate
// against actual arrival time too, so fresh MQTT packets never withdraw a grade.
const candidate=computed(()=>evaluateAirQuality({values:state.air.status==='no_data'?{}:state.air.values,updatedAt:state.air.updatedAt,online:state.deviceOnline===true,connected:state.mqttConnected,now:Math.max(clock.value,Date.now())}))
watch(candidate,value=>{rating.value=stabilize(value,Math.max(clock.value,Date.now()))},{immediate:true})
function start(){clearInterval(timer);clock.value=Date.now();timer=setInterval(()=>clock.value=Date.now(),1000)}
onShow(start);onHide(()=>clearInterval(timer));onBeforeUnmount(()=>clearInterval(timer))
const updated=computed(()=>{const p=chinaParts(state.air.lastValidAt);return p?'更新时间 '+p.hour+':'+p.minute:'等待首次数据'})
function fieldStatus(item){const time=state.air.updatedAt[item.key];if(!time)return '暂无';return state.air.status==='no_data'||clock.value-Date.parse(time)>item.freshness?'较早':''}
function displayValue(item){return state.air.values[item.key] ?? '--'}
async function refresh(){const result=await queryAir();feedback.value=['failed','offline','timeout'].includes(result.status)?(result.message || '更新失败'):''}
</script>
<style scoped>
.quality-actions{display:flex;align-items:center;gap:8px}.quality-details{font-size:11px;padding:0 3px;min-height:32px}.quality-table{width:100%;font-size:10px}.quality-row{display:grid;grid-template-columns:1.5fr repeat(4,1fr);border-bottom:1px solid #dce5df}.quality-row>text{padding:10px 2px;text-align:center}.quality-row:first-child{font-weight:600;background:#edf3ef}

.quality-badge{font-size:11px;font-weight:600;line-height:20px;padding:1px 7px;border-radius:6px;white-space:nowrap;color:#65766d;background:#e9eeea}.quality-badge.excellent{color:#23613e;background:#e1f2e5}.quality-badge.normal{color:#1b635e;background:#e0f0ed}.quality-badge.medium{color:#805b08;background:#fff2cd}.quality-badge.fair{color:#925017;background:#ffead8}.air-metric-head{display:flex;align-items:center;gap:3px;flex-wrap:wrap}.air-metric-head .air-delay{margin:0}
.air-label-row{display:flex;align-items:center;justify-content:space-between;gap:4px;flex-wrap:wrap}.air-label-row>.air-delay{margin-top:0}
.air-temperature{margin-bottom:12px}.air-temperature-item{padding:18px 16px;min-width:0}.air-card{padding:4px 16px 12px}.air-name{display:block;font-size:13px;color:#63766f}.air-value{display:block;font-size:42px;line-height:1.3;font-weight:550;letter-spacing:-1px;color:#185b50;margin-top:10px;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.air-unit{font-size:12px;letter-spacing:0;color:#7a8881;margin-left:4px;font-weight:400}.air-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0}.air-cell{padding:16px 0 14px;min-width:0}.air-value.small{font-size:27px;margin-top:8px;letter-spacing:-.5px}.small .air-unit{display:block;font-size:10px;margin:3px 0 0}.air-delay{display:block;font-size:11px;color:#a07d41;margin-top:5px}.air-update{display:flex;justify-content:space-between;border-top:1px solid #edf1ee;padding-top:10px;font-size:11px;color:#819088;gap:8px}.inline-feedback{display:block;font-size:12px;color:#9a6141;margin:8px 0}
@media(max-width:350px){.air-value{font-size:35px}.air-value.small{font-size:24px}.air-name{font-size:12px}}
</style>
