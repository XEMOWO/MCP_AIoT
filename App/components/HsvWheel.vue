<template>
  <view class="wheel-container" :config="viewConfig" :change:config="wheelView.sync">
    <view class="hsv-wheel" role="slider" tabindex="0" aria-label="HSV 圆形色盘">
      <image class="wheel-image" src="/static/hsv-wheel.png" mode="aspectFit" draggable="false" />
      <view class="wheel-cursor" />
      <view class="wheel-center"><text>目标颜色</text></view>
    </view><text class="wheel-hint">拖动即时预览 · 松手下发最终颜色</text>
    <view class="selected-color"><view class="wheel-readout"><text class="color-name">目标颜色</text><text class="color-hex mono">{{ modelValue }}</text><text class="color-rgb mono" /></view><slot /></view>
  </view>
</template>
<script>
import {hexToHsv,hsvToHex} from '../utils/color.js'
import {ledDiagnostics} from '../services/mqtt/ledDiagnostics.js'
export default {
  props:{modelValue:{type:String,required:true},enabled:{type:Boolean,default:true}},
  emits:['update:modelValue','change'],
  computed:{
    viewConfig(){return {kind:'wheel',value:this.modelValue,enabled:this.enabled}}
  },
  methods:{
    onGesture(event){
      if(!this.enabled || !event.final)return
      let value=event.value
      if(event.key){const hsv=hexToHsv(this.modelValue);if(event.key==='Home'||event.key==='End')hsv.s=event.key==='Home'?0:1;else if(['ArrowLeft','ArrowRight'].includes(event.key))hsv.h+=event.key==='ArrowLeft'?-5:5;else hsv.s=Math.max(0,Math.min(1,hsv.s+(event.key==='ArrowUp'?.05:-.05)));value=hsvToHex(hsv.h,hsv.s)}
      ledDiagnostics.record('view_gesture',{...event,kind:'wheel'})
      this.$emit('update:modelValue',value);this.$emit('change',value)
    }
  }
}
</script>
<script module="wheelView" lang="renderjs">
import {createLedRenderBinding} from '../services/ledGestureView.js'
export default {
  mounted(){this.attach()},
  beforeUnmount(){this._binding?.destroy()},
  methods:{
    attach(){if(!this._binding)this._binding=createLedRenderBinding(this)},
    sync(value,oldValue,owner,instance){this.attach();this._binding.sync(value,owner,instance)}
  }
}
</script>
<style scoped>
.wheel-container{display:flex;flex-direction:column;align-items:center;gap:18rpx}.hsv-wheel{width:420rpx;height:420rpx;max-width:260px;max-height:260px;position:relative;touch-action:none;border-radius:50%;cursor:crosshair;user-select:none}.wheel-image{width:100%;height:100%;pointer-events:none}.wheel-cursor{position:absolute;left:50%;top:50%;visibility:hidden;width:30rpx;height:30rpx;min-width:16px;min-height:16px;border:3px solid #fff;border-radius:50%;transform:translate(-50%,-50%);box-shadow:0 1px 7px #294e5e55;pointer-events:none;z-index:2}.wheel-center{position:absolute;left:50%;top:50%;width:116rpx;height:116rpx;border:8rpx solid #ffffffed;border-radius:50%;transform:translate(-50%,-50%);pointer-events:none;box-shadow:0 3px 16px #416c5e26;display:flex;align-items:center;justify-content:center;font-size:20rpx}.wheel-hint{font-size:21rpx;color:#8b9b92}.selected-color{position:relative;display:block;width:100%;margin:0;min-height:76px}.wheel-readout{box-sizing:border-box;width:100%;padding:0 44px;display:flex;flex-direction:column;align-items:center;text-align:center;gap:6rpx}.selected-color :deep(.favorite-star){position:absolute;right:0;top:50%;transform:translateY(-50%);margin:0}.wheel-readout>text{max-width:100%;overflow-wrap:anywhere}.color-name{font-size:30rpx;color:#203c36;font-weight:600}.color-hex{font-size:25rpx;color:#59736a}.color-rgb{font-size:20rpx;color:#7b8e87}
</style>
