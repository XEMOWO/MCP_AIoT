<template>
  <view class="sheet-content">
    <text class="sheet-note">收藏的是目标设置，应用收藏不会自动发送指令。</text>
    <view v-for="preset in library.acPresets" :key="preset.id" class="sheet-item preset-item"><view class="row spread"><text class="quick-title">{{ preset.name }}</text><button class="text-action" @click="apply(preset.id)">使用</button></view><text class="subtle block">{{ modeName(preset.target.mode) }} · {{ preset.target.temperature }}°C · {{ fanName(preset.target.fanSpeed) }}</text><view class="sheet-actions"><button class="text-action" @click="edit(preset)">编辑</button><button class="text-action danger" @click="remove(preset.id)">删除</button></view></view>
    <view v-if="!library.acPresets.length" class="sheet-empty">暂无收藏，保存一组常用设置吧</view>
    <view class="preset-editor"><text class="sheet-label">{{ editingId ? '编辑收藏' : '添加当前空调设置' }}</text><input v-model="name" class="sheet-input preset-name-input" maxlength="24" placeholder="给这组设置取个名字" />
      <view v-if="editingId"><view class="mini-temp"><button @click="changeTemp(-1)" :disabled="draft.temperature <= temperatureRange.min">−</button><text>{{ draft.temperature }}°C</text><button @click="changeTemp(1)" :disabled="draft.temperature >= temperatureRange.max">+</button></view><view class="small-selector"><button v-for="mode in modes" :key="mode.id" :class="{ active: draft.mode === mode.id }" @click="draft.mode = mode.id">{{ mode.name }}</button></view><view class="small-selector"><button v-for="fan in fans" :key="fan.id" :class="{ active: draft.fanSpeed === fan.id }" @click="draft.fanSpeed = fan.id">{{ fan.name }}</button></view></view>
      <text v-else class="subtle block">保存当前温度、模式和风速；应用后可发送基础设置。</text><text v-if="error" class="form-error">{{ error }}</text><button class="btn primary sheet-save" @click="save">{{ editingId ? '保存收藏修改' : '添加收藏' }}</button><button v-if="editingId" class="text-action cancel-edit" @click="cancel">取消编辑</button>
    </view>
  </view>
</template>
<script setup>
import { ref } from 'vue'
import { library, preferences, saveAcPreset, removeAcPreset, applyAcPreset } from '../store/device.js'
import { defaultAcTarget, modes, fans, temperatureRange } from '../config/airConditioner.js'
const emit = defineEmits(['close'])
const name = ref(''), editingId = ref(''), error = ref(''), draft = ref(defaultAcTarget())
const copy = value => JSON.parse(JSON.stringify(value))
const modeName = id => modes.find(item => item.id === id)?.name
const fanName = id => fans.find(item => item.id === id)?.name
const changeTemp = step => { draft.value.temperature += step }
function edit(preset) { editingId.value = preset.id; name.value = preset.name; draft.value = copy(preset.target); error.value = '' }
function cancel() { editingId.value = ''; name.value = ''; error.value = '' }
function save() { if (!saveAcPreset(name.value, editingId.value ? draft.value : preferences.airConditioner, editingId.value)) { error.value = '请输入 1–24 字名称，最多保存 20 组'; return } cancel(); uni.showToast({ title: '收藏已保存到本地', icon: 'none' }) }
function apply(id) { if (applyAcPreset(id)) emit('close') }
function remove(id) { uni.showModal({ title: '删除收藏', content: '删除这组本地空调设置？', success: result => { if (result.confirm) { removeAcPreset(id); if (editingId.value === id) cancel() } } }) }
</script>
