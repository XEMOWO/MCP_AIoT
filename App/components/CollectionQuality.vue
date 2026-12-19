<template>
 <view class="card quality-card"><button class="row spread quality-toggle" @click="open=!open"><text class="card-title">采集质量</text><text>{{open?'收起':'查看'}}</text></button>
 <view v-if="open"><view class="segment quality-ranges"><button v-for="r in historyRanges" :key="r.hours" :class="{selected:hours===r.hours}" @click="hours=r.hours">{{r.label}}</button></view>
 <button class="link" @click="load">刷新统计</button><text v-if="loading" class="subtle block">读取中…</text><text v-else-if="error" class="subtle block">请在 Android App 中查看本机采集统计</text>
 <view v-else-if="result"><text class="subtle block">接收统计从本版本启用后记录，仅统计包含对应字段的消息；缺少字段另记，旧记录不反推。</text>
 <text class="subtle block">计数窗口 {{formatChinaTime(result.counterStart)}} 起（5分钟汇总）；存储与图表按所选时段查询。</text><view v-for="r in result.rows" :key="r.key" class="quality-item"><text class="control-label">{{r.label}}</text><view class="quality-grid"><text>接收 {{r.observed?(r.counts.received || 0):'—'}}</text><text>有效 {{r.observed?(r.counts.valid || 0):'—'}}</text><text>实际存储 {{r.stored}}</text><text>图表点 {{r.points}}</text><text>跳过 {{r.observed?skipped(r):'—'}}</text><text>平均间隔 {{seconds(r.average)}}</text><text>最大间隔 {{seconds(r.maximum)}}</text></view><text class="subtle block">最近有效接收 {{r.receivedAt?formatChinaTime(r.receivedAt):'暂无统计'}}</text><text class="subtle block">最近保存的接收时间 {{r.lastAt?formatChinaTime(r.lastAt):'暂无数据'}}</text><text class="subtle block">最近写入 {{r.writtenAt?formatChinaTime(r.writtenAt):'暂无统计'}}</text><text v-if="r.observed" class="subtle block">{{reasons(r)}}</text><text class="subtle block">展示聚合 {{Math.max(0,r.stored-r.points)}} 条（原始记录保留）</text></view>
 <text class="subtle block">窗口内断联记录 {{result.disconnects ?? '—'}} · 长缺口原因需结合连接日志和设备记录；字段未出现不等同于传感器故障。</text></view></view></view>
</template>
<script setup>
import {ref,watch,onBeforeUnmount} from 'vue'
import {queryCollectionDiagnostics} from '../services/collectionDiagnostics.js'
import {historyRanges} from '../services/environmentHistory.js'
import {formatChinaTime} from '../utils/time.js'
const open=ref(false),hours=ref(6),result=ref(null),loading=ref(false),error=ref(false);let generation=0
const seconds=v=>v==null?'—':(v/1000).toFixed(1)+'秒'
const skipped=r=>['invalid','incomplete_pair','no_data','limited','duplicate','write_failed','storage_unavailable'].reduce((n,k)=>n+(r.counts[k] || 0),0)
const reasons=r=>[['missing','未含字段'],['invalid','无效'],['incomplete_pair','内部缺配对字段'],['no_data','设备无数据'],['limited','30秒限频'],['duplicate','重复桶'],['write_failed','写入失败'],['storage_unavailable','存储未就绪']].map(([k,n])=>n+' '+(r.counts[k] || 0)).join(' · ')
async function load(){if(!open.value)return;const epoch=++generation;loading.value=true;error.value=false;try{const value=await queryCollectionDiagnostics(hours.value);if(epoch===generation)result.value=value}catch{if(epoch===generation)error.value=true}finally{if(epoch===generation)loading.value=false}}
watch([open,hours],load);onBeforeUnmount(()=>generation++)
</script>
<style scoped>
.quality-card{padding:16px;margin-bottom:16px}.quality-toggle{width:100%;padding:0;background:transparent;font-size:13px}.quality-toggle::after{border:0}.quality-ranges{flex-wrap:wrap}.quality-ranges button{flex:1 1 28%}.quality-item{padding:12px 0;border-top:1px solid #edf1ee}.quality-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;font-size:12px;margin:10px 0}.quality-item .subtle{font-size:11px;line-height:1.8;overflow-wrap:anywhere}
</style>
