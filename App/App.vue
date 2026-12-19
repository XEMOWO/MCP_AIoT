<script>
	import brand from './config/brand.json'
	import {collectorState} from './services/nativeCollector.js'
	import { startMqtt, refreshDeviceStatus, flushLedPreferences, setAppActive } from './store/device.js'
	export default {
		onLaunch: function() {
			startMqtt()
			uni.onNetworkStatusChange(e => { if(e.isConnected && (!collectorState.supported || collectorState.enabled)) startMqtt() })
			console.log('App Launch')
		},
		onShow: function() {
			setAppActive(true)
			refreshDeviceStatus()
			// #ifdef H5
			document.title = brand.webTitle
			// #endif
			console.log('App Show')
		},
		onHide: function() {
            setAppActive(false)
            flushLedPreferences()
			console.log('App Hide')
		}
	}
</script>

<style>
	@import './styles/common.css';
	@import './styles/control.css';
	@import './styles/terminal.css';
	@import './styles/v3.css';
	@import './styles/round12.css';
</style>
