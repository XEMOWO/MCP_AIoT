#requires -Version 7.0
# Read-only inspection of the reviewed official Android SDK. No Gradle invocation.
function Get-DCloudSdkInspection {
    param([string]$Root, [string]$HBuilderVersion)
    $errors = [Collections.Generic.List[string]]::new()
    $result = [ordered]@{root=$Root;expectedHBuilderVersion='5.34.2026102909';runtimeVersion=$null;readme=$null;template=$null;libraries=@();ready=$false;errors=@()}
    if (-not $Root -or -not (Test-Path -LiteralPath $Root -PathType Container)) {
        $result.errors=@('DCloud SDK root is missing; select the directory containing SDK and HBuilder-Integrate-AS')
        return [pscustomobject]$result
    }
    $result.root=[IO.Path]::GetFullPath($Root)
    foreach ($relative in @('HBuilder-HelloUniApp','HBuilder-Integrate-AS','readme','SDK','UniPlugin-Hello-AS')) {
        if (-not (Test-Path -LiteralPath (Join-Path $Root $relative) -PathType Container)) { $errors.Add("SDK directory missing: $relative") }
    }
    $required=@('readme/readme.md','SDK/readme.md','HBuilder-Integrate-AS/build.gradle','HBuilder-Integrate-AS/settings.gradle',
        'HBuilder-Integrate-AS/gradlew.bat','HBuilder-Integrate-AS/gradle/wrapper/gradle-wrapper.jar',
        'HBuilder-Integrate-AS/gradle/wrapper/gradle-wrapper.properties','HBuilder-Integrate-AS/simpleDemo/build.gradle',
        'HBuilder-Integrate-AS/simpleDemo/src/main/AndroidManifest.xml',
        'HBuilder-Integrate-AS/simpleDemo/src/main/assets/data/dcloud_control.xml',
        'HBuilder-Integrate-AS/simpleDemo/src/main/assets/data/dcloud_properties.xml',
        'HBuilder-Integrate-AS/simpleDemo/src/main/res/values/strings.xml')
    foreach ($relative in $required) {
        $file=Join-Path $Root $relative
        if (-not (Test-Path -LiteralPath $file -PathType Leaf) -or (Get-Item -LiteralPath $file).Length -eq 0) { $errors.Add("SDK file missing or empty: $relative") }
    }
    if (Test-Path -LiteralPath (Join-Path $Root 'readme/readme.md')) { $result.readme='readme/readme.md' }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    foreach ($name in @('lib.5plus.base-release.aar','uniapp-v8-release.aar','sqlite-release.aar')) {
        $file=Join-Path $Root ('SDK/libs/'+$name)
        $library=[ordered]@{name=$name;valid=$false;sha256=$null}
        try {
            $zip=[IO.Compression.ZipFile]::OpenRead($file)
            try {
                $entry=$zip.GetEntry('classes.jar')
                if (-not $entry -or $entry.Length -eq 0) { throw 'Missing classes.jar' }
                if ($name -eq 'lib.5plus.base-release.aar') {
                    $memory=[IO.MemoryStream]::new()
                    try {
                        $stream=$entry.Open()
                        try {$stream.CopyTo($memory)} finally {$stream.Dispose()}
                        $memory.Position=0
                        $classes=[IO.Compression.ZipArchive]::new($memory,[IO.Compression.ZipArchiveMode]::Read,$true)
                        try {
                            $build=$classes.GetEntry('io/dcloud/base/BuildConfig.class')
                            if (-not $build) { throw 'Missing runtime BuildConfig' }
                            $bytes=[IO.MemoryStream]::new(); $stream=$build.Open()
                            try {$stream.CopyTo($bytes);$text=[Text.Encoding]::ASCII.GetString($bytes.ToArray())} finally {$stream.Dispose();$bytes.Dispose()}
                            $result.runtimeVersion=[regex]::Match($text,'1\.9\.9\.\d+').Value
                        } finally {$classes.Dispose()}
                    } finally {$memory.Dispose()}
                }
                $library.valid=$true
                $library.sha256=(Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash
            } finally {$zip.Dispose()}
        } catch {$errors.Add("Invalid required SDK library: $name ($($_.Exception.GetType().Name))")}
        $result.libraries+=,[pscustomobject]$library
    }
    if ($HBuilderVersion -ne $result.expectedHBuilderVersion -or $result.runtimeVersion -ne '1.9.9.82692') {
        $errors.Add('SDK runtime 82692 and HBuilderX 5.34.2026102909 must match the reviewed official release')
    }
    if (@($required | Where-Object { -not (Test-Path -LiteralPath (Join-Path $Root $_)) }).Count -eq 0) {
        $top=Get-Content -LiteralPath (Join-Path $Root 'HBuilder-Integrate-AS/build.gradle') -Raw
        $module=Get-Content -LiteralPath (Join-Path $Root 'HBuilder-Integrate-AS/simpleDemo/build.gradle') -Raw
        $wrapper=Get-Content -LiteralPath (Join-Path $Root 'HBuilder-Integrate-AS/gradle/wrapper/gradle-wrapper.properties') -Raw
        $result.template=[pscustomobject]@{
            agpVersion=[regex]::Match($top,'com\.android\.tools\.build:gradle:([\d.]+)').Groups[1].Value
            gradleVersion=[regex]::Match($wrapper,'gradle-([\d.]+)-bin\.zip').Groups[1].Value
            compileSdk=[int][regex]::Match($module,'compileSdkVersion\s+(\d+)').Groups[1].Value
            buildTools=[regex]::Match($module,'buildToolsVersion\s+[''"]([\d.]+)').Groups[1].Value
            wrapperDistributionUrl=[regex]::Match($wrapper,'(?m)^distributionUrl=(.+)').Groups[1].Value.Trim()
        }
        if ($result.template.agpVersion -ne '8.7.3' -or $result.template.gradleVersion -ne '8.11.1' -or $result.template.compileSdk -ne 35 -or $result.template.buildTools -ne '35.0.0') {
            $errors.Add('Native template toolchain differs from the reviewed 5.34.82692 SDK; inspect before use')
        }
        foreach ($name in @('lib.5plus.base-release.aar','uniapp-v8-release.aar')) {
            $source=Join-Path $Root ('SDK/libs/'+$name);$copy=Join-Path $Root ('HBuilder-Integrate-AS/simpleDemo/libs/'+$name)
            if (-not (Test-Path -LiteralPath $copy) -or (Get-FileHash -LiteralPath $source).Hash -ne (Get-FileHash -LiteralPath $copy).Hash) { $errors.Add("Template runtime differs from SDK/libs: $name") }
        }
    }
    $result.errors=@($errors)
    $result.ready=$errors.Count -eq 0
    return [pscustomobject]$result
}
