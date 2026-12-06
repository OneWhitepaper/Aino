# Full offline installer feasibility on a hosted runner. This is not release acceptance.
param(
    [Parameter(Mandatory=$true)][string]$Commit,
    [string]$Source = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\..')),
    [string]$ReplayInputs = ''
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ($Commit -cnotmatch '^[a-f0-9]{40}$' -or $env:GITHUB_ACTIONS -cne 'true' -or
    $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:RUNNER_OS -cne 'Windows') {
    throw 'Disposable hosted Windows runner and exact source commit required'
}
$Root = Join-Path ([IO.Path]::GetFullPath($env:RUNNER_TEMP)) 'aino-nsis-candidate'
$Private = Join-Path $Root 'private'
$Work = Join-Path $Root 'smoke'
$Node = (Get-Command node.exe -ErrorAction Stop).Source
$Python = (Get-Command python.exe -ErrorAction Stop).Source
$buildPath = Join-Path $Root 'public/build.json'
if ($ReplayInputs) {
    $ReplayInputs = [IO.Path]::GetFullPath($ReplayInputs)
    $buildPath = Join-Path $ReplayInputs 'build.json'
    $build = Get-Content -LiteralPath $buildPath -Raw | ConvertFrom-Json
    $selection = [pscustomobject]@{
        installer = Join-Path $ReplayInputs $build.installer.name
        identity = [pscustomobject]@{ windowsExecutableName = [IO.Path]::GetFileNameWithoutExtension($build.exe) }
    }
} else {
    $build = Get-Content -LiteralPath $buildPath -Raw | ConvertFrom-Json
    $selection = Get-Content -LiteralPath (Join-Path $Private 'selection.json') -Raw | ConvertFrom-Json
}

$receipt = @{ installExitCode=$null; payloadVerified=$false; smokeExitCode=$null; cleanupExitCode=$null; installRemoved=$false }
$failed = $false
$attempted = $false
function Run-Node([string[]]$Argv) {
    & $Node @Argv
    if ($LASTEXITCODE -ne 0) { throw 'Existing Node smoke helper failed' }
}
Set-Location -LiteralPath $Source
try {
    $os = Get-CimInstance Win32_OperatingSystem
    $elevated = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
        [Security.Principal.WindowsBuiltInRole]::Administrator)
    @{ caption=$os.Caption; version=$os.Version; productType=[int]$os.ProductType;
        elevated=$elevated; architecture='x64' } | ConvertTo-Json |
        Set-Content -Encoding UTF8 -LiteralPath (Join-Path $Private 'host.json')
    $processors = @(Get-CimInstance Win32_Processor)
    if (-not $processors.Count -or @($processors | Where-Object { $_.Architecture -ne 9 }).Count) {
        throw 'Native Windows x64 required; emulation is not coverage'
    }
    if ((Run-Node @('-p', 'process.arch')) -cne 'x64') { throw 'Native x64 driver Node required' }
    if ($build.sourceCommit -cne $Commit -or $build.autoUpdateAccepted -ne $false -or
        $build.exe -cnotmatch '^[A-Za-z0-9._-]+\.exe$') { throw 'Wrong candidate build identity' }
    $metadata = Join-Path $PSScriptRoot 'bundle-smoke-metadata.mjs'
    # The same path admission and commit-stamp validator used by windows-bundle-smoke.ps1.
    Run-Node @($metadata, 'prepare', '--work', $Work, '--out', $Private)
    . (Join-Path $PSScriptRoot 'desktop-smoke-windows.ps1')
    $install = Join-Path $Work 'install'
    $installer = [IO.Path]::GetFullPath($selection.installer)
    $release = if ($ReplayInputs) { $ReplayInputs } else { [IO.Path]::GetFullPath((Join-Path $Source 'apps/desktop/release')) }
    if (-not $installer.StartsWith($release + '\', [StringComparison]::OrdinalIgnoreCase) -or
        [IO.Path]::GetFileName($installer) -cne $build.installer.name -or
        (Get-Item -LiteralPath $installer).Length -ne $build.installer.size -or
        (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash.ToLowerInvariant() -cne $build.installer.sha256) {
        throw 'Installer bytes do not match this build'
    }
    if (Test-Path -LiteralPath $install) { throw 'Refusing to replace an existing install directory' }
    $attempted = $true
    # NSIS requires /D last, with the rest of the unquoted command line as its path.
    $process = Start-Process -FilePath $installer -ArgumentList "/S /currentuser /D=$install" -PassThru
    if (-not $process.WaitForExit(30 * 60 * 1000)) {
        & taskkill.exe /PID $process.Id /T /F | Out-Null
        throw 'Offline NSIS installation timed out'
    }
    $process.Refresh()
    $receipt.installExitCode = $process.ExitCode
    if ($process.ExitCode -ne 0) { throw 'Offline NSIS extraction/installation failed' }
    if ((Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash.ToLowerInvariant() -cne $build.installer.sha256) {
        throw 'Installer changed during installation'
    }
    if ($ReplayInputs) {
        & $Python -m scripts.releases.nsis_candidate replay-verify --commit $Commit --receipt $buildPath
    } else {
        & $Python -m scripts.releases.nsis_candidate verify
    }
    if ($LASTEXITCODE -ne 0) { throw 'Installed image or full payload verification failed' }
    $receipt.payloadVerified = $true
    $exe = Join-Path $install ($selection.identity.windowsExecutableName + '.exe')
    $payload = Join-Path $install 'resources/agent-payload'
    Run-Node @($metadata, 'stamp', '--commit', $Commit, '--platform', 'win32',
        '--stamp', (Join-Path $install 'resources/install-stamp.json')) | Out-Null
    $smokeHome = Join-Path $Work 'home'
    $userData = Join-Path $Work 'user-data'
    New-Item -ItemType Directory -Path $smokeHome, $userData | Out-Null
    Push-Location $Work
    try {
        # Reuse the existing runner-job escape so the real packaged canonical
        # gateway can detach, exactly as the existing Windows desktop journeys do.
        $receipt.smokeExitCode = Invoke-OutsideRunnerJob 'nsis-installed' $Work $Node @(
            (Join-Path $PSScriptRoot 'desktop-smoke.ts'), '--exe', $exe, '--root', $payload,
            '--origin', 'bundled', '--home', $smokeHome, '--user-data', $userData, '--out', $Private,
            '--phase', 'installed', '--expect-commit', $Commit, '--platform-account', '--tool-smoke') 30
        if ($receipt.smokeExitCode -ne 0) {
            $chatPath = Join-Path $Private 'desktop-chat-installed.json'
            if (Test-Path -LiteralPath $chatPath -PathType Leaf) {
                $chatFailure = Get-Content -LiteralPath $chatPath -Raw | ConvertFrom-Json
                if ($chatFailure.status -eq 'failed') { Write-Host ('Desktop smoke: ' + $chatFailure.error) }
            }
            throw 'Actual packaged desktop smoke failed'
        }
    } finally { Pop-Location }
} catch {
    $failed = $true
    $_ | Out-String | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $Private 'smoke-error.log')
    Write-Error $_ -ErrorAction Continue
} finally {
    try {
        if ($attempted) {
            $exe = Join-Path $Work ('install/' + $selection.identity.windowsExecutableName + '.exe')
            # The journey owns both homes. A normal window close intentionally
            # leaves its canonical gateway running; stop only this test host.
            if (Test-Path -LiteralPath $exe -PathType Leaf) {
                if (@(Get-VerifiedDesktopWindows $exe).Count) { Close-VerifiedDesktop $exe }
            }
            $stampPath = Join-Path $install 'resources/install-stamp.json'
            if (Test-Path -LiteralPath $stampPath -PathType Leaf) {
                $stamp = Get-Content -LiteralPath $stampPath -Raw | ConvertFrom-Json
                $cli = Join-Path $install ('resources/agent-payload/' + $stamp.runtime.commands.hermes)
                $before = $env:HERMES_HOME
                try {
                    $homes = @((Join-Path $Work 'home'), (Join-Path $Work 'user-data/hermes-home'))
                    $accounts = Join-Path $Work 'user-data/account-workspaces'
                    if (Test-Path -LiteralPath $accounts -PathType Container) {
                        $homes += @(Get-ChildItem -LiteralPath $accounts -Directory | Where-Object {
                            ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -eq 0 -and $_.Name -cmatch '^([a-f0-9]{64}|signed-out)$'
                        } | ForEach-Object { Join-Path $_.FullName 'home' })
                    }
                    foreach ($testHome in $homes) {
                        if (Test-Path -LiteralPath (Join-Path $testHome 'gateway_state.json') -PathType Leaf) {
                            $env:HERMES_HOME = $testHome
                            & $cli gateway stop
                            if ($LASTEXITCODE -ne 0) { throw 'Could not stop the smoke-owned gateway' }
                        }
                    }
                } finally { $env:HERMES_HOME = $before }
            }
            $uninstaller = Join-Path $Work ('install/Uninstall ' + $selection.identity.windowsExecutableName + '.exe')
            if (-not (Test-Path -LiteralPath $uninstaller -PathType Leaf)) { throw 'Candidate uninstaller missing' }
            # Execute a byte-identical copy outside INSTDIR so a live uninstaller
            # cannot be the reason that a successful removal leaves a file behind.
            $outside = Join-Path $Work 'uninstaller.exe'
            Copy-Item -LiteralPath $uninstaller -Destination $outside
            $process = Start-Process -FilePath $outside -ArgumentList "/S /currentuser _?=$install" -PassThru
            if (-not $process.WaitForExit(5 * 60 * 1000)) {
                & taskkill.exe /PID $process.Id /T /F | Out-Null
                throw 'Candidate uninstall timed out'
            }
            $process.Refresh()
            $receipt.cleanupExitCode = $process.ExitCode
            $receipt.installRemoved = -not (Test-Path -LiteralPath $install)
            if ($process.ExitCode -ne 0 -or -not $receipt.installRemoved) { throw 'Candidate uninstall did not remove the complete app' }
        }
    } catch {
        $failed = $true
        $_ | Out-String | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $Private 'cleanup-error.log')
        Write-Error $_ -ErrorAction Continue
    }
    $receipt | ConvertTo-Json | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $Private 'native.json')
}
if ($failed) { exit 1 }
