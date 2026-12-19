# Local build helpers. Secret values must never be returned to the console.
function Protect-AndroidBuildOutput([string]$Line) {
    $clean = $Line -replace 'token=[^)&\s\]]+','token=REDACTED'
    foreach ($name in @('TERMINAL_ANDROID_STORE_PASSWORD','TERMINAL_ANDROID_KEY_PASSWORD','TERMINAL_ANDROID_APPKEY','CERT_AUDIT_STORE_PASSWORD','CERT_AUDIT_KEY_PASSWORD')) {
        $secret = [Environment]::GetEnvironmentVariable($name,'Process')
        if ($secret) { $clean = $clean.Replace($secret,'REDACTED') }
    }
    return $clean
}
function Get-AndroidPrivateKeyProof([string]$Java,[string]$Keystore,[string]$Source) {
    $start = [Diagnostics.ProcessStartInfo]::new()
    $start.FileName=$Java; $start.UseShellExecute=$false; $start.CreateNoWindow=$true
    $start.RedirectStandardOutput=$true; $start.RedirectStandardError=$true
    $start.ArgumentList.Add($Source); $start.ArgumentList.Add($Keystore)
    $start.Environment['CERT_AUDIT_STORE_PASSWORD']=$env:TERMINAL_ANDROID_STORE_PASSWORD
    $start.Environment['CERT_AUDIT_KEY_PASSWORD']=$env:TERMINAL_ANDROID_KEY_PASSWORD
    $process=[Diagnostics.Process]::new(); $process.StartInfo=$start
    try {
        [void]$process.Start()
        $stdout=$process.StandardOutput.ReadToEndAsync(); $stderr=$process.StandardError.ReadToEndAsync()
        if (-not $process.WaitForExit(45000)) { $process.Kill($true); throw 'Original private key verification timed out' }
        $output=$stdout.GetAwaiter().GetResult(); [void]$stderr.GetAwaiter().GetResult()
        if ($process.ExitCode -ne 0) { throw 'Original keystore could not be unlocked; no credentials were changed' }
        return ($output | ConvertFrom-Json)
    } finally {
        $start.Environment.Remove('CERT_AUDIT_STORE_PASSWORD') | Out-Null
        $start.Environment.Remove('CERT_AUDIT_KEY_PASSWORD') | Out-Null
        $process.Dispose()
    }
}
function Test-AndroidAppKeyBinding($Binding,[string]$AppId,[string]$Package,[string]$Sha1) {
    if (-not $Binding) { return $false }
    $normalized = ([string]$Binding.certificateSha1).Replace(':','').Replace(' ','').ToLowerInvariant()
    return ($Binding.appId -ceq $AppId -and $Binding.applicationId -ceq $Package -and $normalized -eq $Sha1 -and $Binding.developerCenterConfirmed -eq $true)
}
function Protect-AndroidGeneratedReports([string]$Root) {
    if (-not (Test-Path -LiteralPath $Root)) { return 0 }
    Assert-WorkspacePath $Root
    $changed=0
    foreach ($file in Get-ChildItem -LiteralPath $Root -File -Recurse | Where-Object {$_.Extension -in @('.txt','.log','.html','.json')}) {
        Assert-WorkspacePath $file.FullName
        $content=[IO.File]::ReadAllText($file.FullName)
        $clean=Protect-AndroidBuildOutput $content
        if ($clean -cne $content) {
            [IO.File]::WriteAllText($file.FullName,$clean,[Text.UTF8Encoding]::new($false))
            $changed++
        }
    }
    # XML/binary manifests and APKs must retain the runtime AppKey, so they are
    # excluded. Gradle's human-readable manifest blame report is only diagnostic.
    return $changed
}
