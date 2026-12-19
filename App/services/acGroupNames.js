// Local UI metadata only. Never passed to the MQTT encoder or learned-code store.
export const AC_NAME_LIMIT=16
export function createAcGroupNames({storage,deviceKey}){
 const key='multimodal-ac-group-names-v1:'+encodeURIComponent(deviceKey)
 let saved={}
 try{const data=storage.get(key);if(data && typeof data==='object' && !Array.isArray(data))saved=data}catch{}
 const validGroup=group=>Number.isInteger(group) && group>=1 && group<=8
 const names={}
 const clean=value=>String(value ?? '').replace(/[\u0000-\u001f\u007f]/g,'').trim()
 for(let group=1;group<=8;group++){
  const name=typeof saved[group]==='string'?clean(saved[group]):''
  if(name && Array.from(name).length<=AC_NAME_LIMIT)names[group]=name
 }
 function update(group,name){
  if(!validGroup(group))throw Error('请选择码组1至8')
  const next={...names}
  if(name===null)delete next[group]
  else{
   const value=clean(name)
   if(!value)throw Error('名称不能为空')
   if(Array.from(value).length>AC_NAME_LIMIT)throw Error('名称最多16个字符')
   next[group]=value
  }
  // Commit before changing UI; a storage failure must not look like a saved name.
  storage.set(key,next)
  for(const n of Object.keys(names))delete names[n]
  Object.assign(names,next)
  return {...names}
 }
 return {snapshot:()=>({...names}),name:group=>names[group] || '码组'+group,set:(group,name)=>update(group,name),reset:group=>update(group,null)}
}
