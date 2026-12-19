// Local Chrome driver shared by asset rendering and visual verification.
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process')
const WebSocket=require('ws')
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function openChrome(){
  const profile=path.resolve(__dirname,'../unpackage/verification/chrome-'+Date.now())
  fs.mkdirSync(profile,{recursive:true})
  const process=spawn(global.process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{windowsHide:true,stdio:'ignore'})
  let socket
  try{
    const portFile=path.join(profile,'DevToolsActivePort')
    for(let i=0;!fs.existsSync(portFile)&&i<80;i++)await sleep(150)
    if(!fs.existsSync(portFile))throw Error('Chrome debugger did not start')
    const port=fs.readFileSync(portFile,'utf8').split('\n')[0]
    const targets=await(await fetch(`http://127.0.0.1:${port}/json/list`)).json()
    socket=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl)
    await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true})})
    let id=0;const waiting=new Map(),errors=[]
    socket.addEventListener('message',event=>{const data=JSON.parse(event.data);if(data.id){const task=waiting.get(data.id);if(task){waiting.delete(data.id);data.error?task.reject(Error(JSON.stringify(data.error))):task.resolve(data.result)}}if(data.method==='Runtime.exceptionThrown')errors.push(data.params.exceptionDetails)})
    const call=(method,params={})=>new Promise((resolve,reject)=>{const key=++id,timer=setTimeout(()=>{waiting.delete(key);reject(Error('Chrome timeout: '+method))},12000);waiting.set(key,{resolve:v=>{clearTimeout(timer);resolve(v)},reject:e=>{clearTimeout(timer);reject(e)}});socket.send(JSON.stringify({id:key,method,params}))})
    const evaluate=async expression=>{const result=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails));return result.result.value}
    await call('Runtime.enable');await call('Page.enable')
    return {call,evaluate,errors,close(){socket.close();process.kill()}}
  }catch(error){socket?.close();process.kill();throw error}
}
module.exports={openChrome,sleep}
