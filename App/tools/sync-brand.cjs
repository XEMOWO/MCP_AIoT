// Declarative uni-app config cannot import runtime JSON. Generate only brand fields.
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
const read = name => fs.readFileSync(path.join(root, name), 'utf8').replace(/^\uFEFF/, '')
const brand = JSON.parse(read('config/brand.json'))
const check = process.argv.includes('--check')
function update(name, content) {
  if (read(name) === content) return
  if (check) throw Error(`${name} 品牌配置未同步，请运行 node tools/sync-brand.cjs`)
  fs.writeFileSync(path.join(root, name), content)
}
let manifest = read('manifest.json')
for (const [key, value] of Object.entries({ name: brand.launcherName || brand.appName, description: brand.productName || brand.homeSubtitle, versionName: brand.version, versionCode: brand.versionCode })) {
  manifest = manifest.replace(new RegExp(`("${key}"\\s*:\\s*)"[^"\\r\\n]*"`), (_, prefix) => prefix + JSON.stringify(value))
}
// h5 title is consumed by HBuilderX at compile time.
if (/"h5"\s*:/.test(manifest)) {
  // This project owns this generated title field; preserve other h5 options.
  manifest = manifest.replace(/("h5"\s*:\s*\{\s*"title"\s*:\s*)"[^"\r\n]*"/, (_, prefix) => prefix + JSON.stringify(brand.webTitle))
} else manifest = manifest.replace(/("vueVersion"\s*:)/, `"h5": { "title": ${JSON.stringify(brand.webTitle)} },\n    $1`)
update('manifest.json', manifest)
const pages = JSON.parse(read('pages.json'))
pages.globalStyle.navigationBarTitleText = brand.appName
if (brand.primaryColor) pages.tabBar.selectedColor = brand.primaryColor.toLowerCase()
for (const page of pages.pages) page.style.navigationBarTitleText = brand.webTitle
update('pages.json', JSON.stringify(pages, null, 2) + '\n')
update('index.html', read('index.html').replace(/<title>.*?<\/title>/, `<title>${brand.webTitle}</title>`))
console.log(check ? 'PASS: centralized brand matches manifest, routes and HTML' : 'Brand config synchronized')
