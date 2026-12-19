// Import the implementation explicitly: the package's browser entry needs self already.
import { AbortController, AbortSignal } from 'abort-controller/dist/abort-controller.mjs'

// App's JS service has no DOM. Supply only globals used during MQTT.js module loading;
// WebSocket transport still uses uni.connectSocket, with no fake window/document.
export function prepareAppMqttRuntime(root = globalThis) {
  if (typeof root.self === 'undefined') root.self = root
  if (typeof root.navigator === 'undefined') root.navigator = { language: 'zh-CN', userAgent: 'uni-app' }
  if (typeof root.AbortController === 'undefined') root.AbortController = AbortController
  if (typeof root.AbortSignal === 'undefined') root.AbortSignal = AbortSignal
  if (typeof root.self.AbortController === 'undefined') root.self.AbortController = root.AbortController
  if (typeof root.self.AbortSignal === 'undefined') root.self.AbortSignal = root.AbortSignal
}

// #ifdef APP-PLUS
prepareAppMqttRuntime()
// #endif
