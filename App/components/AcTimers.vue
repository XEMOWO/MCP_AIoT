<template>
  <view class="sheet-content timer-settings">
    <view class="schedule-warning">仅保存本地定时配置，尚未下发。App 关闭或留在后台均不会自动执行。</view>
    <view class="timer-form"><text class="sheet-label">{{ editingId ? '编辑定时' : '新建定时' }}</text><view class="small-selector"><button :class="{ active: action === 'on' }" @click="action = 'on'">定时开机</button><button :class="{ active: action === 'off' }" @click="action = 'off'">定时关机</button></view><picker mode="time" :value="time" @change="event => time = event.detail.value"><view class="time-picker"><text class="mono">{{ time }}</text><text>选择时间 ›</text></view></picker><text class="sheet-label">重复规则</text><view class="small-selector"><button :class="{ active: days.length === 0 }" @click="days = []">仅一次</button><button :class="{ active: days.length === 7 }" @click="days = [0,1,2,3,4,5,6]">每周重复</button><button :class="{ active: days.length > 0 && days.length < 7 }" @click="days = [1,2,3,4,5]">指定星期</button></view><view class="weekday-picker"><button v-for="(day,index) in weekdays" :key="index" :class="{ active: days.includes(index) }" @click="toggleDay(index)">{{ day }}</button></view><text class="subtle block">时间使用设备本地时区的意图，具体时区与首次触发日期待设备调度协议确认。开机任务保存当前空调设置快照。</text><text v-if="error" class="form-error">{{ error }}</text><button class="btn primary sheet-save" @click="save">{{ editingId ? '保存定时修改' : '保存本地定时' }}</button><button v-if="editingId" class="text-action" @click="reset">取消编辑</button></view>
    <view class="section-head"><text class="section-title">定时任务</text><text class="subtle">{{ library.timers.length }}/50</text></view><view v-if="!library.timers.length" class="sheet-empty">暂无任务，添加一个本地定时配置</view><view v-for="timer in library.timers" :key="timer.id" class="sheet-item timer-item"><view class="row spread"><view><text class="timer-time mono">{{ timer.time }}</text><text class="quick-title">{{ timer.action === 'on' ? '定时开机' : '定时关机' }}</text></view><switch :checked="timer.enabled" :color="brand.primaryColor" :aria-label="timer.time + '任务配置启用'" @change="event => saveTimer({ ...timer, enabled: event.detail.value }, timer.id)" /></view><text class="subtle block">{{ repeatText(timer.weekdays) }} · {{ timer.enabled ? '配置启用' : '配置停用' }} · 未下发</text><text class="subtle block">{{ timer.target.temperature }}°C · {{ modeName(timer.target.mode) }} · {{ fanName(timer.target.fanSpeed) }}（保存的目标快照）</text><view class="sheet-actions"><button class="text-action" @click="edit(timer)">编辑</button><button class="text-action danger" @click="remove(timer.id)">删除</button></view></view>
  </view>
</template>
<script setup>
import brand from '../config/brand.json'
import { ref } from 'vue'
import { modes, fans } from '../config/airConditioner.js'
const modeName = id => modes.find(item => item.id === id)?.name
const fanName = id => fans.find(item => item.id === id)?.name
import { library, preferences, saveTimer, removeTimer } from '../store/device.js'
const props = defineProps({ initialAction: { type: String, default: 'on' } })
const weekdays = ['日','一','二','三','四','五','六']
const action = ref(props.initialAction), time = ref('08:00'), days = ref([]), editingId = ref(''), error = ref(''), original = ref(null)
function toggleDay(index) { days.value = days.value.includes(index) ? days.value.filter(day => day !== index) : [...days.value,index].sort() }
const repeatText = values => !values.length ? '仅一次' : values.length === 7 ? '每周每天' : '每周' + values.map(day => weekdays[day]).join('、')
function reset() { editingId.value = ''; action.value = 'on'; time.value = '08:00'; days.value = []; original.value = null; error.value = '' }
function save() { const target = original.value?.target || preferences.airConditioner; if (!saveTimer({ action: action.value, time: time.value, weekdays: days.value, enabled: original.value?.enabled ?? true, target }, editingId.value)) { error.value = '请检查时间及重复规则，最多保存 50 个任务'; return } reset(); uni.showToast({ title: '定时已存本地，尚未下发', icon: 'none' }) }
function edit(timer) { editingId.value = timer.id; action.value = timer.action; time.value = timer.time; days.value = [...timer.weekdays]; original.value = timer; error.value = '' }
function remove(id) { uni.showModal({ title: '删除定时', content: '删除这条本地定时配置？', success: result => { if (result.confirm) { removeTimer(id); if (editingId.value === id) reset() } } }) }
</script>
