// Shared vector layout: native PNGs and viewport proofs use the same geometry.
const fs=require('node:fs'),path=require('node:path')
const root=path.resolve(__dirname,'..'),brand=JSON.parse(fs.readFileSync(path.join(root,'config/brand.json'),'utf8'))
const master=fs.readFileSync(path.join(root,brand.source),'utf8')
const symbol=master.slice(master.indexOf('  <g id="symbol"'),master.lastIndexOf('</svg>'))
const logo=`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="80 64 352 352">${symbol}</svg>`
const xml=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
function splash(width,height){
  const h=height/width*360,c=h*.48
  const url='data:image/svg+xml;base64,'+Buffer.from(logo).toString('base64')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 360 ${h}" preserveAspectRatio="xMidYMid meet"><rect width="360" height="${h}" fill="${brand.brandColor}"/><image x="90" y="${c-180}" width="180" height="180" preserveAspectRatio="xMidYMid meet" href="${url}"/><g font-family="Microsoft YaHei, sans-serif" text-anchor="middle"><text x="180" y="${c+58}" font-size="24" font-weight="600" fill="#F5FBFF">${xml(brand.productName)}</text><text x="180" y="${c+90}" font-size="13" letter-spacing="1" fill="${brand.highlightColor}">${xml(brand.englishShortName)}</text><text x="180" y="${c+140}" font-size="12" fill="#B6CADD">${xml(brand.tagline)}</text></g></svg>`
}
module.exports={logo,splash}
