// MQTT.js owns MQTT framing. This adapter only implements the WebSocket transport.
export class UniSocket {
  constructor(url, protocols) {
    this.OPEN=1;this.CLOSED=3;this.CONNECTING=0;this.CLOSING=2;this.readyState=0; this.bufferedAmount=0; this.listeners={}
    this.task=uni.connectSocket({url,protocols,complete:()=>{}})
    this.task.onOpen(e=>{this.readyState=1;this.emit('open',e)})
    this.task.onMessage(e=>this.emit('message',{data:e.data}))
    this.task.onError(e=>this.emit('error',e))
    this.task.onClose(e=>{this.readyState=3;this.emit('close',e)})
  }
  addEventListener(name,fn) {(this.listeners[name] ||= []).push(fn)}
  emit(name,e) {for(const fn of this.listeners[name]||[])fn(e)}
  send(data) {const bytes=data instanceof ArrayBuffer?data:data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength);this.task.send({data:bytes,fail:e=>this.emit('error',e)})}
  close() {this.readyState=2;this.task.close({})}
}
