// Smoke-test the built H5 with local Chrome. No npm installation needed.
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const { spawn } = require('node:child_process')
const assert = require('node:assert/strict')
const brand=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../config/brand.json'),'utf8'))
const root = path.resolve(__dirname, '../unpackage/verification/h5')
const output = path.resolve(process.env.H5_CHECK_OUTPUT || path.join(__dirname, '../unpackage/verification/app32/browser'))
fs.mkdirSync(output,{recursive:true})
const chromePath = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const profile = path.join(output, 'browser-profile-' + Date.now())
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' }
const server = http.createServer((req, res) => {
  const requested = path.resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname))
  if (!requested.startsWith(root + path.sep) && requested !== root) { res.writeHead(403); res.end(); return }
  const file = requested === root ? path.join(root, 'index.html') : requested
  if (req.url === '/favicon.ico') { res.writeHead(204); res.end(); return }
  fs.readFile(file, (error, data) => { res.writeHead(error ? 404 : 200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' }); res.end(error ? 'Not found' : data) })
})
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const { WebSocket, WebSocketServer }=require('ws')
const packet=require('mqtt-packet')
const broker=new WebSocketServer({host:'127.0.0.1',port:0})
const sent=[]
let led={r:255,g:180,b:50,brightness:50,mode:'static'},ledOn=true,clock='off'
broker.on('connection',socket=>{
  const parser=packet.parser(),reply=p=>socket.send(packet.generate(p))
  const status=payload=>reply({cmd:'publish',topic:'home/your-device/demo/status',payload,qos:0,retain:false})
  socket.on('message',data=>parser.parse(data))
  parser.on('packet',p=>{
    if(p.cmd==='connect')reply({cmd:'connack',returnCode:0,sessionPresent:false})
    if(p.cmd==='subscribe')reply({cmd:'suback',messageId:p.messageId,granted:p.subscriptions.map(()=>0)})
    if(p.cmd==='pingreq')reply({cmd:'pingresp'})
    if(p.cmd!=='publish')return
    const raw=p.payload.toString();sent.push(raw)
    const f=Object.fromEntries(raw.split(';').map(v=>v.split('=')))
    if(raw==='status=query')status('SHT30_temp=28.1;SHT30_hum=34.7;presence=1;relay=0;eco2=419;ch2o=2;tvoc=12;pm25=4;pm10=4')
    if(raw==='radar=query')status('presence=1')
    if(raw==='net=query')status('wifi=ok;mqtt=ok;ntp=Wed Nov 25 20:56:49 2026')
    if(raw==='ac=list')status('ac_count=2;g1=0011;g3=AABB')
    if(raw==='air=query')status('eco2=419;ch2o=2;tvoc=12;pm25=4;pm10=4;M702_temp=27.4;M702_hum=53.1')
    if(raw==='sys=query')status('up=1234;rst=10;cpu=7;clk=72;tasks=4;hf=1104;hm=840;sd=616;ss=544;sw=256;ue=0;as=0;al=29;ml=29;uid=066AFF485653787287072520')
    if(f.scene)status('scene='+f.scene+';result=ok')
    if(f.radar==='auto')status('radar_auto='+ (raw.includes(';off')?'off':'on')+';enter=1;leave=5;present=0')
    if(f.led==='set'){for(const k of ['r','g','b','brightness'])led[k]=Number(f[k]);led.mode='static'}
    if(f.led==='on'){ledOn=true;led.r=255;led.g=180;led.b=50;led.mode='static'}
    if(f.led==='off'){ledOn=false;led.mode='off'}
    if(['breath','gradient','rainbow'].includes(f.led)){ledOn=true;led.mode=f.led;for(const k of ['r','g','b','brightness'])if(f[k]!==undefined)led[k]=Number(f[k])}
    if(f.led==='brightness')led.brightness=Number(f.value)
    if(f.led==='query')status('led='+(ledOn?'on':'off')+';'+Object.entries(led).map(([k,v])=>k+'='+v).join(';'))
    if(['on','off'].includes(f.clock))clock=f.clock
    if(f.clock==='query')status('clock='+clock)
    if(['mode','fan','temp'].includes(f.ac))status(`ac=${f.ac};group=${f.group || 1};value=${f.value};result=ok`)
    if(['on','off'].includes(f.ac))status(`ac=${f.group?'group'+f.group:'all'};cmd=${f.ac};result=ok`)
  })
})
let chrome, ws
async function main() {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  chrome = spawn(chromePath, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { windowsHide: true, stdio: 'ignore' })
  chrome.on('error', error => console.error(error.message))
  const portFile = path.join(profile, 'DevToolsActivePort')
  for (let i = 0; !fs.existsSync(portFile) && i < 80; i++) await sleep(250)
  assert(fs.existsSync(portFile), 'Chrome debugger did not start')
  const port = fs.readFileSync(portFile, 'utf8').split('\n')[0]
  let targets
  for (let attempt = 0; attempt < 5; attempt++) {
    try { targets = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1500) })).json(); break }
    catch (error) { if (attempt === 4) throw error; await sleep(250) }
  }
  ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl)
  await new Promise((resolve,reject) => {
    const timeout=setTimeout(()=>reject(Error('Chrome debugger connection timed out')),10000)
    ws.addEventListener('open',()=>{clearTimeout(timeout);resolve()},{once:true})
    ws.addEventListener('error',()=>{clearTimeout(timeout);reject(Error('Chrome debugger connection failed'))},{once:true})
  })
  let sequence = 0
  const pending = new Map(), errors = []
  ws.addEventListener('message', event => {
    const data = JSON.parse(event.data)
    if (data.id) { const task = pending.get(data.id); if (task) { pending.delete(data.id); data.error ? task.reject(data.error) : task.resolve(data.result) } }
    if (data.method === 'Runtime.exceptionThrown') errors.push(data.params.exceptionDetails)
    if (data.method === 'Network.responseReceived' && data.params.response.status >= 400) errors.push(data.params.response.url)
  })
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const id=++sequence,timeout=setTimeout(()=>{pending.delete(id);reject(Error('Chrome command timed out: '+method))},12000)
    pending.set(id,{resolve:value=>{clearTimeout(timeout);resolve(value)},reject:error=>{clearTimeout(timeout);reject(error)}})
    ws.send(JSON.stringify({id,method,params}))
  })
  const evaluate = async expression => {
    const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    assert(!result.exceptionDetails, JSON.stringify(result.exceptionDetails))
    return result.result.value
  }
  const clickText = text => evaluate(`(() => { const el = Array.from(document.querySelectorAll('uni-button,.uni-tabbar__item')).find(e => e.innerText.trim() === ${JSON.stringify(text)}); if (!el) throw Error('Missing button: ' + ${JSON.stringify(text)}); el.click(); return true })()`)
  const body = () => evaluate('document.body.innerText')
  const capture = async name => { await sleep(180); const png = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }); fs.writeFileSync(path.join(output, name + '.png'), Buffer.from(png.data, 'base64')) }
  await call('Runtime.enable'); await call('Network.enable'); await call('Page.enable')
  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await call('Page.addScriptToEvaluateOnNewDocument',{source:`window.WebSocket=class extends WebSocket {constructor(url,protocols){if(window.__forceMqttOffline)throw Error('TEST: WebSocket initialization failed');super('ws://127.0.0.1:${broker.address().port}',protocols)}}`})
  await call('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/` })
  await sleep(1800)
  await sleep(1600)
  const click=selector=>evaluate('document.querySelector('+JSON.stringify(selector)+').click()')
  const evidence=[]
  for(const [width,height] of [[320,740],[360,800],[390,844],[440,956]]){
   await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});await clickText('场景');await sleep(180)
   const geom=await evaluate("(()=>{const buttons=[...document.querySelectorAll('.scene-button')],nav=document.querySelector('.uni-tabbar').getBoundingClientRect();return {buttons:buttons.map(b=>{const r=b.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(b);const t=range.getBoundingClientRect();return {height:r.height,dx:Math.abs((r.left+r.right-t.left-t.right)/2),dy:Math.abs((r.top+r.bottom-t.top-t.bottom)/2)}}),last:document.querySelector('.scene-card:last-child').getBoundingClientRect().bottom,nav:nav.top,overflow:document.documentElement.scrollWidth>innerWidth}})()")
   assert.equal(geom.buttons.length,4);assert(geom.buttons.every(b=>b.height===44&&b.dx<1&&b.dy<2),JSON.stringify(geom));assert(!geom.overflow);assert(geom.last<=geom.nav+1);await capture('scenes-'+width)
   await clickText('首页');await sleep(100);await clickText('详情');await sleep(100);assert((await body()).includes('eCO₂ 为传感器估算值'));assert.equal(await evaluate("document.querySelectorAll('.quality-row').length"),6);assert(!await evaluate('document.documentElement.scrollWidth>innerWidth'));await capture('quality-'+width);await click('[aria-label="关闭面板"]');evidence.push({width,height,...geom})
  }
  await clickText('控制');await sleep(150);await click('.device-tabs > uni-button:nth-child(2)');await sleep(100)
  const start=sent.length;await click('[aria-label="运行模式制冷"]');await sleep(500);assert.deepEqual(sent.slice(start).filter(s=>s.startsWith('ac=mode')),['ac=mode;value=cool;group=1','ac=mode;value=cool;group=3']);assert(!(await body()).includes('选择要调整的空调'))
  await clickText('学习码管理');await sleep(100);assert((await body()).includes('尚未学习'));await capture('groups');await click('[aria-label="关闭面板"]')
  await clickText('数据');await sleep(150);await clickText('运行状态');await sleep(100);assert((await body()).includes('当前固件未提供运行状态数据'));await capture('system');assert(!sent.includes('sys=query'));assert.equal(errors.length,0,JSON.stringify(errors))
  fs.writeFileSync(path.join(output,'layout.json'),JSON.stringify({scope:'Compiled H5 / Chrome / local MQTT fixture, not Android device',screens:evidence,serialSparseRoutes:true,noAutomaticSysQuery:true,errors},null,2));console.log('PASS App3.2 browser: four viewport sizes, centered scene buttons, full scenes, quality table, sparse AC routing, system empty state')
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{if(ws)ws.close();if(chrome)chrome.kill();server.close();for(const s of broker.clients)s.terminate();broker.close()})

