<template>
 <PageShell class="scenes-screen" title="桌面场景">
  <text v-if="state.acCount===0" class="inline-warning">空调未学习，场景空调动作可能无法执行</text>
  <view class="grid two scene-grid"><view v-for="(scene,index) in scenes" :key="scene.id" class="card scene-card" :class="scene.tone">
   <view class="row spread"><AppIcon :name="scene.icon"/><button class="scene-info" :aria-label="scene.name+'详情'" @click="detail=scene">详情</button></view>
   <text class="scene-title">{{scene.name}}</text><text class="subtle block">{{captions[index]}}</text>
   <button class="btn scene-button" :disabled="sceneState.busy" @click="executeScene(scene.id)">执行{{scene.name}}</button>
   <view class="scene-feedback"><StatusBadge :status="sceneState.results[scene.id]?.status || 'idle'" :label="feedbackLabel(sceneState.results[scene.id])"/><button v-if="sceneState.results[scene.id]?.status==='published' || (sceneState.busy && sceneState.id===scene.id)" class="link" @click="stopScene">停止等待</button></view>
  </view></view>
  <ControlSheet fit :open="!!detail" :title="(detail?.name || '')+'场景详情'" @close="detail=null"><view class="sheet-content"><text v-for="command in detail?.commands || []" :key="command.target" class="detail-row">{{command.summary}}</text></view></ControlSheet>
 </PageShell>
</template>
<script setup>
import {ref} from 'vue'
import PageShell from '../../components/PageShell.vue'
import AppIcon from '../../components/AppIcon.vue'
import StatusBadge from '../../components/StatusBadge.vue'
import ControlSheet from '../../components/ControlSheet.vue'
import {scenes} from '../../config/scenes.js'
import {state,sceneState,executeScene,stopScene} from '../../store/device.js'
const detail=ref(null),captions=['专注学习','舒适环境','柔和入睡','关闭设备']
const feedbackLabel=r=>!r?'准备就绪':({published:'等待反馈',firmware_ok:'设备已应答',rejected:'设备拒绝',failed:'发送失败',unconfirmed:'未确认'})[r.status] || '发送中'
</script>

<style scoped>
.scenes-screen .scene-button{display:flex;align-items:center;justify-content:center;text-align:center;box-sizing:border-box;width:100%;height:44px;min-height:44px;padding:0 10px;line-height:1.4;flex-shrink:0;border-radius:10px;background:#edf3ef;color:#155c50}
</style>
