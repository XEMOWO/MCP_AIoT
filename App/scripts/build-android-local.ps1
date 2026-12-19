#requires -Version 7.0
[CmdletBinding()]
param(
    [ValidateSet('Build','Check','CheckSdk','Resources','Prepare','InstallGradle','ConfigureSigning')]
    [string]$Action = 'Build',
    [string]$ConfigPath,
    [ValidatePattern('^MultimodalTerminal_[0-9_-]+\.apk$')]
    [string]$OutputName = ('MultimodalTerminal_' + (Get-Date -Format 'yyyyMMdd_HHmmss_fff') + '.apk'),
    [switch]$SkipTests
)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
$auditRoot = Join-Path $projectRoot 'unpackage/verification/local-android'
New-Item -ItemType Directory -Path $auditRoot -Force | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
$logPath = Join-Path $auditRoot ('build-' + $stamp + '.log')
$resultPath = Join-Path $auditRoot 'latest-build.json'
$result = [ordered]@{action=$Action;startedAt=[DateTimeOffset]::Now.ToString('o');status='running';phase='preflight';apk=$null;log=$logPath;deviceAcceptance='Not performed'}
$pwshPath = (Get-Process -Id $PID).Path
$backend = Join-Path $projectRoot 'tools/local-android.ps1'
. (Join-Path $projectRoot 'tools/local-android-credentials.ps1')
function Protect-Output([string]$Line) {
    # Backend redacts before logging; the entry point also protects its own output.
    return (Protect-AndroidBuildOutput $Line)
}
function Invoke-Backend([string]$Step) {
    $arguments = @('-NoProfile','-File',$backend,'-Action',$Step)
    if ($ConfigPath) { $arguments += @('-ConfigPath',$ConfigPath) }
    if ($Step -eq 'Build') { $arguments += @('-OutputName',$OutputName) }
    & $pwshPath @arguments 2>&1 | ForEach-Object { Protect-Output "$_" } | Tee-Object -FilePath $logPath -Append | Write-Host
    return $LASTEXITCODE
}
function Invoke-CodeChecks([string[]]$Arguments) {
    & npm.cmd @Arguments 2>&1 | ForEach-Object { Protect-Output "$_" } | Tee-Object -FilePath $logPath -Append | Write-Host
    if ($LASTEXITCODE -ne 0) { throw ('Code checks failed: npm ' + ($Arguments -join ' ')) }
}
$exitCode = 1
$buildLock = $null
Push-Location $projectRoot
try {
    if ($Action -in @('Build','Resources','Prepare')) {
        $lockDirectory = Join-Path $projectRoot '.local-android'
        New-Item -ItemType Directory -Path $lockDirectory -Force | Out-Null
        try { $buildLock = [IO.File]::Open((Join-Path $lockDirectory 'build.lock'),[IO.FileMode]::OpenOrCreate,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None) }
        catch { throw 'Another local Android export/build is running; wait for it to finish' }
    }
    foreach ($command in @('node','npm.cmd')) { if (-not (Get-Command $command -ErrorAction SilentlyContinue)) { throw "Required command missing: $command" } }
    if ($Action -in @('Build','Prepare','Check')) {
        $exitCode = Invoke-Backend 'Check'
        if ($exitCode -ne 0) { $result.status='blocked';throw 'Local Android prerequisites are not ready. See environment.json and docs/LOCAL_ANDROID_BUILD.md. No APK was copied.' }
        if ($Action -eq 'Check') { $result.status='checked';$exitCode=0;return }
    }
    if ($Action -eq 'Build' -and -not $SkipTests) {
        $result.phase='code-checks'
        Invoke-CodeChecks -Arguments @('run','test:app32')
        Invoke-CodeChecks -Arguments @('run','test:led')
        Invoke-CodeChecks -Arguments @('run','test:upgrade:sqlite')
        Invoke-CodeChecks -Arguments @('run','test:collector:sqlite')
        # App 3.2 replaces historical protocol and immutable-file snapshot contracts.
    }
    $result.phase = if ($Action -eq 'Build') { 'export-gradle-release-verify' } else { $Action.ToLowerInvariant() }
    $step = if ($Action -eq 'Resources') { 'Export' } else { $Action }
    $exitCode = Invoke-Backend $step
    if ($exitCode -ne 0) { throw "Local Android step failed: $step" }
    if ($Action -eq 'Build') {
        $delivery = Join-Path $projectRoot ('dist/android/' + $OutputName)
        $delivered = Get-Content -LiteralPath (Join-Path $auditRoot 'apk.json') -Raw | ConvertFrom-Json
        if (-not (Test-Path -LiteralPath $delivery) -or $delivered.apk -ne $delivery -or (Get-FileHash -LiteralPath $delivery -Algorithm SHA256).Hash -ne $delivered.sha256) { throw 'Verified APK delivery is missing or differs from report' }
        $result.apk=$delivery;$result.Add('size',$delivered.size);$result.Add('sha256',$delivered.sha256)
        $result.Add('certificateSha256',$delivered.certificateSha256)
        Write-Host "Verified APK: $delivery ($($delivered.size) bytes)"
    }
    $result.status='completed';$exitCode=0
} catch {
    if ($result.status -ne 'blocked') { $result.status='failed' }
    if ($exitCode -eq 0) { $exitCode=1 }
    $result.Add('error',(Protect-Output $_.Exception.Message))
    Write-Host ('STOP: ' + $result.error) -ForegroundColor Red
} finally {
    if ($buildLock) { $buildLock.Dispose() }
    $result.Add('finishedAt',[DateTimeOffset]::Now.ToString('o'))
    $result | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $resultPath -Encoding utf8
    Pop-Location
    Write-Host "Build report: $resultPath"
}
exit $exitCode
