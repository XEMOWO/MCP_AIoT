<template><MqttMonitor /></template>
<script setup>
// Existing page entry point, backed by one persisted global transport log.
import MqttMonitor from './MqttMonitor.vue'
defineProps({items:Array,limit:Number})
</script>
