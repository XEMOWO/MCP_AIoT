<template>
  <view class="device-panel ac-control">
    <view class="panel-head"><view><text class="panel-title">空调遥控</text><text class="panel-status">目标电源</text></view><switch :checked="target.power" :color="brand.primaryColor" aria-label="空调目标电源" @change="togglePower" /></view>
    <view class="row spread"><text class="subtle">{{ selectedGroup.value === 0 ? '默认路由 · 全部已学习组' : acGroupName(selectedGroup.value)+'（码组'+selectedGroup.value+'）' }} · 已学 {{ state.acCount === null ? '待查询' : learnedGroups.length }}/8</text><button class="link" @click="openGroups">学习码管理</button></view><view class="ac-temperature"><text class="ac-temp-label">目标温度</text><view class="ac-temp-dial"><button class="temp-step" :disabled="target.temperature <= temperatureRange.min" aria-label="降低目标温度" @click="changeTemperature(-1)">−</button><view class="ac-temp-number"><text class="mono">{{ target.temperature }}</text><text>°C</text></view><button class="temp-step" :disabled="target.temperature >= temperatureRange.max" aria-label="升高目标温度" @click="changeTemperature(1)">+</button></view><text class="subtle">{{ temperatureRange.min }}–{{ temperatureRange.max }}°C · 目标设置</text></view>
    <view class="control-section"><text class="control-label">运行模式</text><view class="mode-options"><button v-for="mode in modes" :key="mode.id" :class="{ active: target.mode === mode.id }" :aria-label="'运行模式' + mode.name" @click="changeBase('mode',mode.id)"><AppIcon :name="modeIcons[mode.id]" :active="target.mode===mode.id" /><text>{{ mode.name }}</text></button></view></view>
    <view class="control-section"><view class="row spread"><text class="control-label">风速</text></view><view class="small-selector fan-options"><button v-for="fan in fans" :key="fan.id" :class="{ active: target.fanSpeed === fan.id }" :aria-label="'风速' + fan.name" @click="changeBase('fanSpeed',fan.id)">{{ fan.name }}</button></view></view>
    <text v-if="commandText" class="subtle block" role="status">{{commandText}}</text><view class="ac-toolbar"><button @click="sheet = 'presets'">收藏设置 <text>☆</text></button></view>
    <button class="btn primary apply-button" :loading="pending" :disabled="pending" @click="requestSettings">应用空调设置</button>
    <ControlSheet :open="sheet === 'groups'" title="空调学习码管理" @close="sheet = ''"><view class="sheet-content"><text class="sheet-note">已学习 {{state.acCount === null ? '待查询' : learnedGroups.length}}/8 · 默认路由对全部有效已学习组依次设置。</text><button class="group-default" :class="{active:selectedGroup.value===0}" @click="selectGroup(0)" aria-label="选择默认路由" :aria-pressed="selectedGroup.value===0"><text>默认路由</text><text class="subtle">电源统一发送；参数逐组发送</text></button><view v-for="n in 8" :key="n" class="ac-group-row" :class="{active:selectedGroup.value===n}"><button class="ac-group-select" :aria-label="'选择码组'+n" :aria-pressed="selectedGroup.value===n" @click="selectGroup(n)"><text class="ac-group-name">{{acGroupName(n)}}</text><text class="subtle">码组{{n}} · {{learnedGroups.includes(n)?'已学习':'尚未学习'}}<text v-if="learnedGroups.includes(n)" class="mono"> · {{state.acGroups[n]}}</text></text></button><button class="link" :aria-label="'编辑码组'+n+'名称'" @click="editName(n)">编辑名称</button></view>
      <view v-if="editingGroup" class="ac-name-overlay"><view class="ac-name-editor" role="group" :aria-label="'编辑码组'+editingGroup+'名称'"><text class="control-label">码组{{editingGroup}}名称</text><input v-model="nameInput" class="sheet-input" :maxlength="32" aria-label="码组名称" placeholder="最多16个字符" @confirm="saveName"/><text v-if="nameError" class="inline-warning" role="alert">{{nameError}}</text><view class="name-actions"><button class="btn" @click="editingGroup=0">取消</button><button class="btn" @click="restoreName">恢复默认</button><button class="btn primary" @click="saveName">保存名称</button></view></view></view><text v-if="learning" class="value-label block" role="status">槽位 {{ state.acLearning.group }} 学习中 · 剩余 {{ learningSeconds }} 秒</text><text v-if="state.acLearning" class="subtle block">{{ learningFeedback }}</text><button class="btn primary sheet-save" @click="queryAcGroups">刷新学习码列表</button><button class="btn sheet-save" @click="queryAcStatus">查询学习状态</button><button class="btn sheet-save" :disabled="selectedGroup.value===0 || pending" @click="learn">学习选中码组</button><button class="btn sheet-save" :disabled="pending" @click="clearGroups">清空全部学习码</button><text class="sheet-note">学习过程中请保持遥控器对准模块。名称仅为槽位标签；是否已学习以设备列表为准。</text><text v-if="commandText" class="subtle block">{{commandText}}</text></view></ControlSheet>
    
    <ControlSheet fit :open="sheet === 'route'" title="选择要调整的空调" @close="cancelRoute"><view class="sheet-content route-picker"><text class="subtle block" role="status">{{routeReady ? '已学习'+learnedGroups.length+'/8' : routeTimedOut ? '未收到学习码列表，请重试' : '正在查询已学习空调…'}}</text><button v-for="n in (routeReady?learnedGroups:[])" :key="n" class="ac-route-option" :aria-label="'控制码组'+n" @click="completeRoute(n)"><text class="ac-group-name">{{acGroupName(n)}}</text><text class="subtle">码组{{n}}</text></button><text v-if="routeReady && !learnedGroups.length" class="subtle block">尚无已学习空调</text><view class="route-actions"><button class="btn" @click="refreshRoutes">重新查询</button><button v-if="routeReady && !learnedGroups.length" class="btn" @click="openGroups">学习码管理</button><button class="btn" @click="cancelRoute">取消</button></view></view></ControlSheet>
    <ControlSheet :open="sheet === 'presets'" title="常用空调设置" @close="sheet = ''"><AcPresetManager v-if="sheet === 'presets'" @close="sheet = ''" /></ControlSheet>
  </view>
</template>
<script setup>
import brand from '../config/brand.json'
import { computed, ref, onBeforeUnmount } from 'vue'
import {onHide} from '@dcloudio/uni-app'
import AppIcon from './AppIcon.vue'
import ControlSheet from './ControlSheet.vue'
import AcPresetManager from './AcPresetManager.vue'
import { preferences, setPreference, applyAcSettings, state, selectedGroup, selectAcGroup, control, queryAcGroups, queryAcStatus, queueAcBase, acListState, acBatchState } from '../store/device.js'
import {learnedAcGroups} from '../services/acRouting.js'
import {acGroupName,saveAcGroupName,resetAcGroupName} from '../store/acGroupNames.js'
import { temperatureRange, modes, fans } from '../config/airConditioner.js'
const modeIcons={auto:'auto',cool:'snowflake',heat:'sun',dry:'drop',fan:'fan'}
const commandText=computed(()=>{if(acBatchState.message)return acBatchState.message;const c=state.airConditioner.lastCommand;if(!c || c.cached)return '';return ({sending:'正在提交设置',learning:'正在学习',published:'等待设备反馈',failed:'操作未完成，请检查连接',timeout:'未收到反馈',rejected:'设备拒绝操作',firmware_ok:'设备已应答',observed:'学习码已保存'})[c.status] || ''})
const pending=computed(()=>acBatchState.busy || ['sending','learning'].includes(state.airConditioner.lastCommand?.status))
const clockNow=ref(Date.now())
const countdownTimer=setInterval(()=>clockNow.value=Date.now(),500)
const learning=computed(()=>pending.value && state.airConditioner.lastCommand?.params.operation==='learn' && state.acLearning?.result==='waiting' && learningSeconds.value>0)
const learningSeconds=computed(()=>Math.max(0,Math.ceil(((state.acLearning?.endsAt || 0)-clockNow.value)/1000)))
const learningFeedback=computed(()=>state.acLearning?.result==='ok'?`设备学习结果：${state.acLearning.code}（槽位 ${state.acLearning.group}）`:learningSeconds.value>0?'等待有效学习码，FF FF 不代表成功':'学习等待已结束；请查看命令记录')
const editingGroup=ref(0),nameInput=ref(''),nameError=ref('')
function editName(n){editingGroup.value=n;nameInput.value=acGroupName(n);nameError.value=''}
function saveName(){try{saveAcGroupName(editingGroup.value,nameInput.value);editingGroup.value=0;nameError.value=''}catch(e){nameError.value=e.message==='名称不能为空'||e.message==='名称最多16个字符'?e.message:'名称未保存，请重试'}}
function restoreName(){try{resetAcGroupName(editingGroup.value);editingGroup.value=0;nameError.value=''}catch{nameError.value='名称未保存，请重试'}}
function selectGroup(n){selectAcGroup(n);editingGroup.value=0}
const target = computed(() => preferences.airConditioner), sheet = ref('')
const learnedGroups=computed(()=>learnedAcGroups(state.acGroups))
const routeRevision=ref(0),routeTimedOut=ref(false),routeIntent=ref(null)
const routeReady=computed(()=>state.mqttConnected && state.mqttStatus==='ready' && acListState.revision>routeRevision.value)
let routeTimer
function refreshRoutes(){routeRevision.value=acListState.revision;routeTimedOut.value=false;clearTimeout(routeTimer);routeTimer=setTimeout(()=>routeTimedOut.value=true,8000);queryAcGroups()}
function cancelRoute(){clearTimeout(routeTimer);routeIntent.value=null;if(sheet.value==='route')sheet.value=''}
function openGroups(){cancelRoute();sheet.value='groups';queryAcGroups()}
function chooseRoute(intent){clearTimeout(tempTimer);routeIntent.value=intent;sheet.value='route';refreshRoutes()}
function completeRoute(n){if(!routeReady.value || !learnedGroups.value.includes(n) || !routeIntent.value)return;const intent=routeIntent.value;cancelRoute();selectGroup(n);if(intent.operation==='settings')applyAcSettings(n,intent.settings);else queueAcBase(intent.operation,intent.value,n)}
function requestParameter(operation,value,route){queueAcBase(operation,value,route)}
function requestSettings(){applyAcSettings(selectedGroup.value,{...target.value})}
function togglePower(e) { const on=e.detail.value===true || e.detail.value==='true';setPreference('airConditioner','power',on); control('airConditioner',on?'on':'off') }
let tempTimer
onHide(()=>{clearTimeout(tempTimer);cancelRoute()})
onBeforeUnmount(()=>{clearTimeout(tempTimer);clearInterval(countdownTimer);cancelRoute()})
const changeTemperature = step => {setPreference('airConditioner','temperature',target.value.temperature+step);clearTimeout(tempTimer);const value=target.value.temperature,route=selectedGroup.value;tempTimer=setTimeout(()=>requestParameter('temp',value,route),600)}
const changeBase=(field,value)=>{setPreference('airConditioner',field,value);requestParameter(field==='fanSpeed'?'fan':'mode',value,selectedGroup.value)}
function learn(){if(selectedGroup.value===0)return;uni.showModal({title:'学习红外码组',content:'学习可能覆盖当前槽位。对准红外模块按遥控器电源键；将写入指定槽位，允许空槽。确认开始？',success:r=>{if(r.confirm)control('airConditioner','learn',{previousCode:state.acGroups[selectedGroup.value]})}})}
function clearGroups(){uni.showModal({title:'清空全部学习码？',content:'将删除 STM32 中全部已学习红外码组，此操作不可撤销，需要重新学习。自定义名称仅保留为槽位标签，不代表仍有学习码。',confirmText:'确认清空',confirmColor:'#b44646',success:r=>{if(r.confirm)control('airConditioner','clear')}})}
</script>
<style scoped>
.ac-group-row{display:flex;align-items:center;gap:6px;border-bottom:1px solid #e3ebe5;min-width:0;border-radius:8px}
.ac-group-row.active{background:#e7f1eb;box-shadow:inset 3px 0 #185b50}
.ac-group-select{display:flex;flex:1;flex-direction:column;text-align:left;align-items:flex-start;justify-content:center;background:transparent;padding:10px;min-height:62px;min-width:0;line-height:1.5}
.ac-group-name{font-size:15px;color:#23443b;overflow-wrap:anywhere;white-space:normal}
.ac-group-select>.subtle{font-size:11px;white-space:normal;overflow-wrap:anywhere}
.ac-group-row>.link{flex-shrink:0;font-size:12px;min-height:44px}
.group-default{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;width:100%;min-height:60px;padding:9px 12px;line-height:1.4;font-size:14px;background:#edf3ef;color:#607a6f;margin:4px 0 6px;border:1px solid transparent}
.group-default>.subtle{font-size:11px;color:inherit}
.group-default.active{color:#185b50;background:#dfede5;border-color:#185b50}
.ac-route-option{display:flex;flex-direction:column;align-items:flex-start;justify-content:center;text-align:left;width:100%;min-height:58px;padding:8px 12px;margin:8px 0;background:#edf3ef;border-radius:8px;line-height:1.5}
.route-actions{display:flex;gap:8px;margin-top:12px;flex-wrap:wrap}.route-actions>.btn{flex:1;min-height:44px;font-size:13px;padding:10px 6px}
.ac-name-overlay{position:fixed;inset:0;z-index:1001;background:#1d3e4b66;display:flex;align-items:center;justify-content:center;padding:20px}
.ac-name-editor{width:100%;max-width:380px;background:#f8faf8;padding:18px;border-radius:14px;box-sizing:border-box}
.ac-name-editor .sheet-input{margin:12px 0;font-size:16px;height:44px}
.name-actions{display:flex;gap:6px;margin-top:12px;flex-wrap:wrap}.name-actions>.btn{flex:1;min-width:64px;min-height:44px;padding:10px 6px;font-size:12px;white-space:nowrap}
</style>
