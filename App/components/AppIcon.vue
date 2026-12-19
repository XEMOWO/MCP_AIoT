<template><view class="icon-box" :class="tone"><image class="app-icon" :src="'/static/icons/' + name + (active ? '-active' : '') + '.png'" mode="aspectFit" /></view></template>
<script setup>
defineProps({ name: { type: String, default: 'home' }, tone: { type: String, default: '' }, active:Boolean })
</script>
