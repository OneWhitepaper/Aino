# Disposable runner only. Uses the same offline installers and real desktop IPC as a user.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ($env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or
    $env:GITHUB_REF -cne 'refs/heads/codex/windows-x64-nsis-update-e2e-20261206' -or $env:RUNNER_OS -cne 'Windows') {
    throw 'Dedicated hosted Windows update scenario required'
}
. (Join-Path $PSScriptRoot 'desktop-smoke-windows.ps1')
. (Join-Path $PSScriptRoot 'windows-native-environment.ps1')
. (Join-Path $PSScriptRoot 'windows-bundled-recovery.ps1')
$Work = Join-Path $env:RUNNER_TEMP 'aino-nsis-upgrade'
$Proof = Join-Path $Work 'proof'
$Install = Join-Path $Work 'installed'
$Node = (Get-Command node.exe).Source
$Python = (Get-Command python.exe).Source
$setup = Get-Content -LiteralPath (Join-Path $Work 'private-setup.json') -Raw | ConvertFrom-Json
$Driver = Join-Path $PSScriptRoot 'windows-nsis-update.ts'
$UnverifiedReceipt = Join-Path $Work 'result.json'
$initiallyElevated = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator)
$os = Get-CimInstance Win32_OperatingSystem
$result = @{ status='failed'; candidateOnly=$true; publishable=$false; win10Accepted=$false; win11Accepted=$false;
    standardUserAccepted=$false; windowsCaption=$os.Caption; elevated=$initiallyElevated }
$oldRun = $null
$registry = @{}
$tlsCertificate = $null
$Stamp = Join-Path $Install 'resources/install-stamp.json'
$previousProxy = $null
$proxySet = $false
$UserData = Join-Path $Work 'user-data'
$HomeDir = Join-Path $Work 'home'
$Exe = Join-Path $Install 'Aino.exe'
function Find-AutomaticallyRelaunchedDesktop($OldPid, $ClickedAt) {
    $deadline = (Get-Date).AddMinutes(30)
    do {
        $rows = @(Main-Processes $Exe | Where-Object {
            $_.ProcessId -ne $OldPid -and ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() -ge $ClickedAt
        })
        if ($rows.Count -and (Test-Path -LiteralPath $Stamp -PathType Leaf)) {
            $current = Get-Content -LiteralPath $Stamp -Raw | ConvertFrom-Json
            $visible = @(Get-VerifiedDesktopWindows $Exe)
            if ($current.displayVersion -ceq $setup.new.version -and $rows.Count -eq 1 -and
                $visible.Count -eq 1 -and $visible[0].Id -eq $rows[0].ProcessId) { return $rows[0] }
        }
        if ($oldRun -and (Test-Path -LiteralPath $oldRun.ExitFile -PathType Leaf) -and (Get-Content -LiteralPath $oldRun.ExitFile -Raw).Trim() -ne '0') {
            throw 'OLD automation failed before verifying the NEW window'
        }
        Start-Sleep -Seconds 2
    } while ((Get-Date) -lt $deadline)
    throw 'NEW did not automatically open after the native update'
}
try {
    New-Item -ItemType Directory -Path $Proof | Out-Null
    if ((& $Node -p 'process.arch') -cne 'x64') { throw 'Native Node x64 is required' }
    if (Test-Path -LiteralPath $Install) { throw 'Test install must be fresh' }
    $original = Start-Process -FilePath $setup.old.installer -ArgumentList "/S /currentuser /D=$Install" -PassThru
    if (-not $original.WaitForExit(1800000) -or $original.ExitCode -ne 0) { throw 'OLD installation failed' }
    $stampFacts = Get-Content -LiteralPath $Stamp -Raw | ConvertFrom-Json
    if ($stampFacts.displayVersion -cne $setup.old.version -or $stampFacts.commit -cne $setup.commit -or
        $stampFacts.updateMechanism -cne 'electron-updater') { throw 'Incorrect OLD updater installation' }
    # Resolve the actual bundled EXE rather than a package or product-name guess.
    $windows = @(Get-ChildItem -LiteralPath $Install -Filter '*.exe' -File | Where-Object { $_.Name -notmatch '^Uninstall ' })
    if ($windows.Count -ne 1) { throw 'The fixture did not install exactly one product EXE' }
    $Exe = $windows[0].FullName
    $spec = Join-Path $Work 'spec.json'
    @{ exe=$Exe; installer=$setup.new.installer; home=$HomeDir; userData=$UserData; work=$Work; python=$Python;
        privateKeyFile=$setup.privateKeyFile; oldVersion=$setup.old.version; newVersion=$setup.new.version; oldCommit=$setup.commit;
        newCommit=$setup.commit; claimObject=$setup.new.claimObject; appId=$setup.appId } | ConvertTo-Json |
        Set-Content -Encoding UTF8 -LiteralPath $spec
    $oldRun = Start-OutsideRunnerJob 'nsis-update-old' $Work $Node @($Driver, 'old', $spec)
    $environmentFile = Join-Path $Proof 'relaunch-environment.json'
    Wait-RecoveryEvidence $oldRun $environmentFile 600
    $launch = Get-Content -LiteralPath $environmentFile -Raw | ConvertFrom-Json
    # Use Chromium's real certificate and proxy handling on this disposable VM.
    # Windows' proxy settings route the native downloader as well as metadata;
    # keep the mock model on loopback and restore the original settings always.
    $ca = Join-Path $Proof 'edge-ca/ca.pem'
    $der = Join-Path $Work 'isolated-fixture-root.cer'
    $openssl = (Get-Command openssl.exe -ErrorAction Stop).Source
    & $openssl x509 -in $ca -outform DER -out $der
    if ($LASTEXITCODE -ne 0) { throw 'Isolated TLS certificate conversion failed' }
    $tlsCertificate = Import-Certificate -FilePath $der -CertStoreLocation Cert:\CurrentUser\Root | Select-Object -First 1
    $registry = Publish-NativeRelaunchEnvironment $environmentFile $Work $UserData
    $settings = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings'
    $previousProxy = Get-ItemProperty -LiteralPath $settings
    $proxySet = $true
    Set-ItemProperty -LiteralPath $settings -Name ProxyEnable -Value 1
    Set-ItemProperty -LiteralPath $settings -Name ProxyServer -Value ([Uri]$launch.HTTPS_PROXY).Authority
    Set-ItemProperty -LiteralPath $settings -Name ProxyOverride -Value '<local>;127.0.0.1;localhost'
    Send-NativeEnvironmentChange
    New-Item -ItemType File -Path (Join-Path $Proof 'environment-ready') | Out-Null
    $click = Join-Path $Proof 'update-click.json'
    Wait-RecoveryEvidence $oldRun $click 900
    $event = Get-Content -LiteralPath $click -Raw | ConvertFrom-Json
    $new = Find-AutomaticallyRelaunchedDesktop $event.oldPid $event.clickedAt
    $born = ([DateTimeOffset]$new.CreationDate).ToUnixTimeMilliseconds()
    & $Node $Driver new $spec $new.ProcessId $born
    if ($LASTEXITCODE -ne 0) { throw 'Automatic NEW workspace/history observation failed' }
    New-Item -ItemType File -Path (Join-Path $Proof 'native-update-complete') | Out-Null
    if ((Wait-OutsideRunnerJob $oldRun 3) -ne 0) { throw 'The OLD driver did not attest the full updater download' }
    $oldRun = $null
    foreach ($name in @('rejection', 'download', 'new-verified')) {
        $result[$name] = Get-Content -LiteralPath (Join-Path $Proof "$name.json") -Raw | ConvertFrom-Json
    }
    $result.status = 'passed'
} catch {
    $result.error = $_.Exception.Message
    if ($oldRun -and (Test-Path -LiteralPath $oldRun.Log -PathType Leaf)) { Get-Content -LiteralPath $oldRun.Log -Tail 25 | Write-Host }
    throw
} finally {
    try {
        if (@(Get-VerifiedDesktopWindows $Exe).Count) { Close-VerifiedDesktop $Exe }
    } finally {
        if ($oldRun) { Stop-OutsideRunnerJob $oldRun }
        Restore-NativeRelaunchEnvironment $registry
        if ($proxySet) {
            foreach ($name in @('ProxyEnable', 'ProxyServer', 'ProxyOverride')) {
                if ($previousProxy.PSObject.Properties[$name]) { Set-ItemProperty -LiteralPath $settings -Name $name -Value $previousProxy.$name }
                else { Remove-ItemProperty -LiteralPath $settings -Name $name -ErrorAction SilentlyContinue }
            }
            Send-NativeEnvironmentChange
        }
        if ($tlsCertificate) { Remove-Item -LiteralPath "Cert:\CurrentUser\Root\$($tlsCertificate.Thumbprint)" -Force }
        Remove-Item -LiteralPath $setup.privateKeyFile -Force -ErrorAction SilentlyContinue
        $result | ConvertTo-Json -Depth 7 | Set-Content -LiteralPath $UnverifiedReceipt -Encoding UTF8
    }
}
