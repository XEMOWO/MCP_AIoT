export function historyStatistics(rows) {
 const count=rows.reduce((n,r)=>n+r.samples,0)
 return {count,min:count?Math.min(...rows.map(r=>r.min)):null,max:count?Math.max(...rows.map(r=>r.max)):null,average:count?rows.reduce((n,r)=>n+r.value*r.samples,0)/count:null}
}
export function timeTicks(start,end,hours,maxLabels=5) {
 if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return []
 const step=(hours<=1/6?60000:hours<=1?15*60000:hours<=6?2*3600000:hours<=12?3*3600000:hours<=24?6*3600000:hours<=168?2*86400000:7*86400000)
 const ticks=[]
 // Align day boundaries to China Standard Time, independent of phone timezone.
 const offset=8*3600000
 for(let t=Math.ceil((start+offset)/step)*step-offset;t<=end;t+=step)ticks.push({time:t,x:100*(t-start)/(end-start)})
 const stride=Math.max(1,Math.ceil(ticks.length/maxLabels))
 return ticks.map((tick,i)=>({...tick,labelled:i%stride===0}))
}

// Pixel geometry must use the rendered plot size, not a guessed 260px width.
// Points still represent real SQLite bucket averages; never interpolate gaps.
export function chartLines(points,gaps,step,start,width,height) {
 if(!(width>0 && height>0))return []
 return points.slice(1).flatMap((p,i)=>{
  const a=points[i]
  if(!connectHistoryPoints(a,p,gaps,step,start))return []
  const dx=(p.x-a.x)*width/100,dy=-(p.y-a.y)*height/100
  return [{left:a.x+'%',top:(100-a.y)+'%',width:Math.hypot(dx,dy)+'px',transform:`translateY(-50%) rotate(${Math.atan2(dy,dx)*180/Math.PI}deg)`}]
 })
}

// A display bucket is an average, not a 30-second raw sample. A short raw gap
// inside adjacent populated buckets must not turn a trend into isolated dots.
// Empty display buckets and gaps longer than one display interval still break.
export function connectHistoryPoints(a,b,gaps,step,start){
 if(!(step>0) || b.t<=a.t)return false
 // The firmware upgrade explicitly allows seven-day averages up to 24 h apart.
 // This joins real observations only; it never inserts missing buckets.
 if(step===6*3600000)return b.t-a.t<=86400000 && !gaps.some(g=>(g.duration ?? g.end-g.start)>86400000 && g.start<b.t && g.end>a.t)
 if(Math.floor((b.t-start)/step)-Math.floor((a.t-start)/step)>1 || b.t-a.t>step*2)return false
 return !gaps.some(g=>(g.duration ?? g.end-g.start)>Math.max(90000,step) && g.start<b.t && g.end>a.t)
}

// Render a real SVG path, with separate subpaths for missing intervals. Image
// scaling removes the App logic/view selector-measurement roundtrip entirely.
export function historyLineSvg(points,gaps,step,start,color='#175d52',dashed=false){
 const segments=[],missing=[]
 for(let i=1;i<points.length;i++){
  const a=points[i-1],b=points[i]
  const xy=p=>`${(p.x*10).toFixed(3)} ${((100-p.y)*1.8).toFixed(3)}`
  if(b.t<=a.t)continue
  if(!connectHistoryPoints(a,b,gaps,step,start)){missing.push(`M${xy(a)} L${xy(b)}`);continue}
  segments.push(`${i>1 && connectHistoryPoints(points[i-2],a,gaps,step,start)?'':'M'+xy(a)+' '}L${xy(b)}`)
 }
 if(!segments.length && !missing.length)return ''
 const stroke=['#175d52','#2475a4','#D97706','#2563EB'].includes(color)?color:'#175d52'
 const path=(d,extra)=>`<path d="${d.join(' ')}" fill="none" stroke="${stroke}" stroke-width="2" ${extra} stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 180" preserveAspectRatio="none">${path(segments,dashed?'stroke-dasharray="5 4"':'')}${missing.length?path(missing,'stroke-dasharray="2 6" opacity="0.35" data-gap="true"'):''}</svg>`
 return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)
}
