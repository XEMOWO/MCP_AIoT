import {colorName} from '../utils/color.js'
import {colorPresets} from '../config/device.js'

// App renderjs has its own detached Vue root. The actual element is supplied by
// the change-prop descriptors / $ownerInstance, unlike the H5 component $el.
export function createLedRenderBinding(vm) {
  let config,owner,bound,gesture,element,frame=null,tries=0,destroyed=false
  function attach(){
    if(destroyed || !config)return
    const selector=config.kind==='wheel'?'.hsv-wheel':'.led-range'
    const hosts=[bound?.$el,owner?.$el,vm.$ownerInstance?.$el,vm.$el]
    let root,host
    for(const candidate of hosts){
      if(typeof candidate?.querySelector!=='function')continue
      const found=candidate.matches?.(selector)?candidate:candidate.querySelector(selector)
      if(found){root=found;host=candidate;break}
    }
    if(!root){
      // On App the change-prop can arrive before children are inserted.
      if(tries++<30 && frame===null)frame=requestAnimationFrame(()=>{frame=null;attach()})
      return
    }
    if(element!==root){gesture?.destroy();element=root;gesture=createLedGestureView(root,config,event=>(owner || vm.$ownerInstance).callMethod('onGesture',event),host)}
    else gesture.sync(config)
  }
  return {
    sync(value,nextOwner,nextBound){config=value;owner=nextOwner || owner;bound=nextBound || bound;tries=0;attach()},
    destroy(){destroyed=true;if(frame!==null)cancelAnimationFrame(frame);gesture?.destroy();gesture=null}
  }
}

// Runs inside renderjs (the WebView), never the App logic thread. No Vue state,
// storage, MQTT or native bridge calls in pointermove/paint. Also testable in DOM fixtures.
export function createLedGestureView(root, options, emit, host=root) {
  const win=root.ownerDocument.defaultView
  let config=options,active=false,pointer=null,rect=null,point=null,frame=null
  let value=config.value,lastSent=0,lastValue,inputAt=0,paintAt=0,moves=0,paints=0,maxPaintWait=0
  const cursor=root.querySelector('.wheel-cursor'),center=root.querySelector('.wheel-center')
  const name=host.querySelector('.color-name'),hex=host.querySelector('.color-hex'),rgbLabel=host.querySelector('.color-rgb')
  const fill=root.querySelector('.range-fill'),thumb=root.querySelector('.range-thumb'),label=root.querySelector('.range-value')
  const track=root.querySelector('.range-track') || root
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v))
  function paintValue(next) {
    value=next
    root.setAttribute('aria-valuetext',config.kind==='wheel'?value:String(value)+(config.unit || ''))
    if(config.kind==='wheel') {
      const c=value.slice(1).match(/../g).map(v=>parseInt(v,16)/255),max=Math.max(...c),min=Math.min(...c),d=max-min
      let h=d===0?0:max===c[0]?((c[1]-c[2])/d+6)%6:max===c[1]?(c[2]-c[0])/d+2:(c[0]-c[1])/d+4
      const a=h*Math.PI/3,s=max===0?0:d/max
      const box=rect || root.getBoundingClientRect(),radius=Math.min(box.width,box.height)/2
      const safeRadius=Math.max(0,radius-(cursor.offsetWidth || 22)/2)
      cursor.style.left=(50+Math.cos(a)*s*safeRadius/(box.width || 1)*100)+'%';cursor.style.top=(50+Math.sin(a)*s*safeRadius/(box.height || 1)*100)+'%';cursor.style.backgroundColor=value
      cursor.style.visibility=radius>0?'visible':'hidden'
      center.style.backgroundColor=value;center.style.color=s>.5?'#fff':'#30584f'
      if(name)name.textContent=colorPresets.find(item=>item.rgb===value)?.name || colorName(value)
      if(hex)hex.textContent=value
      if(rgbLabel)rgbLabel.textContent='RGB '+value.slice(1).match(/../g).map(v=>parseInt(v,16)).join(' · ')
    } else {
      const percent=100*(value-config.min)/(config.max-config.min)
      fill.style.width=percent+'%';thumb.style.left=percent+'%';label.textContent=value+(config.unit || '')
      root.setAttribute('aria-valuenow',String(value))
    }
  }
  function colorAt(x,y) {
    const radius=Math.min(rect.width,rect.height)/2,dx=x-rect.left-rect.width/2,dy=y-rect.top-rect.height/2
    const hue=(Math.atan2(dy,dx)*180/Math.PI+360)%360,s=clamp(Math.hypot(dx,dy)/radius,0,1),c=s,xv=c*(1-Math.abs((hue/60)%2-1)),m=1-c
    const rgb=hue<60?[c,xv,0]:hue<120?[xv,c,0]:hue<180?[0,c,xv]:hue<240?[0,xv,c]:hue<300?[xv,0,c]:[c,0,xv]
    return '#'+rgb.map(v=>Math.round((v+m)*255).toString(16).padStart(2,'0')).join('').toUpperCase()
  }
  function send(final) {
    if(!config.enabled)return
    if(final || (config.kind!=='wheel' && value!==lastValue && Date.now()-lastSent >= config.interval)) {
      lastValue=value;lastSent=Date.now()
      emit({value,final,inputAt,paintAt,moves,paints,maxPaintWait})
    }
  }
  function paint(notify=true) {
    if(frame!==null){win.cancelAnimationFrame(frame);frame=null}
    if(!rect || !point || !root.isConnected)return
    const next=config.kind==='wheel'?colorAt(point.x,point.y):clamp(config.min+Math.round(((point.x-rect.left)/rect.width)*(config.max-config.min)/config.step)*config.step,config.min,config.max)
    paintAt=Date.now();maxPaintWait=Math.max(maxPaintWait,paintAt-inputAt);paints++
    paintValue(next);if(notify)send(false)
  }
  function start(e) {
    if(!config.enabled || active || (e.button!==undefined && e.button!==0))return
    rect=track.getBoundingClientRect();if(!rect.width)return
    active=true;pointer=e.pointerId;moves=0;paints=0;maxPaintWait=0;lastSent=0;lastValue=undefined
    try{if(pointer!==undefined)root.setPointerCapture?.(pointer)}catch(_){}move(e)
  }
  function move(e) {
    if(!active || e.pointerId!==pointer)return
    e.preventDefault();inputAt=Date.now();point={x:e.clientX,y:e.clientY};moves++
    if(frame===null)frame=win.requestAnimationFrame(()=>{frame=null;paint()})
  }
  function end(e) {
    if(!active || e.pointerId!==pointer)return
    if(!root.isConnected){cancel();return}
    inputAt=Date.now();point={x:e.clientX,y:e.clientY};paint(false);active=false;send(true)
    try{if(pointer!==undefined)root.releasePointerCapture?.(pointer)}catch(_){}pointer=null
  }
  function cancel() {
    active=false;pointer=null;point=null
    if(frame!==null){win.cancelAnimationFrame(frame);frame=null}
    paintValue(config.value)
  }
  function key(e) {
    if(!config.enabled || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key))return
    e.preventDefault()
    if(config.kind==='wheel') {
      // Keyboard changes are discrete, handled through the same component method.
      emit({key:e.key,final:true,inputAt:Date.now()});return
    }
    const positive=['ArrowRight','ArrowUp'].includes(e.key)
    paintValue(e.key==='Home'?config.min:e.key==='End'?config.max:clamp(value+(positive?config.step:-config.step),config.min,config.max));send(true)
  }
  // Touch fallback is needed for WebViews without PointerEvent. ChangedTouches
  // supplies final client coordinates; never mix pageX with a viewport rect.
  let touchId=null,ignoreMouseUntil=0
  const touchPoint=e=>Array.from(e.changedTouches || []).find(t=>t.identifier===touchId)
  const touchEvent=(e,t)=>({pointerId:t.identifier,clientX:t.clientX,clientY:t.clientY,preventDefault:()=>e.preventDefault()})
  const handlers=win.PointerEvent?{pointerdown:start,pointermove:move,pointerup:end,pointercancel:cancel,lostpointercapture:()=>{if(active)cancel()},keydown:key}:{
    touchstart(e){if(active || e.touches.length!==1)return;const t=e.changedTouches[0];touchId=t.identifier;ignoreMouseUntil=Date.now()+800;start(touchEvent(e,t))},
    touchmove(e){const t=touchPoint(e);if(t)move(touchEvent(e,t))},
    touchend(e){const t=touchPoint(e);if(t){end(touchEvent(e,t));touchId=null}},
    touchcancel(){touchId=null;cancel()},
    mousedown(e){if(Date.now()>=ignoreMouseUntil)start(e)},mousemove:move,mouseup:end,mouseleave(){if(active)cancel()},keydown:key
  }
  Object.entries(handlers).forEach(([type,fn])=>root.addEventListener(type,fn,{passive:false}))
  paintValue(value)
  return {
    sync(next){config=next;if(!config.enabled)cancel();else if(!active)paintValue(config.value)},
    destroy(){cancel();Object.entries(handlers).forEach(([type,fn])=>root.removeEventListener(type,fn))}
  }
}
