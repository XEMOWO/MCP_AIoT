<template>
  <view v-if="open" class="sheet-overlay" @click.self="$emit('close')" @touchmove.stop.prevent>
    <view class="control-sheet" :class="{'sheet-fit':fit}" role="dialog" aria-modal="true" :aria-label="title"><view class="sheet-header"><text class="section-title">{{ title }}</text><button class="sheet-close" aria-label="关闭面板" @click="$emit('close')">×</button></view><view v-if="fit" class="sheet-fit-body" @touchmove.stop><slot /></view><scroll-view v-else scroll-y class="sheet-scroll" @touchmove.stop><slot /></scroll-view></view>
  </view>
</template>
<script setup>
defineProps({ open: Boolean, title: String, fit: Boolean })
defineEmits(['close'])
</script>
<style scoped>
.sheet-fit{display:flex;flex-direction:column;max-height:85vh}
.sheet-fit .sheet-header{flex-shrink:0}
.sheet-fit-body{min-height:0;overflow-y:auto;overscroll-behavior:contain;touch-action:pan-y}
</style>
