// 仅供固件尚无协议的场景保留本地预览。基础设备由 services/mqtt 接入。
// 后续仅在协议、鉴权和超时策略确认后替换此边界。
export function submitLocalCommand() {
  return { status: 'local_only', message: '本地预览 · 未发送，无设备应答' }
}
