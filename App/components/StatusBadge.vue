<template><text class="status-badge" :class="tone" :data-status="status" aria-live="polite">{{ label || labels[status] || statusLabels[status] || '暂无数据' }}</text></template>
<script setup>
import {computed} from 'vue'
import {statusLabels} from '../store/device.js'
const props=defineProps({status:String,label:String})
const labels={online:'设备在线',offline:'设备离线',unknown:'等待首次上报'}
const tone=computed(()=>['failed','rejected','timeout','offline'].includes(props.status)?'badge-danger':['sending','learning','pending','unconfirmed'].includes(props.status)?'badge-waiting':['published','observed','firmware_ok','acknowledged','online'].includes(props.status)?'badge-feedback':'badge-neutral')
</script>
