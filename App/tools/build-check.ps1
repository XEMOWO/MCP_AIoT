param(
    [string]$HBuilderXPath = 'C:\桌面\HBuilderX',
    [ValidateSet('h5', 'app')][string]$Platform = 'h5'
)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
$pluginRoot = Join-Path $HBuilderXPath 'plugins'
$compilerRoot = Join-Path $pluginRoot 'uniapp-cli-vite'
$entry = Join-Path $compilerRoot 'node_modules/@dcloudio/vite-plugin-uni/bin/uni.js'
if (-not (Test-Path -LiteralPath $entry)) { throw "找不到 HBuilderX Vue 3 编译器：$entry" }
$env:UNI_INPUT_DIR = $projectRoot
$env:UNI_OUTPUT_DIR = Join-Path $projectRoot "unpackage/verification/$Platform"
$env:UNI_HBUILDERX_PLUGINS = $pluginRoot
$env:UNI_PROJECT_TYPE = 'hbuilder'
$env:HX_Version = '5.34'
$env:NODE_PATH = Join-Path $compilerRoot 'node_modules'
Push-Location $projectRoot
try {
    & node (Join-Path $PSScriptRoot 'sync-brand.cjs') --check
    if ($LASTEXITCODE -ne 0) { throw 'Brand configuration check failed' }
    & node $entry build -p $Platform
    if ($LASTEXITCODE -ne 0) { throw "$Platform 编译失败，退出码 $LASTEXITCODE" }
} finally { Pop-Location }
