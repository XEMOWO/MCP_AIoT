<template><image class="brand-logo" :src="brand.logo" :aria-label="brand.appName" mode="aspectFit" /></template>
<script setup>
import brand from '../config/brand.json'
</script>
<style scoped>.brand-logo{display:block;width:100%;height:100%}</style>
