#requires -Version 7.0
[CmdletBinding()]
param([string]$KeystorePath, [switch]$ListOnly)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
$state = Get-Content -LiteralPath (Join-Path $projectRoot 'unpackage/verification/signing-audit-latest.json') -Raw | ConvertFrom-Json
$auditRoot = [IO.Path]::GetFullPath($state.audit)
$allowedRoot = Join-Path $projectRoot 'unpackage/verification'
if (-not $auditRoot.StartsWith($allowedRoot + [IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) { throw 'Audit reports must stay inside this project' }
$candidates = @(Get-Content -LiteralPath (Join-Path $auditRoot 'candidate-files.json') -Raw | ConvertFrom-Json)
$cfg = Get-Content -LiteralPath (Join-Path $projectRoot '.local-android/config.json') -Raw | ConvertFrom-Json
$java = Join-Path $cfg.javaHome 'bin/java.exe'
$keytool = Join-Path $cfg.javaHome 'bin/keytool.exe'
$source = Join-Path $projectRoot 'tools/signing/VerifySigningKey.java'
$baseline = '712d439dd57286a0f5f62fdbf5130057c2d27be780753bc6a920c9424c5db14b'
$statusFile = Join-Path $auditRoot 'interactive-status.json'
function Save-PublicStatus([string]$Status,[string]$Path,[string]$Report) {
    [pscustomobject]@{status=$Status;keystore=$Path;report=$Report;updatedAt=[DateTimeOffset]::Now.ToString('o');passwordSaved=$false;apkBuildExecuted=$false} |
        ConvertTo-Json | Set-Content -LiteralPath $statusFile -Encoding utf8
}
function Invoke-CertificateTool([string]$Executable,[string[]]$ToolArguments,[Security.SecureString]$StoreSecret,[Security.SecureString]$KeySecret) {
    $start = [Diagnostics.ProcessStartInfo]::new()
    $start.FileName=$Executable; $start.UseShellExecute=$false; $start.CreateNoWindow=$true
    $start.RedirectStandardOutput=$true; $start.RedirectStandardError=$true
    foreach ($argument in $ToolArguments) { $start.ArgumentList.Add($argument) }
    # Credentials are supplied only to this short-lived child, never as CLI arguments.
    $start.Environment['CERT_AUDIT_STORE_PASSWORD']=[Net.NetworkCredential]::new('', $StoreSecret).Password
    $start.Environment['CERT_AUDIT_KEY_PASSWORD']=[Net.NetworkCredential]::new('', $KeySecret).Password
    $process=[Diagnostics.Process]::new();$process.StartInfo=$start
    try {
        [void]$process.Start()
        $stdout=$process.StandardOutput.ReadToEndAsync();$stderr=$process.StandardError.ReadToEndAsync()
        if (-not $process.WaitForExit(45000)) { $process.Kill($true);throw 'Certificate inspection timed out; no key was changed' }
        $result=[pscustomobject]@{exit=$process.ExitCode;output=$stdout.GetAwaiter().GetResult()}
        [void]$stderr.GetAwaiter().GetResult() # Never log raw tool errors or environment values.
        return $result
    } finally {
        $start.Environment.Remove('CERT_AUDIT_STORE_PASSWORD') | Out-Null
        $start.Environment.Remove('CERT_AUDIT_KEY_PASSWORD') | Out-Null
        $process.Dispose()
    }
}

Write-Host '原 Android 签名只读验证 / Local certificate audit' -ForegroundColor Cyan
Write-Host '不会构建 APK、修改证书或保存密码。请勿在聊天中发送密码。'
if ($ListOnly) { $candidates | Select-Object path,type,category | Format-Table -Wrap; return }
Save-PublicStatus 'waiting-for-local-input' $KeystorePath $null
try {
    while ($true) {
        if (-not $KeystorePath) {
            $preferred=@($candidates | Where-Object category -EQ 'production-candidate')
            for ($i=0;$i -lt $preferred.Count;$i++) {Write-Host ("{0}. {1}" -f ($i+1),$preferred[$i].path)}
            Write-Host '可输入编号，或粘贴其他候选证书完整路径。输入 Q 退出。'
            $selection=Read-Host '证书'
            if ($selection -eq 'q' -or [string]::IsNullOrWhiteSpace($selection)) {Save-PublicStatus 'cancelled' $null $null;break}
            $number=0
            if ([int]::TryParse($selection,[ref]$number) -and $number -ge 1 -and $number -le $preferred.Count) {$KeystorePath=$preferred[$number-1].path}
            else {$KeystorePath=$selection.Trim().Trim('"')}
        }
        $KeystorePath=[IO.Path]::GetFullPath($KeystorePath)
        if (-not (Test-Path -LiteralPath $KeystorePath -PathType Leaf)) {Write-Host '文件不存在。';$KeystorePath=$null;continue}
        Write-Host ('只读检查：'+$KeystorePath)
        $storeSecret=Read-Host '原 keystore 密码（隐藏输入；留空取消）' -AsSecureString
        if ($storeSecret.Length -eq 0) {$storeSecret.Dispose();Save-PublicStatus 'cancelled' $KeystorePath $null;break}
        $keySecret=Read-Host '私钥密码（隐藏输入；留空表示与 keystore 密码相同）' -AsSecureString
        if ($keySecret.Length -eq 0) {$keySecret.Dispose();$keySecret=$storeSecret.Copy()}
        $originalHash=(Get-FileHash -LiteralPath $KeystorePath -Algorithm SHA256).Hash
        try {
            Save-PublicStatus 'verifying' $KeystorePath $null
            $listed=Invoke-CertificateTool -Executable $keytool -ToolArguments @('-J-Duser.language=en','-J-Duser.country=US','-list','-v','-keystore',$KeystorePath,'-storepass:env','CERT_AUDIT_STORE_PASSWORD') -StoreSecret $storeSecret -KeySecret $keySecret
            if ($listed.exit -ne 0) {
                Save-PublicStatus 'keytool-unlock-failed' $KeystorePath $null
                Write-Host 'keytool 未能解锁。可能为密码、文件格式或提供程序问题；未尝试默认密码。' -ForegroundColor Yellow
            } else {
                $inspected=Invoke-CertificateTool -Executable $java -ToolArguments @($source,$KeystorePath) -StoreSecret $storeSecret -KeySecret $keySecret
                if ($inspected.exit -ne 0) {Save-PublicStatus 'private-key-inspection-failed' $KeystorePath $null;Write-Host '已通过 keytool 读取，但私钥检查未完成。'}
                else {
                    $details=$inspected.output | ConvertFrom-Json
                    if ((Get-FileHash -LiteralPath $KeystorePath -Algorithm SHA256).Hash -ne $originalHash) {throw 'Keystore changed externally during inspection; result discarded'}
                    $matched=@($details.entries | Where-Object {$_.sha256 -eq $baseline -and $_.privateKeyVerified})
                    $sameCertificate=@($details.entries | Where-Object sha256 -EQ $baseline)
                    $verdict=if($matched.Count){'original-private-key-matched'}elseif($sameCertificate.Count){'certificate-matched-private-key-unverified'}else{'certificate-not-matched'}
                    $public=[pscustomobject]@{status=$verdict;path=$KeystorePath;fileSha256=$originalHash;keytoolVerified=$true;baselineSha256=$baseline;storeType=$details.storeType;entries=$details.entries;checkedAt=[DateTimeOffset]::Now.ToString('o');passwordSaved=$false;apkBuildExecuted=$false}
                    $report=Join-Path $auditRoot ('certificate-verification-'+(Get-Date -Format 'yyyyMMdd-HHmmss-fff')+'.json')
                    $public | ConvertTo-Json -Depth 7 | Set-Content -LiteralPath $report -Encoding utf8
                    Save-PublicStatus $verdict $KeystorePath $report
                    $details.entries | Select-Object alias,validFrom,validUntil,sha1,sha256,privateKeyEntry,privateKeyVerified | Format-List
                    Write-Host ('结果：'+$verdict) -ForegroundColor $(if($matched.Count){'Green'}else{'Yellow'})
                    Write-Host ('公开验证结果：'+$report)
                    if ($matched.Count) {Write-Host '已确认原签名私钥。未保存密码，未配置 AppKey，未执行打包。';break}
                }
            }
        } finally {$storeSecret.Dispose();$keySecret.Dispose()}
        $choice=Read-Host '输入 R 手动重试，S 选择其他文件；直接回车停止'
        if ($choice -eq 'r') {continue}
        if ($choice -eq 's') {$KeystorePath=$null;continue}
        break
    }
} catch {
    Save-PublicStatus 'inspection-error-no-key-changed' $KeystorePath $null
    Write-Host '验证未完成。没有修改证书、应用身份或项目配置。' -ForegroundColor Yellow
} finally {
    Read-Host '检查结束；按回车关闭此窗口' | Out-Null
}
