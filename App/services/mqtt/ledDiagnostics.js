// Opt-in, bounded memory only; no UI, storage or SQL writes.
let enabled=false
const events=[]
export const ledDiagnostics={
 enable(value=true){enabled=!!value;if(!enabled)events.length=0},
 record(type,detail={}){if(!enabled)return;events.push({type,time:Date.now(),...detail});if(events.length>300)events.shift()},
 snapshot(){return events.map(e=>({...e}))}
}

// Debugger access is opt-in; the ring remains empty until enable(true).
globalThis.__LED_PERF__=ledDiagnostics
