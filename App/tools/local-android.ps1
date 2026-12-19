#requires -Version 7.0
param(
    [ValidateSet('Check','CheckSdk','InstallGradle','Export','ConfigureSigning','Prepare','Build')]
    [string]$Action = 'Check',
    [string]$ConfigPath,
    [ValidatePattern('^MultimodalTerminal_[0-9_-]+\.apk$')]
    [string]$OutputName = ('MultimodalTerminal_' + (Get-Date -Format 'yyyyMMdd_HHmmss_fff') + '.apk')
)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
. (Join-Path $PSScriptRoot 'dcloud-sdk.ps1')
. (Join-Path $PSScriptRoot 'local-android-credentials.ps1')
$machineRoot = Join-Path $projectRoot '.local-android'
$auditRoot = Join-Path $projectRoot 'unpackage/verification/local-android'
New-Item -ItemType Directory -Path $machineRoot,$auditRoot -Force | Out-Null
if (-not $ConfigPath) { $ConfigPath = Join-Path $machineRoot 'config.json' }
$ConfigPath = [IO.Path]::GetFullPath($ConfigPath)
if (-not $ConfigPath.StartsWith($projectRoot + [IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) {
    throw 'Machine configuration must remain inside the current project'
}
if (-not (Test-Path -LiteralPath $ConfigPath)) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'local-android.config.example.json') -Destination $ConfigPath
}
$cfg = Get-Content -LiteralPath $ConfigPath -Raw | ConvertFrom-Json
function Resolve-TaskPath([string]$Path) {
    if (-not $Path) { return $null }
    if ([IO.Path]::IsPathRooted($Path)) { return [IO.Path]::GetFullPath($Path) }
    return [IO.Path]::GetFullPath((Join-Path $projectRoot $Path))
}
foreach ($name in @('hbuilderRoot','javaHome','androidSdk','gradleHome','dcloudSdkRoot','nativeProject','keystore','baselineApk')) {
    $cfg.$name = Resolve-TaskPath $cfg.$name
}
function Assert-WorkspacePath([string]$Path) {
    $resolved = [IO.Path]::GetFullPath($Path)
    if (-not $resolved.StartsWith($projectRoot + [IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) {
        throw "Generated native files must remain inside the current project: $resolved"
    }
    $cursor = $resolved
    while ($cursor -and $cursor -ne $projectRoot) {
        if ((Test-Path -LiteralPath $cursor) -and ((Get-Item -LiteralPath $cursor).Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw "Generated path must not traverse a link: $cursor" }
        $cursor = Split-Path $cursor -Parent
    }
}
Assert-WorkspacePath $cfg.nativeProject
if (-not $cfg.nativeProject.StartsWith((Join-Path $machineRoot 'native') + [IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) {
    throw 'The generated native wrapper must be inside .local-android/native'
}
$sourceManifest = Get-Content -LiteralPath (Join-Path $projectRoot 'manifest.json') -Raw | ConvertFrom-Json
if ($sourceManifest.appid -ne '__UNI__5B52575' -or $cfg.appId -ne $sourceManifest.appid -or $cfg.applicationId -ne 'com.xiaoan.desktop') {
    throw 'AppID/package identity changed; refusing to build'
}
if ($cfg.hbuilderVersion -ne '5.34.2026102909' -or $cfg.gradleVersion -ne '8.11.1' -or $cfg.agpVersion -ne '8.7.3' -or $cfg.compileSdk -ne 35 -or $cfg.buildTools -ne '35.0.0') {
    throw 'This build setup is pinned to the reviewed HBuilderX 5.34 toolchain'
}
if ($cfg.certificateSha256 -ne '712d439dd57286a0f5f62fdbf5130057c2d27be780753bc6a920c9424c5db14b') {
    throw 'Original signing fingerprint changed; do not substitute a different certificate'
}
$cfg | Add-Member versionName ([string]$sourceManifest.versionName) -Force
$cfg | Add-Member versionCode ([int]$sourceManifest.versionCode) -Force
$originalSha1 = '0ded28f0ca962dae8cd5b4b0b995b3f24b92129e'
$appKeyConfig = Join-Path $machineRoot 'appkey.clixml'
$script:appKeyBinding = $null
$java = Join-Path $cfg.javaHome 'bin/java.exe'
$keytool = Join-Path $cfg.javaHome 'bin/keytool.exe'
$gradle = Join-Path $cfg.gradleHome 'bin/gradle.bat'
$resources = Join-Path $projectRoot ('unpackage/resources/' + $cfg.appId + '/www')
$savedEnvironment = @{}
foreach ($name in @('JAVA_HOME','ANDROID_HOME','ANDROID_SDK_ROOT','GRADLE_USER_HOME','TERMINAL_ANDROID_STORE_PASSWORD','TERMINAL_ANDROID_KEY_PASSWORD','TERMINAL_ANDROID_APPKEY','TERMINAL_ANDROID_CONFIG')) {
    $savedEnvironment[$name] = [Environment]::GetEnvironmentVariable($name,'Process')
}
$env:JAVA_HOME = $cfg.javaHome
$env:ANDROID_HOME = $cfg.androidSdk
$env:ANDROID_SDK_ROOT = $cfg.androidSdk
$env:GRADLE_USER_HOME = Join-Path $machineRoot 'gradle-home'

function Get-SignatureCheck {
    $check = [ordered]@{ keystoreExists=(Test-Path -LiteralPath $cfg.keystore); credentialsProvided=$false; privateKeyEntry=$false; privateKeyVerified=$false; matchesBaseline=$false }
    if (-not $cfg.keyAlias -or -not $env:TERMINAL_ANDROID_STORE_PASSWORD -or -not $env:TERMINAL_ANDROID_KEY_PASSWORD) { return $check }
    $check.credentialsProvided = $true
    if (-not $check.keystoreExists -or -not (Test-Path -LiteralPath $keytool)) { return $check }
    try {
        $proof = Get-AndroidPrivateKeyProof $java $cfg.keystore (Join-Path $PSScriptRoot 'signing/VerifySigningKey.java')
        $entry = @($proof.entries | Where-Object alias -CEQ $cfg.keyAlias)
        if ($entry.Count -ne 1) { throw 'Original alias was not found' }
        $check.privateKeyEntry = $entry[0].privateKeyEntry
        $check.privateKeyVerified = $entry[0].privateKeyVerified
        $check.certificateSha1 = $entry[0].sha1
        $check.certificateSha256 = $entry[0].sha256
        $check.storeType = $proof.storeType
        $check.matchesBaseline = $entry[0].sha256 -eq $cfg.certificateSha256 -and $entry[0].sha1 -eq $originalSha1
    } catch { $check.error='Unable to verify the original private key; no replacement key will be created' }
    return $check
}

function Configure-Signing {
    Write-Host '本地构建凭据配置：仅保存 Windows DPAPI 加密文件，不构建 APK。' -ForegroundColor Cyan
    Write-Host '请核对 DCloud 开发者中心 AppKey 对应的以下登记信息：'
    Write-Host ('AppID: '+$cfg.appId+'; Android 包名: '+$cfg.applicationId)
    Write-Host 'SHA1: 0D:ED:28:F0:CA:96:2D:AE:8C:D5:B4:B0:B9:95:B3:F2:4B:92:12:9E'
    $confirmed = Read-Host '后台三项完全一致输入 YES；不一致或不确定请直接回车停止'
    if ($confirmed -cne 'YES') { throw 'Developer center identity has not been confirmed; configuration stopped' }
    $storePassword=$null; $keyPassword=$null; $appKey=$null
    try {
        $storePassword = Read-Host '原证书库密码（隐藏输入）' -AsSecureString
        $keyPassword = Read-Host '原私钥密码（相同直接回车）' -AsSecureString
        if ($keyPassword.Length -eq 0) { $keyPassword.Dispose(); $keyPassword = $storePassword.Copy() }
        $appKey = Read-Host '粘贴已获取的 Android 离线 AppKey（隐藏输入）' -AsSecureString
        if ($storePassword.Length -eq 0 -or $appKey.Length -eq 0) { throw 'Original password and official offline AppKey are required' }
        $env:TERMINAL_ANDROID_STORE_PASSWORD=[Net.NetworkCredential]::new('', $storePassword).Password
        $env:TERMINAL_ANDROID_KEY_PASSWORD=[Net.NetworkCredential]::new('', $keyPassword).Password
        $env:TERMINAL_ANDROID_APPKEY=[Net.NetworkCredential]::new('', $appKey).Password
        if ($env:TERMINAL_ANDROID_APPKEY -match '\s' -or $env:TERMINAL_ANDROID_APPKEY.Contains('替换')) { throw 'AppKey contains whitespace or a placeholder; nothing saved' }
        $originalHash=(Get-FileHash -LiteralPath $cfg.keystore -Algorithm SHA256).Hash
        $proof=Get-AndroidPrivateKeyProof $java $cfg.keystore (Join-Path $PSScriptRoot 'signing/VerifySigningKey.java')
        $entries=@($proof.entries | Where-Object { $_.sha256 -eq $cfg.certificateSha256 -and $_.sha1 -eq $originalSha1 -and $_.privateKeyVerified })
        if ($entries.Count -ne 1 -or (Get-FileHash -LiteralPath $cfg.keystore -Algorithm SHA256).Hash -ne $originalHash) { throw 'Original signing identity/private key mismatch; nothing saved' }
        if ($cfg.keyAlias -and $cfg.keyAlias -cne $entries[0].alias) { throw 'Configured alias differs from verified original key; nothing saved' }
        $cfg.keyAlias=$entries[0].alias
        [pscustomobject]@{storePassword=$storePassword;keyPassword=$keyPassword} | Export-Clixml -LiteralPath (Join-Path $machineRoot 'signing.clixml')
        [pscustomobject]@{appKey=$appKey;appId=$cfg.appId;applicationId=$cfg.applicationId;certificateSha1=$entries[0].sha1;developerCenterConfirmed=$true;confirmationSource='user-reviewed-developer-center';confirmedAt=[DateTimeOffset]::Now.ToString('o')} | Export-Clixml -LiteralPath $appKeyConfig
        $cfg | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $ConfigPath -Encoding utf8
        Write-Host '配置成功：原私钥已再次验证，AppKey 与密码已分别用 Windows DPAPI 加密保存。' -ForegroundColor Green
        Write-Host '请回到 Codex 回复“已完成配置”。无需发送 AppKey 或密码。'
    } finally {
        foreach ($secret in @($storePassword,$keyPassword,$appKey)) { if ($secret) { $secret.Dispose() } }
    }
}

function Load-Signing {
    $file = Join-Path $machineRoot 'signing.clixml'
    try {
        if (Test-Path -LiteralPath $file) {
          $saved = Import-Clixml -LiteralPath $file
          foreach ($item in @(@('TERMINAL_ANDROID_STORE_PASSWORD','storePassword'),@('TERMINAL_ANDROID_KEY_PASSWORD','keyPassword'))) {
            if (-not [Environment]::GetEnvironmentVariable($item[0],'Process')) {
                if ($saved.($item[1]) -isnot [Security.SecureString]) { throw 'Invalid credential format' }
                $plain = [Net.NetworkCredential]::new('', $saved.($item[1])).Password
                [Environment]::SetEnvironmentVariable($item[0],$plain,'Process')
            }
          }
        }
        if (Test-Path -LiteralPath $appKeyConfig) {
            $script:appKeyBinding=Import-Clixml -LiteralPath $appKeyConfig
            if ($script:appKeyBinding.appKey -isnot [Security.SecureString]) { throw 'Invalid AppKey credential format' }
            $env:TERMINAL_ANDROID_APPKEY=[Net.NetworkCredential]::new('', $script:appKeyBinding.appKey).Password
        }
    } catch { throw 'Unable to decrypt local signing settings. Run ConfigureSigning under the current Windows account.' }
}

function Get-Audit {
    $blockers = [Collections.Generic.List[string]]::new()
    $hxVersionFile = Join-Path $cfg.hbuilderRoot 'plugins/about/package.json'
    $hxVersion = if (Test-Path -LiteralPath $hxVersionFile) { (Get-Content -LiteralPath $hxVersionFile -Raw | ConvertFrom-Json).version } else { $null }
    if ($hxVersion -ne $cfg.hbuilderVersion) { $blockers.Add('HBuilderX exact version does not match 5.34.2026102909') }
    $jdkVersion = if (Test-Path -LiteralPath $java) { (& $java -version 2>&1 | Out-String).Trim() } else { '' }
    if ($jdkVersion -notmatch 'version "17\.') { $blockers.Add('Selected JDK 17 is missing') }
    foreach ($component in @(('platforms/android-'+$cfg.compileSdk+'/android.jar'),('build-tools/'+$cfg.buildTools+'/aapt2.exe'),('build-tools/'+$cfg.buildTools+'/lib/apksigner.jar'),'platform-tools/adb.exe')) {
        if (-not (Test-Path -LiteralPath (Join-Path $cfg.androidSdk $component))) { $blockers.Add('Android SDK missing: '+$component) }
    }
    $gradleVersion = if (Test-Path -LiteralPath $gradle) { (& $gradle --version --no-daemon 2>&1 | Out-String) } else { '' }
    if ($gradleVersion -notmatch ('Gradle '+[regex]::Escape($cfg.gradleVersion)+'\b')) { $blockers.Add('Configured Gradle '+$cfg.gradleVersion+' is unavailable') }
    $sdkInspection = Get-DCloudSdkInspection -Root $cfg.dcloudSdkRoot -HBuilderVersion $hxVersion
    $sdkChecked = $sdkInspection.ready
    if (-not $sdkChecked) { $blockers.Add('Matching official DCloud Android offline SDK (5.34) has not been configured') }
    $signing = Get-SignatureCheck
    if (-not $signing.privateKeyEntry -or -not $signing.privateKeyVerified -or -not $signing.matchesBaseline) { $blockers.Add('Original signing private key/password/alias have not passed fingerprint verification') }
    $baselineValid = $false
    $apksigner = Join-Path $cfg.androidSdk ('build-tools/'+$cfg.buildTools+'/lib/apksigner.jar')
    if ((Test-Path -LiteralPath $cfg.baselineApk) -and (Test-Path -LiteralPath $java) -and (Test-Path -LiteralPath $apksigner)) {
        $baselineResult = (& $java -jar $apksigner verify --print-certs $cfg.baselineApk 2>&1 | Out-String)
        $baselineExit = $LASTEXITCODE
        $baselineSha = [regex]::Match($baselineResult,'certificate SHA-256 digest:\s*([a-fA-F0-9]+)').Groups[1].Value.ToLowerInvariant()
        $baselineValid = $baselineExit -eq 0 -and $baselineSha -eq $cfg.certificateSha256
    }
    if (-not $baselineValid) { $blockers.Add('Original APK baseline signature could not be verified') }
    if (-not $env:TERMINAL_ANDROID_APPKEY) { $blockers.Add('Offline DCloud AppKey (bound to existing AppID/package/certificate) is missing') }
    $bindingMatches=Test-AndroidAppKeyBinding $script:appKeyBinding $cfg.appId $cfg.applicationId $originalSha1
    if (-not $bindingMatches) { $blockers.Add('AppKey registered AppID/package/SHA1 has not been confirmed or differs from the original identity') }
    $result = [ordered]@{
        auditedAt=[DateTimeOffset]::Now.ToString('o'); project=$projectRoot; hbuilderVersion=$hxVersion; selectedJdk=$jdkVersion; javaHome=$cfg.javaHome
        androidSdk=$cfg.androidSdk; compileSdk=$cfg.compileSdk; buildTools=$cfg.buildTools
        gradleHome=$cfg.gradleHome; gradleVersion=$cfg.gradleVersion; agpVersion=$cfg.agpVersion
        dcloudSdkConfigured=$sdkChecked; resourcesExist=(Test-Path -LiteralPath (Join-Path $resources 'app-service.js'))
        appId=$cfg.appId; applicationId=$cfg.applicationId; applicationName=$sourceManifest.name
        versionName=$cfg.versionName; versionCode=$cfg.versionCode; signing=$signing; baselineApkVerified=$baselineValid
        offlineAppKeyProvided=([bool]$env:TERMINAL_ANDROID_APPKEY); appKeyIdentityConfirmed=$bindingMatches;appKeyBindingSource='local user confirmation of developer center; not a remote API verification'; ready=($blockers.Count -eq 0); blockers=@($blockers)
    }
    $result | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $auditRoot 'environment.json') -Encoding utf8
    return $result
}

function Export-AppResources {
    $started = Get-Date
    $cli = Join-Path $cfg.hbuilderRoot 'cli.exe'
    & $cli open | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Unable to open HBuilderX for the official App resource export' }
    $output = (& $cli publish app-android --type appResource --project $projectRoot 2>&1 | ForEach-Object { Protect-AndroidBuildOutput "$_" })
    $cliExit = $LASTEXITCODE
    $output | Tee-Object -FilePath (Join-Path $auditRoot 'resource-export.log') | Write-Host
    if ($cliExit -ne 0) { throw "HBuilderX App resource export failed: $cliExit" }
    $file = Join-Path $resources 'manifest.json'
    if (-not (Test-Path -LiteralPath $file) -or (Get-Item -LiteralPath $file).LastWriteTime -lt $started.AddSeconds(-2)) {
        throw 'No fresh App resources were exported; CLI exit code alone is not sufficient'
    }
    $m = Get-Content -LiteralPath $file -Raw | ConvertFrom-Json
    if ($m.id -ne $cfg.appId -or $m.plus.'uni-app'.compilerVersion -ne '5.34' -or -not $m.permissions.SQLite) {
        throw 'Exported resources have the wrong identity/compiler or are missing SQLite'
    }
    foreach ($required in @('app-service.js','app-config-service.js','app.css','uni-app-view.umd.js')) {
        $item = Get-Item -LiteralPath (Join-Path $resources $required) -ErrorAction Stop
        if ($item.Length -eq 0) { throw "Exported App resource is empty: $required" }
    }
    if ((Get-Item -LiteralPath (Join-Path $resources 'app-service.js')).LastWriteTime -lt $started.AddSeconds(-2)) { throw 'App service bundle is stale; export was not completed' }
}

function Install-Gradle {
    $downloadDir = Join-Path $machineRoot 'downloads'
    New-Item -ItemType Directory -Path $downloadDir -Force | Out-Null
    $distribution = 'gradle-'+$cfg.gradleVersion+'-bin.zip'
    $zip = Join-Path $downloadDir $distribution
    $url = 'https://downloads.gradle.org/distributions/'+$distribution
    $checksum = & curl.exe --ssl-revoke-best-effort --fail --location --connect-timeout 20 --max-time 60 --silent --show-error ($url+'.sha256')
    if ($LASTEXITCODE -ne 0) { throw 'Unable to retrieve official Gradle checksum' }
    $expected = ($checksum | Out-String).Trim().ToLowerInvariant()
    if ($expected -notmatch '^[a-f0-9]{64}$') { throw 'Invalid official Gradle checksum response' }
    if (-not (Test-Path -LiteralPath $zip) -or (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expected) {
        & curl.exe --ssl-revoke-best-effort --fail --location --connect-timeout 20 --max-time 300 --silent --show-error --output $zip $url
        if ($LASTEXITCODE -ne 0) { throw 'Official Gradle distribution download failed; no unverified mirror is used' }
    }
    if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expected) { throw 'Gradle SHA256 does not match the official value' }
    $toolchain = Join-Path $machineRoot 'toolchain'
    if (Test-Path -LiteralPath (Join-Path $toolchain ('gradle-'+$cfg.gradleVersion))) { throw 'Gradle directory already exists; inspect it before replacing' }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::ExtractToDirectory($zip,$toolchain)
    & (Join-Path $toolchain ('gradle-'+$cfg.gradleVersion+'/bin/gradle.bat')) --version --no-daemon
    if ($LASTEXITCODE -ne 0) { throw 'Downloaded Gradle failed its version check' }
}

function Set-AndroidAttribute($Element,[string]$Name,[string]$Value) {
    $Element.SetAttribute($Name,'http://schemas.android.com/apk/res/android',$Value) | Out-Null
}
function Merge-NativePermissions([xml]$NativeXml,[string[]]$Permissions) {
    $ns=[Xml.XmlNamespaceManager]::new($NativeXml.NameTable)
    $android='http://schemas.android.com/apk/res/android'
    $ns.AddNamespace('android',$android)
    $application=$NativeXml.SelectSingleNode('/manifest/application')
    foreach ($text in $Permissions) {
        [xml]$fragment='<root xmlns:android="'+$android+'">'+$text+'</root>'
        $permission=$fragment.DocumentElement.FirstChild
        $name=$permission.GetAttribute('name',$android)
        # XmlNode.Name is shadowed by android:name in PowerShell's XML adapter.
        $kind=$permission.get_LocalName()
        $existing=@($NativeXml.SelectNodes('/manifest/'+$kind+'[@android:name="'+$name+'"]',$ns))
        if ($existing.Count -eq 0) { [void]$NativeXml.DocumentElement.InsertBefore($NativeXml.ImportNode($permission,$true),$application) }
        elseif ($existing.Count -gt 1) {
            $attributes={param($node) (@($node.Attributes | Where-Object Prefix -NE 'xmlns' | ForEach-Object { $_.NamespaceURI+':'+$_.LocalName+'='+$_.Value } | Sort-Object) -join ';')}
            $first=& $attributes $existing[0]
            foreach ($duplicate in $existing | Select-Object -Skip 1) {
                if ((& $attributes $duplicate) -cne $first) { throw 'Conflicting native permission duplicates require review' }
                [void]$NativeXml.DocumentElement.RemoveChild($duplicate)
            }
        }
    }
}
function Copy-NativeSplash([string]$Drawable,[string]$Source) {
    Assert-WorkspacePath $Drawable
    # A PNG and a .9.png with the same resource name cannot coexist in Android.
    foreach ($name in @('splash.png','splash.9.png')) {
        $candidate = Join-Path $Drawable $name
        if (Test-Path -LiteralPath $candidate) { Remove-Item -LiteralPath $candidate -Force }
    }
    $name = if ($Source.EndsWith('.9.png')) { 'splash.9.png' } else { 'splash.png' }
    Copy-Item -LiteralPath $Source -Destination (Join-Path $Drawable $name) -Force
}
function Sync-AppResources([string]$Source,[string]$Destination) {
    Assert-WorkspacePath $Destination
    $sourceFiles = @(Get-ChildItem -LiteralPath $Source -File -Recurse)
    $targetItems = @(Get-ChildItem -LiteralPath $Destination -Force -Recurse)
    foreach ($item in @($sourceFiles) + $targetItems) {
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Resource synchronization refuses linked files or directories' }
    }
    $expected = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    foreach ($file in $sourceFiles) {
        $relative = [IO.Path]::GetRelativePath($Source,$file.FullName)
        $target = Join-Path $Destination $relative
        Assert-WorkspacePath $target
        $expected.Add($target) | Out-Null
        New-Item -ItemType Directory -Path (Split-Path $target -Parent) -Force | Out-Null
        if (-not (Test-Path -LiteralPath $target) -or (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash) {
            Copy-Item -LiteralPath $file.FullName -Destination $target -Force
        }
    }
    foreach ($file in $targetItems | Where-Object { -not $_.PSIsContainer }) {
        if (-not $expected.Contains($file.FullName)) { Assert-WorkspacePath $file.FullName; Remove-Item -LiteralPath $file.FullName -Force }
    }
}
function Prepare-NativeProject {
    $template = Join-Path $cfg.dcloudSdkRoot 'HBuilder-Integrate-AS'
    if (-not (Test-Path -LiteralPath $cfg.nativeProject)) {
        New-Item -ItemType Directory -Path (Split-Path $cfg.nativeProject -Parent) -Force | Out-Null
        Copy-Item -LiteralPath $template -Destination $cfg.nativeProject -Recurse
        'Generated from the official SDK by tools/local-android.ps1' | Set-Content -LiteralPath (Join-Path $cfg.nativeProject '.terminal-generated')
    }
    if (-not (Test-Path -LiteralPath (Join-Path $cfg.nativeProject '.terminal-generated'))) { throw 'Refusing to overwrite an existing native project not generated by this tool' }
    $module = Join-Path $cfg.nativeProject $cfg.appModule
    $main = Join-Path $module 'src/main'
    $nativeManifest = Join-Path $main 'AndroidManifest.xml'
    $gradleSources = @(Get-ChildItem -LiteralPath $cfg.nativeProject -Filter '*.gradle' -File) + @(Get-Item -LiteralPath (Join-Path $module 'build.gradle'))
    if (($gradleSources | Get-Content -Raw | Out-String) -notmatch ('com\.android\.tools\.build:gradle:'+ [regex]::Escape($cfg.agpVersion))) { throw 'Official native template AGP differs from the reviewed SDK configuration' }
    $moduleGradle=Join-Path $module 'build.gradle'
    $moduleText=Get-Content -LiteralPath $moduleGradle -Raw
    # Remove the SDK example signing block only in our generated copy. The init
    # script installs the verified original signing config before DSL finalization.
    $moduleText=[regex]::Replace($moduleText,'(?s)\s*signingConfigs\s*\{\s*config\s*\{.*?\}\s*\}','')
    $moduleText=[regex]::Replace($moduleText,'(?m)^\s*signingConfig signingConfigs\.config\s*$','')
    $moduleText=[regex]::Replace($moduleText,'(?m)^(\s*)applicationId\s+["''][^"'']+["'']','$1applicationId "'+$cfg.applicationId+'"')
    $moduleText=[regex]::Replace($moduleText,'(?m)^(\s*)versionCode\s+\d+','$1versionCode '+$cfg.versionCode)
    $moduleText=[regex]::Replace($moduleText,'(?m)^(\s*)versionName\s+["''][^"'']+["'']','$1versionName "'+$cfg.versionName+'"')
    if (-not $moduleText.Contains('TERMINAL_ANDROID_CONFIG')) {
        $moduleText="if (!System.getenv('TERMINAL_ANDROID_CONFIG')) throw new GradleException('Use scripts/build-android-local.ps1 for verified Release signing')`n"+$moduleText
    }
    $moduleText | Set-Content -LiteralPath $moduleGradle -Encoding utf8
    $appAssets = Join-Path $main ('assets/apps/'+$cfg.appId+'/www')
    New-Item -ItemType Directory -Path $appAssets,(Join-Path $module 'libs') -Force | Out-Null
    # Synchronize only this generated app resource directory; removed source assets must not remain in an APK.
    Assert-WorkspacePath $appAssets
    if (Get-Item -LiteralPath $appAssets | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint }) { throw 'Generated assets directory must not be a link' }
    Sync-AppResources $resources $appAssets
    Copy-Item -LiteralPath (Join-Path $cfg.dcloudSdkRoot 'SDK/libs/sqlite-release.aar') -Destination (Join-Path $module 'libs/sqlite-release.aar') -Force
    $featuresFile = Join-Path $main 'assets/data/dcloud_properties.xml'
    [xml]$features = Get-Content -LiteralPath $featuresFile -Raw
    $featuresNode = $features.SelectSingleNode('//features')
    if (-not $featuresNode) { throw 'Official SDK feature registration could not be located' }
    $sqlite = $features.SelectSingleNode('//features/feature[@name="Sqlite"]')
    if (-not $sqlite) { $sqlite=$features.CreateElement('feature'); $featuresNode.AppendChild($sqlite) | Out-Null }
    $sqlite.SetAttribute('name','Sqlite'); $sqlite.SetAttribute('value','io.dcloud.feature.sqlite.DataBaseFeature'); $features.Save($featuresFile)
    $controlFile = Join-Path $main 'assets/data/dcloud_control.xml'
    [xml]$control = Get-Content -LiteralPath $controlFile -Raw
    $apps = @($control.SelectNodes('//app[@appid]'))
    if ($apps.Count -ne 1) { throw 'SDK control file does not have one identifiable default AppID; manual review required' }
    $apps[0].SetAttribute('appid',$cfg.appId)
    if ($apps[0].HasAttribute('appver')) { $apps[0].SetAttribute('appver',$cfg.versionName) }
    $control.DocumentElement.RemoveAttribute('debug'); $control.DocumentElement.RemoveAttribute('syncDebug'); $control.Save($controlFile)
    [xml]$xml = Get-Content -LiteralPath $nativeManifest -Raw
    $ns = [Xml.XmlNamespaceManager]::new($xml.NameTable); $ns.AddNamespace('android','http://schemas.android.com/apk/res/android')
    $application = $xml.manifest.application
    Set-AndroidAttribute $application 'label' '@string/app_name'
    Set-AndroidAttribute $application 'icon' '@drawable/icon'
    if ($application.HasAttribute('roundIcon','http://schemas.android.com/apk/res/android')) { Set-AndroidAttribute $application 'roundIcon' '@drawable/icon' }
    $appkey = $application.SelectSingleNode('meta-data[@android:name="dcloud_appkey"]',$ns)
    if (-not $appkey) { $appkey=$xml.CreateElement('meta-data'); $application.AppendChild($appkey) | Out-Null }
    Set-AndroidAttribute $appkey 'name' 'dcloud_appkey'; Set-AndroidAttribute $appkey 'value' '${terminalDcloudAppKey}'
    $nativeAppId = $application.SelectSingleNode('meta-data[@android:name="DCLOUD_UNI_APPID"]',$ns)
    if ($nativeAppId) { Set-AndroidAttribute $nativeAppId 'value' $cfg.appId }
    Merge-NativePermissions $xml $sourceManifest.'app-plus'.distribute.android.permissions
    $xml.Save($nativeManifest)
    . (Join-Path $PSScriptRoot 'sync-android-collector.ps1')
    Sync-AndroidCollector -ProjectRoot $projectRoot -Module $module
    $stringsFile = Join-Path $main 'res/values/strings.xml'
    [xml]$strings = Get-Content -LiteralPath $stringsFile -Raw
    $appName = $strings.SelectSingleNode('//string[@name="app_name"]')
    if (-not $appName) { throw 'Native template app_name resource not found' }
    $appName.InnerText = $sourceManifest.name; $strings.Save($stringsFile)
    foreach ($density in @('mdpi','hdpi','xhdpi','xxhdpi','xxxhdpi')) {
        $drawable = Join-Path $main ('res/drawable-'+$density)
        New-Item -ItemType Directory -Path $drawable -Force | Out-Null
        Copy-Item -LiteralPath (Join-Path $projectRoot $sourceManifest.'app-plus'.distribute.icons.android.$density) -Destination (Join-Path $drawable 'icon.png') -Force
        if ($sourceManifest.'app-plus'.distribute.splashscreen.android.$density) { Copy-NativeSplash $drawable (Join-Path $projectRoot $sourceManifest.'app-plus'.distribute.splashscreen.android.$density) }
    }
    # Replace remaining default/ldpi example icons too, rather than leaving a density-specific old logo.
    $defaultDrawable = Join-Path $main 'res/drawable'
    New-Item -ItemType Directory -Path $defaultDrawable -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $projectRoot 'static/brand/logo-1024.png') -Destination (Join-Path $defaultDrawable 'icon.png') -Force
    Copy-NativeSplash $defaultDrawable (Join-Path $projectRoot $sourceManifest.'app-plus'.distribute.splashscreen.android.xxhdpi)
    Get-ChildItem -LiteralPath (Join-Path $main 'res') -Directory | Where-Object {$_.Name -like 'drawable*'} | ForEach-Object {
        if ($_.Name -eq 'drawable-ldpi') {
            Copy-Item -LiteralPath (Join-Path $projectRoot 'static/brand/logo-48.png') -Destination (Join-Path $_.FullName 'icon.png') -Force
            Copy-NativeSplash $_.FullName (Join-Path $projectRoot $sourceManifest.'app-plus'.distribute.splashscreen.android.hdpi)
        }
    }
    $sdkProperty = $cfg.androidSdk.Replace('\','/')
    $sdkProperty = [regex]::Replace($sdkProperty,'[^\x00-\x7F]',{param($m) '\u'+([int][char]$m.Value).ToString('x4')})
    ('sdk.dir='+$sdkProperty) | Set-Content -LiteralPath (Join-Path $cfg.nativeProject 'local.properties') -Encoding ascii
    $properties = Join-Path $cfg.nativeProject 'gradle.properties'
    $propertyContent = if (Test-Path -LiteralPath $properties) { Get-Content -LiteralPath $properties -Raw } else { '' }
    foreach ($key in @('android.useAndroidX','android.enableJetifier','android.overridePathCheck')) {
        $pattern = '(?m)^'+[regex]::Escape($key)+'=.*$'
        if ($propertyContent -match $pattern) { $propertyContent=[regex]::Replace($propertyContent,$pattern,$key+'=true') }
        else { $propertyContent+="`n"+$key+'=true' }
    }
    $propertyContent | Set-Content -LiteralPath $properties -Encoding utf8
    $cfg | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $machineRoot 'build-config.json') -Encoding utf8
    # Verify the generated identities without printing or expanding the AppKey.
    [xml]$controlCheck=Get-Content -LiteralPath $controlFile -Raw
    if (@($controlCheck.SelectNodes('//app[@appid]')).Count -ne 1 -or $controlCheck.SelectSingleNode('//app[@appid]').GetAttribute('appid') -cne $cfg.appId) { throw 'Generated dcloud_control.xml AppID mismatch' }
    [xml]$manifestCheck=Get-Content -LiteralPath $nativeManifest -Raw
    $appKeys=@($manifestCheck.SelectNodes('/manifest/application/meta-data[@android:name="dcloud_appkey"]',$ns))
    if ($appKeys.Count -ne 1 -or $appKeys[0].GetAttribute('value','http://schemas.android.com/apk/res/android') -cne '${terminalDcloudAppKey}') { throw 'Generated main manifest AppKey placeholder is missing or duplicated' }
}

try {
    if ($Action -eq 'CheckSdk') {
        $hxVersion = (Get-Content -LiteralPath (Join-Path $cfg.hbuilderRoot 'plugins/about/package.json') -Raw | ConvertFrom-Json).version
        $sdkInspection = Get-DCloudSdkInspection -Root $cfg.dcloudSdkRoot -HBuilderVersion $hxVersion
        $sdkInspection | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $auditRoot 'sdk.json') -Encoding utf8
        $sdkInspection | ConvertTo-Json -Depth 6
        if (-not $sdkInspection.ready) { exit 2 }; exit 0
    }
    if ($Action -eq 'InstallGradle') { Install-Gradle; exit 0 }
    if ($Action -eq 'Export') { Export-AppResources; exit 0 }
    if ($Action -eq 'ConfigureSigning') { Configure-Signing; exit 0 }
    Load-Signing
    $audit = Get-Audit
    if ($Action -eq 'Check') { $audit | ConvertTo-Json -Depth 5; if (-not $audit.ready) { exit 2 }; exit 0 }
    if (-not $audit.ready) { throw ('Release preparation stopped: '+($audit.blockers -join '; ')) }
    Export-AppResources
    Prepare-NativeProject
    if ($Action -eq 'Prepare') { Write-Output $cfg.nativeProject; exit 0 }
    $env:TERMINAL_ANDROID_CONFIG = Join-Path $machineRoot 'build-config.json'
    & $gradle -p $cfg.nativeProject --init-script (Join-Path $PSScriptRoot 'local-android.init.gradle') (':'+$cfg.appModule+':assembleRelease') --no-daemon --console plain --stacktrace 2>&1 | ForEach-Object { Protect-AndroidBuildOutput "$_" } | Tee-Object -FilePath (Join-Path $auditRoot 'gradle-release.log')
    $gradleExit=$LASTEXITCODE
    $redactedReports=Protect-AndroidGeneratedReports (Join-Path $cfg.nativeProject ($cfg.appModule+'/build'))
    Write-Output ('Generated diagnostic reports redacted: '+$redactedReports)
    if ($gradleExit -ne 0) { throw 'Gradle Release failed; no APK is delivered' }
    # UP-TO-DATE is valid. Verify every exported byte instead of requiring a new mtime.
    $apks = @(Get-ChildItem -LiteralPath (Join-Path $cfg.nativeProject ($cfg.appModule+'/build/outputs/apk/release')) -Filter '*.apk' -File)
    if ($apks.Count -ne 1) { throw 'Expected one Release APK; inspect ABI outputs before delivery' }
    $verifiedPath = Join-Path $auditRoot 'verified-apk.json'
    & (Join-Path $PSScriptRoot 'verify-local-apk.ps1') -ApkPath $apks[0].FullName -BuildConfig $env:TERMINAL_ANDROID_CONFIG -ReportPath $verifiedPath
    if (-not $?) { throw 'APK verification failed; nothing delivered' }
    $apkInspection = Get-Content -LiteralPath $verifiedPath -Raw | ConvertFrom-Json
    if (-not $apkInspection.verified) { throw 'Missing positive APK verification result' }
    $apkOutput = Join-Path $projectRoot ('dist/android/' + $OutputName)
    New-Item -ItemType Directory -Path (Split-Path $apkOutput -Parent) -Force | Out-Null
    if (Test-Path -LiteralPath $apkOutput) { throw 'Timestamped APK already exists; refusing to overwrite any formal APK' }
    $temporaryOutput = $apkOutput + '.partial'
    Copy-Item -LiteralPath $apks[0].FullName -Destination $temporaryOutput -Force
    if ((Get-FileHash -LiteralPath $temporaryOutput -Algorithm SHA256).Hash -ne $apkInspection.sha256) { throw 'Delivery copy checksum mismatch' }
    Move-Item -LiteralPath $temporaryOutput -Destination $apkOutput
    [ordered]@{apk=$apkOutput;size=(Get-Item -LiteralPath $apkOutput).Length;sha256=(Get-FileHash -LiteralPath $apkOutput -Algorithm SHA256).Hash;certificateSha256=$apkInspection.certificateSha256;deviceAcceptance='Not performed'} | ConvertTo-Json | Tee-Object -FilePath (Join-Path $auditRoot 'apk.json')
} catch {
    Write-Error (Protect-AndroidBuildOutput $_.Exception.Message) -ErrorAction Continue
    exit 1
} finally {
    foreach ($name in $savedEnvironment.Keys) { [Environment]::SetEnvironmentVariable($name,$savedEnvironment[$name],'Process') }
}
