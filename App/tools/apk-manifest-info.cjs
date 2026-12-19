// Read APK Android binary XML metadata without changing the package or its identity.
const fs=require('node:fs')
function manifestInfo(file,checks={}){
 const b=fs.readFileSync(file),u16=p=>b.readUInt16LE(p),u32=p=>b.readUInt32LE(p)
 let strings=[],info={},tags=[],appKeyCount=0
 if(checks.dcloudAppKey)info.dcloudAppKeyVerified=false
 for(let at=8;at<b.length;){
  const type=u16(at),head=u16(at+2),size=u32(at+4)
  if(size<head||size===0||at+size>b.length)throw Error('Invalid Android XML chunk')
  if(type===1){
   const count=u32(at+8),utf8=(u32(at+16)&256)!==0,start=u32(at+20)
   strings=Array.from({length:count},(_,i)=>{
    let p=at+start+u32(at+head+i*4)
    if(utf8){const len8=()=>{let n=b[p++];return n&128?((n&127)<<8)|b[p++]:n};len8();const n=len8();return b.toString('utf8',p,p+n)}
    let n=u16(p);p+=2;if(n&32768){n=((n&32767)<<16)|u16(p);p+=2}return b.toString('utf16le',p,p+n*2)
   })
  }
  if(type===0x102){
   const tag=strings[u32(at+20)],start=at+16+u16(at+24),stride=u16(at+26),count=u16(at+28)
   if(checks.dcloudAppKey&&tag==='meta-data'&&tags.at(-1)==='application'){
    const attrs={}
    for(let i=0;i<count;i++){
     const a=start+i*stride,raw=u32(a+8),t=b[a+15],data=u32(a+16)
     attrs[strings[u32(a+4)]]=raw!==0xffffffff?strings[raw]:t===3?strings[data]:null
    }
    if(attrs.name==='dcloud_appkey'){
     appKeyCount++
     info.dcloudAppKeyVerified=appKeyCount===1&&attrs.value===checks.dcloudAppKey
    }
   }
   if(tag==='manifest'||tag==='application')for(let i=0;i<count;i++){
    const a=start+i*stride,key=strings[u32(a+4)],raw=u32(a+8),t=b[a+15],data=u32(a+16)
    if(!['package','versionCode','versionName','label','icon','roundIcon','targetSdkVersion'].includes(key))continue
    info[key]=raw!==0xffffffff?strings[raw]:t===3?strings[data]:t===1?'@0x'+data.toString(16):data
   }
   tags.push(tag)
  }
  if(type===0x103)tags.pop()
  at+=size
 }
 return info
}
module.exports={manifestInfo}
// Resolve a simple string resource referenced by application android:label.
// This does not execute code from the APK or require an Android SDK installation.
function resourceString(file,resourceId){
 const b=fs.readFileSync(file),u16=p=>b.readUInt16LE(p),u32=p=>b.readUInt32LE(p)
 function pool(at){
  const head=u16(at+2),count=u32(at+8),utf8=(u32(at+16)&256)!==0,start=u32(at+20)
  return Array.from({length:count},(_,i)=>{
   let p=at+start+u32(at+head+i*4)
   if(utf8){const length=()=>{let n=b[p++];return n&128?((n&127)<<8)|b[p++]:n};length();const n=length();return b.toString('utf8',p,p+n)}
   let n=u16(p);p+=2;if(n&32768){n=((n&32767)<<16)|u16(p);p+=2}return b.toString('utf16le',p,p+n*2)
  })
 }
 const id=Number.parseInt(String(resourceId).replace(/^@/,''),16),packageId=id>>>24,typeId=(id>>>16)&255,entryId=id&65535
 let globalStrings=[]
 for(let at=u16(2);at<b.length;){
  const type=u16(at),head=u16(at+2),size=u32(at+4)
  if(!size||at+size>b.length)throw Error('Invalid resources table')
  if(type===1)globalStrings=pool(at)
  if(type===0x200&&u32(at+8)===packageId){
   const typeOffset=head>=288?u32(at+284):0
   for(let p=at+head;p<at+size;){
    const chunkType=u16(p),chunkHead=u16(p+2),chunkSize=u32(p+4)
    if(!chunkSize||p+chunkSize>at+size)throw Error('Invalid resource package')
    if(chunkType===0x201&&b[p+8]+typeOffset===typeId){
     const flags=b[p+9],count=u32(p+12),entries=p+u32(p+16),offsets=p+chunkHead
     let offset=0xffffffff
     if(flags&1){for(let i=0;i<count;i++)if(u16(offsets+i*4)===entryId){offset=u16(offsets+i*4+2)*4;break}}
     else if(entryId<count)offset=flags&2?u16(offsets+entryId*2)*4:u32(offsets+entryId*4)
     if(offset!==0xffffffff&&offset!==0x3fffc){const e=entries+offset;if(!(u16(e+2)&1)){const value=e+u16(e);if(b[value+3]===3)return globalStrings[u32(value+4)]}}
    }
    p+=chunkSize
   }
  }
  at+=size
 }
 return null
}
module.exports.resourceString=resourceString
if(require.main===module)console.log(JSON.stringify(manifestInfo(process.argv[2]),null,2))
