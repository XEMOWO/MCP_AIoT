// All raster sizes are rendered from the vector master, never from another PNG.
const fs=require('node:fs'),path=require('node:path')
const {openChrome}=require('./chrome-driver.cjs')
const {logo:launchLogo,splash:makeSplash}=require('./splash-layout.cjs')
const root=path.resolve(__dirname,'..'),brand=JSON.parse(fs.readFileSync(path.join(root,'config/brand.json'),'utf8'))
const write=(file,data)=>{fs.mkdirSync(path.dirname(path.join(root,file)),{recursive:true});fs.writeFileSync(path.join(root,file),data)}
const xml=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
async function main(){
  const svg=fs.readFileSync(path.join(root,brand.source),'utf8')
  const defs=svg.match(/<defs>[\s\S]*?<\/defs>/)[0]
  const symbol=svg.slice(svg.indexOf('  <g id="symbol"'),svg.lastIndexOf('</svg>'))
  // 108dp adaptive canvas: artwork fits the central 66dp safe circle.
  const foreground=`<svg xmlns="http://www.w3.org/2000/svg" width="432" height="432" viewBox="0 0 512 512">${symbol.replace('scale(1.12)','scale(.94)')}</svg>`
  const background=`<svg xmlns="http://www.w3.org/2000/svg" width="432" height="432" viewBox="0 0 512 512">${defs}<rect width="512" height="512" fill="url(#surface)"/><rect width="512" height="512" fill="url(#focus)"/></svg>`
  write('static/brand/adaptive/foreground.svg',foreground)
  write('static/brand/adaptive/background.svg',background)
  // Resource kit only. App-Plus has no verified adaptive icon schema key.
  write('static/brand/adaptive/res/mipmap-anydpi-v26/ic_launcher.xml','<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n  <background android:drawable="@drawable/multimodal_background"/>\n  <foreground android:drawable="@drawable/multimodal_foreground"/>\n</adaptive-icon>\n')
  const master='data:image/svg+xml;base64,'+Buffer.from(svg).toString('base64')
  const splash=makeSplash(1080,1882)
  write('static/brand/launch-logo.svg',launchLogo)
  write('static/brand/launch.svg',splash)
  const chrome=await openChrome()
  const inventory=[]
  try{
    async function render(source,file,width,height=width){
      const url='data:image/svg+xml;base64,'+Buffer.from(source).toString('base64')
      const data=await chrome.evaluate(`new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>{const canvas=document.createElement('canvas');canvas.width=${width};canvas.height=${height};canvas.getContext('2d').drawImage(image,0,0,${width},${height});resolve(canvas.toDataURL('image/png').split(',')[1])};image.onerror=()=>reject(new Error('SVG decode failed'));image.src=${JSON.stringify(url)}})`)
      write(file,Buffer.from(data,'base64'));inventory.push({file,width,height})
    }
    for(const size of [48,64,72,96,144,192,512,1024])await render(svg,`static/brand/logo-${size}.png`,size)
    fs.copyFileSync(path.join(root,'static/brand/logo-192.png'),path.join(root,'static/logo.png'))
    await render(foreground,'static/brand/adaptive/res/drawable-nodpi/multimodal_foreground.png',432)
    await render(background,'static/brand/adaptive/res/drawable-nodpi/multimodal_background.png',432)
    const foregroundUrl='data:image/svg+xml;base64,'+Buffer.from(foreground).toString('base64')
    const adaptiveMaxRadiusDp=await chrome.evaluate(`new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>{const c=document.createElement('canvas');c.width=c.height=432;const x=c.getContext('2d');x.drawImage(i,0,0,432,432);const p=x.getImageData(0,0,432,432).data;let radius=0;for(let y=0;y<432;y++)for(let k=0;k<432;k++)if(p[(y*432+k)*4+3]>0)radius=Math.max(radius,Math.hypot(k+.5-216,y+.5-216)/4);resolve(radius)};i.onerror=reject;i.src=${JSON.stringify(foregroundUrl)}})`)
    if(adaptiveMaxRadiusDp>33)throw Error('Adaptive artwork extends beyond the central 66dp safe circle')
    await render(launchLogo,'static/brand/launch-logo.png',512)
    for(const [density,width,height] of [['hdpi',480,762],['xhdpi',720,1242],['xxhdpi',1080,1882]]){
      await render(makeSplash(width,height),`static/brand/launch-${density}.png`,width,height)
      // Only the outermost flat background pixels stretch. All lettering and the
      // core stay in fixed patches. Transparent 1px border follows Android .9 spec.
      const data=await chrome.evaluate(`new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>{const c=document.createElement('canvas');c.width=${width+2};c.height=${height+2};const x=c.getContext('2d');x.drawImage(i,1,1);x.fillStyle='#000';for(const n of [1,${width}])x.fillRect(n,0,1,1);for(const n of [1,${height}])x.fillRect(0,n,1,1);x.fillRect(1,${height+1},${width},1);x.fillRect(${width+1},1,1,${height});resolve(c.toDataURL('image/png').split(',')[1])};i.onerror=reject;i.src=${JSON.stringify('data:image/svg+xml;base64,'+Buffer.from(makeSplash(width,height)).toString('base64'))}})`)
      const file=`static/brand/launch-${density}.9.png`;write(file,Buffer.from(data,'base64'));inventory.push({file,width:width+2,height:height+2})
    }
    // Visual proof: square, circular launcher mask and native small sizes.
    const sheet=await chrome.evaluate(`new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>{const c=document.createElement('canvas');c.width=900;c.height=380;const x=c.getContext('2d');x.fillStyle='#EDF2F4';x.fillRect(0,0,900,380);x.fillStyle='#071B36';x.font='18px sans-serif';x.fillText('Multimodal Terminal / icon & mask proof',30,34);x.drawImage(image,30,70,256,256);x.save();x.beginPath();x.arc(450,198,128,0,Math.PI*2);x.clip();x.drawImage(image,322,70,256,256);x.restore();for(const [i,size] of [48,72,96].entries()){x.drawImage(image,630,70+i*98,size,size);x.fillText(size+' px',748,98+i*98)}resolve(c.toDataURL('image/png').split(',')[1])};image.onerror=reject;image.src=${JSON.stringify(master)}})`)
    write('static/brand/icon-proof.png',Buffer.from(sheet,'base64'))
    write('static/brand/resources.json',JSON.stringify({source:brand.source,generatedFrom:'SVG',adaptiveMaxRadiusDp,adaptiveSafeRadiusDp:33,png:inventory},null,2)+'\n')
    const manifestPath=path.join(root,'manifest.json'),manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'))
    const distribute=manifest['app-plus'].distribute
    distribute.icons={...distribute.icons,android:{...distribute.icons?.android,...Object.fromEntries(Object.entries({mdpi:48,hdpi:72,xhdpi:96,xxhdpi:144,xxxhdpi:192}).map(([key,size])=>[key,'static/brand/logo-'+size+'.png']))}}
    distribute.splashscreen={...distribute.splashscreen,androidStyle:'default',android:{...distribute.splashscreen?.android,hdpi:'static/brand/launch-hdpi.9.png',xhdpi:'static/brand/launch-xhdpi.9.png',xxhdpi:'static/brand/launch-xxhdpi.9.png'},androidNavigationBarColor:brand.brandColor}
    manifest['app-plus'].splashscreen.waiting=false
    fs.writeFileSync(manifestPath,JSON.stringify(manifest,null,4)+'\n')
    console.log('SVG export complete: '+inventory.length+' PNGs, Android icons/custom launch images, optional adaptive kit; native IDs untouched.')
  }finally{chrome.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1})
