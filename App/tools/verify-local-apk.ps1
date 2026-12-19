#requires -Version 7.0
param(
    [Parameter(Mandatory=$true)][string]$ApkPath,
    [Parameter(Mandatory=$true)][string]$BuildConfig,
    [string]$ReportPath
)
$ErrorActionPreference = 'Stop'
function Get-PixelDigest([string]$Path) {
    # Compare decoded pixels: aapt may recompress PNG without changing artwork.
    Add-Type -AssemblyName System.Drawing
    $image = [Drawing.Bitmap]::new($Path)
    $bitmap = [Drawing.Bitmap]::new($image.Width,$image.Height,[Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $graphics = [Drawing.Graphics]::FromImage($bitmap)
    try {
        $graphics.DrawImageUnscaled($image,0,0)
        $rectangle = [Drawing.Rectangle]::new(0,0,$bitmap.Width,$bitmap.Height)
        $data = $bitmap.LockBits($rectangle,[Drawing.Imaging.ImageLockMode]::ReadOnly,[Drawing.Imaging.PixelFormat]::Format32bppArgb)
        try {
            $bytes = [byte[]]::new([Math]::Abs($data.Stride)*$bitmap.Height)
            [Runtime.InteropServices.Marshal]::Copy($data.Scan0,$bytes,0,$bytes.Length)
            $sha = [Security.Cryptography.SHA256]::Create()
            try { $digest = [Convert]::ToHexString($sha.ComputeHash($bytes)) } finally { $sha.Dispose() }
            return [pscustomobject]@{width=$bitmap.Width;height=$bitmap.Height;sha256=$digest}
        } finally { $bitmap.UnlockBits($data) }
    } finally { $graphics.Dispose();$bitmap.Dispose();$image.Dispose() }
}
$projectRoot = Split-Path $PSScriptRoot -Parent
$cfg = Get-Content -LiteralPath $BuildConfig -Raw | ConvertFrom-Json
$source = Get-Content -LiteralPath (Join-Path $projectRoot 'manifest.json') -Raw | ConvertFrom-Json
$resolvedApk = (Resolve-Path -LiteralPath $ApkPath).Path
$inspection = Join-Path $projectRoot ('unpackage/verification/local-android/apk-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $inspection -Force | Out-Null
if (-not $ReportPath) { $ReportPath = Join-Path $inspection 'verified.json' }
if ((Get-Item -LiteralPath $resolvedApk).Length -lt 1048576) { throw 'APK is implausibly small for the existing native app' }
$java = Join-Path $cfg.javaHome 'bin/java.exe'
$signer = Join-Path $cfg.androidSdk ('build-tools/' + $cfg.buildTools + '/lib/apksigner.jar')
$signed = (& $java -jar $signer verify --print-certs $resolvedApk 2>&1 | Out-String)
if ($LASTEXITCODE -ne 0) { throw 'APK cryptographic signature validation failed' }
$fingerprint = [regex]::Match($signed,'certificate SHA-256 digest:\s*([a-fA-F0-9]+)').Groups[1].Value.ToLowerInvariant()
$sha1 = [regex]::Match($signed,'certificate SHA-1 digest:\s*([a-fA-F0-9]+)').Groups[1].Value.ToLowerInvariant()
if ($fingerprint -ne $cfg.certificateSha256) { throw 'APK certificate differs from the baseline; no replacement or install allowed' }
if ($sha1 -ne '0ded28f0ca962dae8cd5b4b0b995b3f24b92129e') { throw 'APK certificate SHA1 differs from the registered original identity' }
if (-not $env:TERMINAL_ANDROID_APPKEY) { throw 'Local AppKey required for APK verification' }
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead($resolvedApk)
try {
    foreach ($file in @('AndroidManifest.xml','resources.arsc','classes.dex','assets/data/dcloud_properties.xml','assets/data/dcloud_control.xml')) {
        $entry = $zip.GetEntry($file)
        if (-not $entry) { throw "APK structure missing: $file" }
        if ($file -ne 'classes.dex') { [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,(Join-Path $inspection ([IO.Path]::GetFileName($file))),$true) }
    }
    if (-not @($zip.Entries | Where-Object FullName -Match '^lib/[^/]+/[^/]+\.so$').Count) { throw 'APK native ABI libraries are missing' }
    [xml]$features = Get-Content -LiteralPath (Join-Path $inspection 'dcloud_properties.xml') -Raw
    if (-not $features.SelectSingleNode('//features/feature[@name="Sqlite" and @value="io.dcloud.feature.sqlite.DataBaseFeature"]')) { throw 'APK SQLite feature registration is missing' }
    [xml]$control=Get-Content -LiteralPath (Join-Path $inspection 'dcloud_control.xml') -Raw
    $apps=@($control.SelectNodes('//app[@appid]'))
    if ($apps.Count -ne 1 -or $apps[0].GetAttribute('appid') -cne $cfg.appId) { throw 'Packaged dcloud_control.xml AppID mismatch' }
    $metadataScript = @'
const fs=require('node:fs'),path=require('node:path');
const {manifestInfo,resourceString}=require('./tools/apk-manifest-info.cjs');
const p=process.env.TERMINAL_APK_INSPECTION,expected=JSON.parse(fs.readFileSync('manifest.json','utf8'));
const m=manifestInfo(path.join(p,'AndroidManifest.xml'),{dcloudAppKey:process.env.TERMINAL_ANDROID_APPKEY}),label=resourceString(path.join(p,'resources.arsc'),m.label)||m.label;
if(!m.dcloudAppKeyVerified)throw Error('APK application dcloud_appkey differs from local encrypted configuration');
if(m.package!=='com.xiaoan.desktop')throw Error('Android package changed');
if(label!==expected.name)throw Error('Launcher name mismatch: '+label);
if(Number(m.versionCode)!==Number(expected.versionCode)||m.versionName!==expected.versionName)throw Error('APK version differs from source manifest');
const icon=resourceString(path.join(p,'resources.arsc'),m.icon);
if(!icon||!/^res\//.test(icon))throw Error('Native launcher icon reference could not be resolved');
console.log(JSON.stringify({...m,label,iconFile:icon}));
'@
    $savedInspection = $env:TERMINAL_APK_INSPECTION
    try {
        $env:TERMINAL_APK_INSPECTION = $inspection
        Push-Location $projectRoot
        try { $metadataJson = $metadataScript | & node; if ($LASTEXITCODE -ne 0) { throw 'APK package/version/name/icon metadata check failed' } }
        finally { Pop-Location }
    } finally { $env:TERMINAL_APK_INSPECTION = $savedInspection }
    $metadata = $metadataJson | ConvertFrom-Json
    $nativeIcon = $zip.GetEntry($metadata.iconFile)
    if (-not $nativeIcon) { throw 'Referenced native launcher icon is not in the APK' }
    $iconFile = Join-Path $inspection 'native-launcher-icon.png'
    [IO.Compression.ZipFileExtensions]::ExtractToFile($nativeIcon,$iconFile,$true)
    $iconPixels = Get-PixelDigest $iconFile
    if ($iconPixels.width -ne $iconPixels.height -or $iconPixels.width -notin @(48,72,96,144,192,1024)) { throw 'Unexpected launcher icon dimensions' }
    $sourceIcon = Join-Path $projectRoot ('static/brand/logo-'+$iconPixels.width+'.png')
    if ((Get-PixelDigest $sourceIcon).sha256 -ne $iconPixels.sha256) { throw 'Native launcher icon artwork differs from the current brand' }
    foreach ($entry in $zip.Entries | Where-Object { $_.FullName -match '^res/drawable[^/]*/icon\.png$' }) {
        $copy = Join-Path $inspection ($entry.FullName.Replace('/','_'))
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$copy,$true)
        $pixels = Get-PixelDigest $copy
        $expectedIcon = Join-Path $projectRoot ('static/brand/logo-'+$pixels.width+'.png')
        if ($pixels.width -ne $pixels.height -or -not (Test-Path -LiteralPath $expectedIcon) -or (Get-PixelDigest $expectedIcon).sha256 -ne $pixels.sha256) { throw ('Wrong launcher icon at '+$entry.FullName) }
    }
    $resources = Join-Path $projectRoot ('unpackage/resources/' + $cfg.appId + '/www')
    $compiledManifest = Get-Content -LiteralPath (Join-Path $resources 'manifest.json') -Raw | ConvertFrom-Json
    if ($compiledManifest.id -ne $source.appid -or -not $compiledManifest.permissions.SQLite) { throw 'Export identity or SQLite declaration mismatch' }
    $payloadPrefix = 'assets/apps/' + $cfg.appId + '/www/'
    $matched = 0
    foreach ($file in Get-ChildItem -LiteralPath $resources -File -Recurse) {
        if ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Export must not contain linked files' }
        $relative = [IO.Path]::GetRelativePath($resources,$file.FullName).Replace('\','/')
        $entry = $zip.GetEntry($payloadPrefix + $relative)
        if (-not $entry) { throw "APK missing exported resource: $relative" }
        $stream = $entry.Open(); $sha = [Security.Cryptography.SHA256]::Create()
        try { $digest = [Convert]::ToHexString($sha.ComputeHash($stream)) } finally { $stream.Dispose(); $sha.Dispose() }
        if ($digest -ne (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash) { throw "APK contains stale/changed resource: $relative" }
        $matched++
    }
    $exportFiles = @(Get-ChildItem -LiteralPath $resources -File -Recurse).Count
    if ($matched -ne $exportFiles -or $matched -lt 5) { throw 'Incomplete exported resource verification' }
    foreach ($entry in $zip.Entries | Where-Object { $_.FullName.StartsWith($payloadPrefix) -and $_.Name }) {
        $relative = $entry.FullName.Substring($payloadPrefix.Length)
        if ($relative -match '(^|/)\.\.(/|$)' -or -not (Test-Path -LiteralPath (Join-Path $resources $relative) -PathType Leaf)) { throw "Unexpected/stale APK resource: $relative" }
    }
    $report = [ordered]@{verified=$true;apk=$resolvedApk;size=(Get-Item -LiteralPath $resolvedApk).Length;sha256=(Get-FileHash -LiteralPath $resolvedApk -Algorithm SHA256).Hash;certificateSha1=$sha1;certificateSha256=$fingerprint;native=$metadata;nativeIconPixelsVerified=$true;appId=$compiledManifest.id;dcloudControlAppIdVerified=$true;appKeyVerified=$true;exportedFilesVerified=$matched;sqliteRegistrationVerified=$true;deviceAcceptance='Not performed';inspectedAt=[DateTimeOffset]::Now.ToString('o')}
    $report | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $ReportPath -Encoding utf8
    $report | ConvertTo-Json -Depth 5
} finally { $zip.Dispose() }
