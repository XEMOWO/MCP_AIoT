<template>
  <view class="led-range" :class="kind" role="slider" tabindex="0" :aria-label="label" :aria-valuemin="min" :aria-valuemax="max" :config="viewConfig" :change:config="rangeView.sync">
    <view class="row spread"><text class="control-label">{{ label }}</text><text class="range-value value-label mono">--</text></view>
    <view class="range-track"><view class="range-rail"/><view class="range-fill"/><view class="range-thumb"/></view>
  </view>
</template>
<script>
import {ledDiagnostics} from '../services/mqtt/ledDiagnostics.js'
export default {
  props:{modelValue:{type:Number,required:true},label:String,unit:{type:String,default:'%'},min:{type:Number,default:0},max:{type:Number,default:100},step:{type:Number,default:1},kind:{type:String,default:'brightness-slider'},enabled:{type:Boolean,default:true}},
  emits:['changing','change'],
  computed:{
    viewConfig(){return {kind:'range',value:this.modelValue,min:this.min,max:this.max,step:this.step,unit:this.unit,enabled:this.enabled,interval:this.kind==='animation-speed'?140:100}}
  },
  methods:{onGesture(event){if(!this.enabled)return;ledDiagnostics.record('view_gesture',{...event,kind:this.kind});this.$emit(event.final?'change':'changing',event.value)}}
}
</script>
<script module="rangeView" lang="renderjs">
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
.led-range{touch-action:none;user-select:none;outline-offset:4px;min-height:80px}.range-track{position:relative;height:44px;margin:2px 11px 0;cursor:pointer;touch-action:none}.range-rail,.range-fill{position:absolute;left:0;top:21px;height:3px;border-radius:2px;pointer-events:none}.range-rail{right:0;background:#e4ece6}.range-fill{background:#175d52}.range-thumb{position:absolute;top:11px;width:22px;height:22px;transform:translateX(-50%);border-radius:50%;background:white;border:1px solid #edf1ee;box-shadow:0 1px 5px #2343392b;pointer-events:none}
</style>
