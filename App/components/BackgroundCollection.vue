<template>
 <view class="card background-card">
  <view class="row spread"><view><text class="card-title">后台持续采集</text><text class="subtle block">{{serviceText}}</text></view><switch :checked="backgroundState.enabled" :disabled="!backgroundState.supported" :color="brand.primaryColor" aria-label="后台数据采集开关" @change="toggle"/></view>
  <view class="collection-details"><view><text>MQTT</text><text>{{mqttStatusText(state)}}</text></view><view><text>最近设备数据</text><text>{{lastTime}}</text></view><view class="row spread"><text>开机自动恢复</text><switch :checked="backgroundState.autoStart" :disabled="!backgroundState.supported" :color="brand.primaryColor" aria-label="开机自动恢复采集" @change="autoStart"/></view></view>
  <view class="collection-settings"><button class="link" @click="openCollectorSettings('notification')">通知设置 ›</button><button class="link" @click="openCollectorSettings('battery')">电池优化设置 ›</button><button class="link" @click="explain">后台运行说明 ›</button></view>
  <view v-if="backgroundState.supported" class="collection-details"><view><text>当前网络</text><text>{{backgroundState.networkType || '未知'}}</text></view><view><text>最近连接</text><text>{{shortTime(backgroundState.connectedAt)}}</text></view><view><text>重连次数</text><text>{{backgroundState.reconnectAttempt ?? 0}}</text></view><view v-if="backgroundState.disconnectReason"><text>最近断开</text><text>{{conciseError(backgroundState.disconnectReason)}}</text></view></view>
  <text v-if="backgroundState.supported && !backgroundState.notificationAllowed" class="inline-warning">通知权限未开启，请允许采集状态通知。</text><text v-if="backgroundState.error || backgroundState.storageState==='failed'" class="inline-warning">{{backgroundState.storageState==='failed'?'历史保存暂不可用，正在重试；详情见连接诊断。':'采集服务启动失败，请到连接诊断查看原因。'}}</text>
 </view>
</template>
<script setup>
import {computed} from 'vue'
import {conciseError} from '../utils/presentation.js'
import brand from '../config/brand.json'
import {backgroundState,enableCollector,setCollectorAutoStart,openCollectorSettings} from '../store/collector.js'
import {startMqtt,stopMqtt,state} from '../store/device.js'
import {mqttStatusText} from '../utils/connection.js'
import {chinaParts} from '../utils/time.js'
const serviceText=computed(()=>!backgroundState.supported?'请在 Android App 中使用':!backgroundState.enabled?'采集已暂停':({starting:'服务正在启动',running:'采集服务运行中',failed:'采集服务启动失败',stopped:'服务尚未启动'})[backgroundState.serviceState] || '服务正在启动')
const lastTime=computed(()=>{const p=chinaParts(backgroundState.lastSeen || NaN);return p?p.month+'月'+p.day+'日 '+p.hour+':'+p.minute:'等待首次上报'})
const shortTime=value=>{const p=chinaParts(value || NaN);return p?p.month+'月'+p.day+'日 '+p.hour+':'+p.minute:'尚无记录'}
const bool=e=>e.detail.value===true||e.detail.value==='true'
function toggle(e){const on=bool(e);enableCollector(on);if(on)startMqtt();else stopMqtt()}
function autoStart(e){setCollectorAutoStart(bool(e));if(bool(e))uni.showModal({title:'开机恢复采集',content:'还需在手机系统中允许本应用自启动。Redmi / 小米可在应用信息中打开自启动，并将电量管理设为无限制。系统强制停止后必须重新打开 App。',showCancel:false})}
function explain(){uni.showModal({title:'后台数据采集',content:'开启后通过系统前台服务持续连接设备，并显示采集通知。建议允许通知、开启系统自启动、关闭本应用电池限制；在最近任务中锁定应用。锁屏、划掉或重启后的效果受手机系统限制，需在本机验证。强制停止会中止服务，重新打开 App 才能恢复。不会保持屏幕常亮，也不保证网络中断期间的数据。',showCancel:false})}
</script>
<style scoped>
.background-card{padding:18px;margin:16px 0}.collection-details{margin-top:12px}.collection-details>view{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:8px 0;font-size:12px;color:#61756b}.collection-details>view>text:last-child{text-align:right}.collection-settings{display:flex;flex-wrap:wrap;justify-content:space-between;gap:5px}.collection-settings .link{font-size:12px}
</style>
