<template>
  <view class="device-panel led-control">
    <view class="panel-head"><view><text class="panel-title">RGB 灯带</text><text class="panel-status">灯带状态：{{ powerText(state.led.on) }}</text></view><switch :checked="preferences.led.on" :color="brand.primaryColor" aria-label="灯带目标电源" @change="togglePower" /></view>
    <HsvWheel :enabled="gestureEnabled" :model-value="preferences.led.rgb" @change="previewColor"><button class="link colors-entry palette-entry" aria-label="常用颜色与收藏" @click="colorsOpen=true">预设与收藏</button><button class="favorite-star" :class="{ selected: isFavorite }" :aria-label="isFavorite ? '取消颜色收藏' : '收藏当前颜色'" @click="favorite">{{ isFavorite ? '★' : '☆' }}</button></HsvWheel>
    <ControlSheet :open="colorsOpen" title="颜色与收藏" @close="colorsOpen=false"><view class="sheet-content"><view class="control-section"><text class="control-label">常用颜色</text><scroll-view scroll-x class="swatch-scroll"><view class="swatch-list"><button v-for="color in colorPresets" :key="color.rgb" class="swatch-option" :class="{ active: preferences.led.rgb === color.rgb }" :aria-label="color.name" @click="changeLed('led','rgb',color.rgb)"><view class="preset-dot" :style="{ backgroundColor: color.rgb }" /><text>{{ color.name }}</text></button></view></scroll-view></view>
    <view class="control-section favorite-colors"><view class="row spread"><text class="control-label">收藏颜色</text><text class="subtle">{{ library.favoriteColors.length }}/24</text></view><view v-if="library.favoriteColors.length" class="favorite-color-list"><button v-for="color in library.favoriteColors" :key="color" class="saved-color" :style="{ backgroundColor: color }" :aria-label="'选择收藏颜色 ' + color" @click="changeLed('led','rgb',color)" /></view><text v-else class="subtle">点亮星标，收藏此刻的颜色</text></view>
    </view></ControlSheet><view class="control-section"><LedRange :enabled="gestureEnabled" :model-value="preferences.led.brightness" label="目标亮度" @changing="value => changeLed('led','brightness',value,false)" @change="value => changeLed('led','brightness',value)" /></view>
    <text class="subtle block">设备上报亮度：{{ state.led.brightness === null ? '待上报' : state.led.brightness + '%' }} · 模式 {{ actualMode }}</text><view class="control-section"><text class="control-label">灯光效果</text><view class="effect-options"><button v-for="effect in lightingEffects" :key="effect.id" :class="{ active: preferences.led.effect === effect.id }" :aria-label="'灯效' + effect.name" @click="selectEffect(effect)"><text>{{ effect.name }}</text></button></view></view>
    <view v-if="animated" class="control-section"><LedRange :enabled="gestureEnabled" :model-value="preferences.led.speed" label="目标动画速度" kind="animation-speed" unit=" / 10" :min="1" :max="10" @changing="value => changeSpeed(value,false)" @change="value => changeSpeed(value)" /></view>
    <button class="btn primary apply-button" @click="previewCommand('led')">应用灯光设置</button><text class="local-caption" role="status">{{ ledFeedback }}</text>
  </view>
</template>
<script setup>
import brand from '../config/brand.json'
import ControlSheet from './ControlSheet.vue'
import { computed, ref, onBeforeUnmount } from 'vue'
import { onShow, onHide } from '@dcloudio/uni-app'
import LedRange from './LedRange.vue'
import HsvWheel from './HsvWheel.vue'
import { colorPresets, lightingEffects } from '../config/device.js'
import { state, preferences, library, setPreference, toggleFavoriteColor, previewCommand, powerText, control, queueLedControl, ledCommand, ledDiagnostics } from '../store/device.js'
const colorsOpen=ref(false)
const gestureEnabled=ref(true)
onShow(()=>gestureEnabled.value=true);onHide(()=>gestureEnabled.value=false);onBeforeUnmount(()=>gestureEnabled.value=false)
const ledFeedback=computed(()=>ledCommand.commandStatus==='sending'?'发送中，可继续调整':ledCommand.commandStatus==='failed'?'发送失败，请检查连接后重试':'')
const isFavorite = computed(() => library.favoriteColors.includes(preferences.led.rgb))
const animated=computed(()=>['breath','gradient','rainbow'].includes(preferences.led.effect))
const actualMode=computed(()=>({breath:'呼吸',gradient:'渐变',rainbow:'彩虹',static:'静态',steady:'静态',set:'静态',none:'静态',off:'关闭'})[state.led.mode] || (state.led.mode ? '未识别模式' : '待上报'))
function favorite() { if (!toggleFavoriteColor(preferences.led.rgb)) uni.showToast({ title: '最多收藏 24 种颜色', icon: 'none' }) }
// renderjs keeps all move frames local; only release crosses to the logic lane.
function previewColor(value){if(setPreference('led','rgb',value)){setPreference('led','effect','custom');ledDiagnostics.record('ui',{field:'rgb',value});queueLedControl('set',true,'color')}}
function togglePower(e) { const on=e.detail.value===true || e.detail.value==='true';setPreference('led','on',on);control('led',on?'on':'off') }
function changeLed(target,field,value,save=true){ledDiagnostics.record('user',{field,value});if(!setPreference(target,field,value,save))return;ledDiagnostics.record('ui',{field,value});if(field==='rgb'){setPreference('led','effect','custom',save);if(save)queueLedControl('set',true,'color')}else if(field==='brightness')queueLedControl('brightness',save,'brightness')}
function selectEffect(effect) { ledDiagnostics.record('user',{effect:effect.id});if(setPreference('led','effect',effect.id)){ledDiagnostics.record('ui',{effect:effect.id});queueLedControl(['steady','custom'].includes(effect.id)?'set':effect.id,true,'effect')} }
function changeSpeed(value,final=true){ledDiagnostics.record('user',{speed:value});if(setPreference('led','speed',value,final) && animated.value){ledDiagnostics.record('ui',{speed:value});queueLedControl(preferences.led.effect,final,'speed')}}
</script>
