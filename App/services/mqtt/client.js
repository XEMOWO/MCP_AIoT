// Keep this dependency order: native compatibility must run before MQTT.js evaluates.
import './appRuntime.js'
import mqtt from 'mqtt/dist/mqtt.esm'

export const connectMqtt = (url, options) => mqtt.connect(url, options)
