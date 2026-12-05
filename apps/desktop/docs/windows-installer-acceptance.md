# Windows installation and update acceptance

## Windows x64 NSIS implementation — 2026-12-05

The user selected an EXE/NSIS installer with in-app updates while commercial
Authenticode signing is unavailable, and requested build and automated
verification first because no Windows 10/11 test machine is available.
This supersedes the MSIX signing prerequisite for this separate NSIS lane.
It does not change the existing MSIX or Mac release policy.

The explicit bundled `--windows-nsis` build targets native win32-x64 only.
Release-shaped installs use electron-updater with a baked Ed25519 public key;
commit candidates retain `external` updates. Installation is per user, does
not elevate automatically, and preserves application data on uninstall.
The EXE remains unsigned in Windows and can trigger an unknown-publisher or
SmartScreen warning. Old ZIP clients need one manual NSIS installation before
they can use this updater; verify their account and history during migration.

The NSIS feed is independently scoped to
`releases/win32/nsis/x64/stable/manifest.json`. Its signed payload is the sole
runtime descriptor; the client does not consume a separate `latest.yml`.
It authenticates version, source/claim, native acceptance digest and immutable
EXE URL, size, SHA256 and SHA512 before download. Cached bytes are also checked.
Apply requires the displayed target to remain the same and revalidates current
authorization after final file validation, immediately before native handoff.
Download/check failures leave the current backend running; handoff failures
restore it. Background download and installation on ordinary quit are disabled.

`python -m scripts.releases.nsis_sign --help` describes the local signer.
It requires the exact fetched claim, candidate, actual installer and canonical
native acceptance receipt before reading an owner-only private key that matches
the baked trust. Keep that key outside the checkout and back it up securely;
losing it prevents updates to clients that trust only its public key.

`windows-nsis-candidate.yml` builds the complete offline payload on a disposable
GitHub Windows x64 host, installs it, compares the installed image and runs the
existing packaged desktop smoke. It records the real Windows edition and
elevation. Its receipts explicitly remain candidate-only and cannot authorize
publication or claim OLD-to-NEW/standard-user/Windows 10/11 acceptance.
`windows-nsis-release-candidate.yml` separately builds an exact stable claim;
the `windows-nsis-x64` lane is opt-in and cannot mix with MSIX, Store or Mac.

Implementation and local contracts are distinct from native acceptance. No NSIS
installer or production NSIS update pointer has been published by this work.
The native full-payload build/install, actual automatic NEW activation, retained
Work/Code history, failure recovery and standard-user coverage must be evidenced
before issuing an accepted receipt or advancing this production feed.

## Windows x64 release preflight — 2026-12-05

The user has now requested a Windows x64 release and online updates. This
supersedes the earlier source-only publication authorization below, but does not
waive signing, provenance or native acceptance. The requested scope is Windows
x64 only; existing macOS assets and update pointers must remain unchanged.

Preflight against `main` source `8cd0a21f7954d81e3f58fc0286728a0367beec66` found:

| Requirement | Observed state / remaining work |
| --- | --- |
| Public Windows update feed | `https://cdn.petoi.cn/releases/win32/stable/stable.appinstaller` returned HTTP 404. No Windows feed has been published by this task. |
| Production signing | The GitHub `release-signing` environment contains no secrets or variables; no usable local Windows production-signing configuration was located. The current Azure Trusted Signing path requires `AZURE_SIGN_ENDPOINT`, `AZURE_SIGN_ACCOUNT`, `AZURE_SIGN_PROFILE`, `AZURE_SIGN_PUBLISHER`, `AZURE_CLIENT_ID` and `AZURE_TENANT_ID`, plus working OIDC authorization. A certificate subject must match the Aino package Publisher. Test certificates are not production credentials. |
| Windows x64-only production lane | Existing bundle assembly and receipt validation require x64 **and** ARM64; feed promotion also assumes macOS artifacts. Add explicit, receipt-bound platform/architecture scope throughout the existing lane before using it for this request; skipping jobs or weakening one assertion is insufficient. |
| Release identity | Published `v0.1.6` contains only Mac arm64 artifacts from `e458bb6f27d00d445410fd3d2c0225978148ae82`. Do not move that tag, overwrite Mac files or attribute a newer Windows build to that source. Establish accurate Windows source/version provenance before packaging. |
| Native acceptance | No complete accepted Windows update lifecycle is available. Revalidate automatic NEW activation and state preservation on real Windows x64 hosts, including standard-user and normal production-certificate trust, before promotion. Contracts on macOS and the failed historical Server run are not substitutes. |

Released Windows v0.1.5 ZIPs are stamped `updateMechanism: external`; publishing
an App Installer feed cannot make those already-installed clients auto-update.
Users must save their work, exit the ZIP app and install through the signed
`.appinstaller` entry point once to register the subscription. Installing only a
`.msixbundle` does not register it. Verify retained account, original history and
files during that first migration; subsequent updates must pass the normal
in-app OLD-to-NEW acceptance flow.

Only after these requirements pass may the immutable, signed Windows artifacts
be published and verified, followed by the Windows stable pointer and its public
read-back. No installer, release claim or online update pointer has been changed
during this preflight. The Mac stable feed returned HTTP 200 and is out of scope.

The historical GitHub artifact used by the migration harness now returns HTTP
404. Staging may fall back to the same architecture's official v0.1.5 ZIP only
on artifact HTTP 404/410 or otherwise-valid expired metadata. The fixed release
commit, byte count, SHA-256, archive safety and desktop/runtime stamp checks still
apply; authorization, transport and integrity failures do not authorize fallback.
This repairs an acceptance input, not the product's update lifecycle.

Local macOS verification used Node `24.13.0` and Python `3.11.15`: 33 released-ZIP
contracts, 84 Electron/updater contracts and 84 Python candidate/App Installer
contracts passed; three Windows-only Python tests were skipped. The ten new
fallback cases fail against the base implementation and pass with the fix.
`scripts/check` passed all 22 checks. These results do not replace locked-toolchain
or native Windows acceptance on the final signed artifact.

## Historical status — 2026-11-17

Status as of 2026-11-17: public run `43885861128` completed with failed x64 and
ARM64 native lifecycle jobs. Released-ZIP migration and descriptor-404 recovery
passed on both hosts, but automatic NEW activation timed out; no complete native
lifecycle has been accepted. The user has authorized source integration into
`main`; installer, release, feed and website publication remain prohibited.
Production signing and ordinary production trust remain deferred to release
preparation. Source integration does not waive any native acceptance gate.

## Scope

- Windows 10 22H2 (19045) and Windows 11; x64 and ARM64 candidates.
- Existing MSIX/App Installer lifecycle, execution aliases and Copilot registration.
- First installation from the released ZIP retains the original Aino data root.
- Subsequent in-app updates retain encrypted authentication, original chat rows,
  Bot profiles, model configuration and user files.
- Preparation failure leaves OLD usable; OS cancellation permits manual OLD
  reopen without re-login; uninstall leaves external user data intact.

The `.appinstaller` entry point registers updates. Installing a bundle alone does
not establish that subscription. Existing ZIP users install the first MSIX
manually. The stable identity and `%APPDATA%\Aino` remain unchanged.

## Latest completed public receipts

The [native run `43885861128`](https://github.com/OneWhitepaper/Aino/actions/runs/43885861128)
tested source `ee3525258c762ac19dc25feb6e29511e6df59d24`. Its Windows contracts job
passed, as did the separate [contracts-only run `43885299701`](https://github.com/OneWhitepaper/Aino/actions/runs/43885299701)
at that same source. Both test-signed native jobs completed with status
`unaccepted`; their curated `receipts.json` files identify these results:

| Gate | x64 | ARM64 |
| --- | --- | --- |
| Actual host | Windows Server 2025, `10.0.26100`, elevated | Windows 11 ARM64, `10.0.26200`, elevated |
| Test-signed OLD/NEW provenance | Passed | Passed |
| Released v0.1.5 ZIP to first MSIX, same data root and written history | Passed | Passed |
| Installed update checker | `AVAILABLE`, exit 2 | `AVAILABLE`, exit 2 |
| Descriptor HTTP 404 preparation failure | Passed; same OLD process remains usable | Passed; same OLD process remains usable |
| Native update trigger/observation | `window-not-bound`; no matching installer window | Confirmation invoked; later `no-confirmation-control`; observed HRESULT `0x800706D9` |
| Automatic NEW package/process/window | Failed: `package-timeout`; no NEW main process | Failed: `package-timeout`; no NEW main process |
| Cancellation, manual OLD reopen, final user-state and full native acceptance receipts | Missing; not accepted | Missing; not accepted |
| Disposable certificate cleanup | Removed | Removed |

The observed ARM64 HRESULT does not by itself establish a production-code root
cause. Successful migration, preparation recovery and contracts do not establish
automatic update, relaunch or remaining lifecycle behavior. The x64 Server host
does not establish Windows 10 22H2 or Windows 11 x64 desktop compatibility;
neither elevated job establishes the standard-user lifecycle or production trust.
All acceptance gates and publication restrictions remain unchanged. No candidate
from these runs may be promoted or published.

The source audit at `0334597e83` also passed 146 Python tests (three Windows-only
tests skipped on Mac), 107 Electron/updater/preview tests, one Windows packaging
configuration contract, three download/history contracts and 12 ZIP/descriptor
tests. These local contracts do not replace the missing native receipts.

## Historical evidence as of 2026-11-16

The following snapshot predates the completed public run above. References to
jobs being in progress describe that earlier snapshot, not current acceptance.

| Check | Result |
| --- | --- |
| Public receipts-only mode and complete acceptance projection (`006d35b6b3`) | 111 Python passed; two native Windows skips on Mac; independent review clean |
| Source-only checker contracts (`f5d12ce3dc`) | 29 Python passed; one native Windows projection probe skipped on Mac |
| Related Electron updater/checker/descriptor contracts (`f5d12ce3dc`) | 72 passed across six files |
| PowerShell navigation/process/localization contracts (`f5d12ce3dc`) | Seven groups passed on Windows PowerShell 5.1, including the offscreen-About contract; native UIA execution remains pending |
| Full desktop renderer, Electron, E2E and builder typecheck; changed-file lint | Passed for `f5d12ce3dc` |
| Repository `scripts/check` and commit hook | All 15 checks and the hook passed for `f5d12ce3dc` |
| Independent review of source-only apply and UIA scrolling | Clean for `f5d12ce3dc`; no Critical/Important findings |
| Latest public Windows contracts (`f5d12ce3dc`, run `43801657955`, job `133083110675`) | SUCCESS: 145 Python (four skips), 74 JS (nine skips), eight extractor, eight SDK, 113 updater/state across 14 files, seven Windows PowerShell 5.1 groups, GUI-environment suite and four descriptor tests passed |
| Latest private x64 signed OLD/NEW pair (`27bbc1d8f2`, run `43783849762`) | Build, signing and verification passed; native job failed later |
| Released v0.1.5 ZIP chat and first-MSIX retained-login migration | Passed on x64 at `27bbc1d8f2`, including original history, natural gateway rotation and all 25 data checks |
| Actual installed PackageManager update query | Raw checker exit 2, `AVAILABLE`, registered loopback source and empty stderr observed on x64 at `27bbc1d8f2` |
| Latest private x64 candidate cleanup | Recorded removed; this does not turn the failed lifecycle into acceptance |
| In-app update and actual automatic NEW workspace | Pending; no complete accepted receipt |
| Preparation failure, OS cancellation/manual OLD reopen and uninstall preservation | Pending native revalidation after `f5d12ce3dc` |
| Windows 11 ARM64 native lifecycle | Public `f5d12ce3dc` job in run `43801657955` in progress; older private `27bbc1d8f2` job also in progress; no accepted receipt |
| x64 runtime host coverage | Windows Server 2025 observed; Windows 11 x64 desktop and Windows 10 19045 desktop remain untested |
| Standard-user native lifecycle | Untested; elevated hosted CI does not establish this claim |
| Production signing and ordinary production trust | Untested and deferred; only test signing is authorized |
| Public standard-runner execution | Run `43801657955` started at frozen `f5d12ce3dc`; contracts succeeded and x64/ARM64 native jobs remain in progress; curated receipts only |

The latest completed x64 native job in
[`43783849762`](https://github.com/OneWhitepaper/Aino-private-validation-20261105/actions/runs/43783849762)
used signed source `27bbc1d8f2de0a28b51f83bb07cd0c787586fea4` on Windows Server
2025. It completed released ZIP chat, first-MSIX installation, retained encrypted
login without another sign-in, original chat-row checks, natural replacement of
the ZIP gateway and all 25 account/Bot/configuration/file preservation checks.
The bounded checker receipt from the actual installed Electron main process
reported `AVAILABLE` with its registered update URI. This confirms the
`PackageManager.FindPackageForUser` correction on that host. Candidate cleanup
recorded removal. These are concrete partial results, not a complete native pass.

The job then exposed two independent failures:

- The recovery fixture hid the descriptor before clicking Update. Apply repeated
  the networked Windows availability check to obtain the registered source and
  reached its 20-second deadline before descriptor preparation could return HTTP
  404. The screenshot shows the checker timeout, not a descriptor-download error.
- The later UIA driver opened Settings/My account, where About was below the
  sidebar viewport. It discarded offscreen controls and never scrolled, so no
  Update button was reached within 300 seconds. That screenshot does not establish
  a second checker timeout or an identity failure.

`f5d12ce3dc` separates fresh authoritative source resolution from networked
availability inside the existing checker: apply uses `--source-only`, retaining
identity, configured-source and URI checks and errors before side effects. The
full availability check still reports unknown honestly. The existing UIA driver
now scrolls the matched About element only within the identified OLD window,
refreshes selection and checks visibility/enabled state before invocation, while
preserving ready/busy Check now priority. Both changes have local red-to-green
contracts and passed independent review with no Critical/Important findings.
Public Windows contracts also passed, including the seven actual Windows
PowerShell 5.1 groups. Those pure contracts do not establish native UIA scrolling;
the x64/ARM64 installed lifecycle jobs remain in progress. The ARM64 job of the
older private `27bbc1d8f2` run also remains in progress on Windows 11 ARM64.

Earlier private executions are historical diagnostics. Runs `43767548248` and
`43775234306` have completed with failures; their older signed pairs are no longer
building and cannot certify the latest fixes. Earlier transport, localized
composer, model-response and external `WindowsApps` interpreter-observation
failures were corrected in the existing harness. Diagnostic run `43777044333`
proved migration and 25 data checks on older source `00e438fc2b`, then failed
update/recovery gates. The later separate Windows contract run `43784313536`
passed the corrected path-escape fixture without changing that signed payload.
Prior full tests-js verification passed 376 tests with five host skips; that was
an earlier contract result, not a native lifecycle result for `f5d12ce3dc`.

Windows Server 2025 SDK pack/unpack at a 19045 manifest floor is not Windows 10
19045 runtime evidence and is not Windows 11 x64 desktop evidence. Actual Windows
11 x64 desktop, Windows 10 22H2 desktop, standard-user execution and production
trust each still need their own host receipts. No candidate has been promoted.

## Public standard-runner receipts-only execution

The public receipts-only implementation and fail-closed 13-gate completeness
projection at `006d35b6b3`, and the native fixes at `f5d12ce3dc`, passed independent
review. The root pushed `f5d12ce3dc` to
`OneWhitepaper/Aino:validation/windows-installer-public/20261116`, starting
[`43801657955`](https://github.com/OneWhitepaper/Aino/actions/runs/43801657955).
Its contracts job `133083110675` completed successfully; x64 and ARM64 native
jobs checked out the source, started setup and remain in progress. Public standard
runner admission was not blocked by the private-repository billing limitation.
The opt-in ref remains frozen at `f5d12ce3dc`; documentation updates use a separate
ref so they do not restart the two package builds.

Native execution on the public `OneWhitepaper/Aino` repository is allowed only
through the explicit `validation/windows-installer-public/**` branch prefix.
Pushing that feature branch starts fresh x64/ARM64 jobs on the standard
`windows-latest` and `windows-11-arm` runners; no default-branch merge is needed.
Normal public branches, pull requests, forks, self-hosted runners and implicit
public execution are rejected. Once GitHub exposes this workflow for dispatch,
the equivalent request is:

```sh
gh workflow run windows-installer-candidate.yml --repo OneWhitepaper/Aino \
  --ref validation/windows-installer-public/<feature> \
  -f public-receipts-only=true -f include-arm64=true
```

The dispatch input alone does not admit `main` or another branch prefix. Public
reuse inputs are rejected: the same existing builder creates a fresh test-signed
OLD/NEW pair in the ephemeral runner workspace, then uses the existing native
acceptance driver and signing-key/trust cleanup. Only `contents: read` and
`actions: read` are granted. There are no production signing secrets, paid larger
runners, release/feed uploads or installer publication.

Public artifacts contain only the generated
`aino-windows-public-receipts/receipts.json`, a typed projection of fixed source,
architecture, package digest/version and native gate/status fields. Candidate
build status, complete native acceptance and cleanup remain separate. The top-level
`status` is `accepted` only when candidate/package provenance, complete native
and supporting migration/automatic-NEW/recovery/state receipts, and successful
certificate cleanup all agree. Otherwise it is `unaccepted`, with fixed boolean
`acceptanceGates` identifying unmet evidence; copied candidate/native `accepted`
claims are downgraded. Missing or invalid receipts never establish acceptance.
Raw logs, screenshots,
account/environment/history payloads, certificates/state, private keys, installers,
ZIPs and the full workspace are never selected for public artifact upload. Raw
diagnostics stay in the ephemeral runner and the masked Actions console. Private
candidate/reuse artifact behavior and origin validation remain unchanged.

The later public run `43885861128` has now completed with failed native jobs, as
recorded above. The standard x64 runner is Windows Server 2025; the ARM64 runner
is Windows 11 ARM64. Neither establishes Windows 11 x64 desktop, Windows 10
19045 desktop, standard-user or production-trust acceptance.

## Remaining native receipts

The required end-to-end receipt is `proof/acceptance.json` with status `accepted`.
It must be accompanied by the original ZIP provenance and history receipt,
first-MSIX migration, Start entry, actual automatically relaunched NEW PID/window
and workspace, recovery scenarios, uninstall preservation and certificate cleanup.
A later driver-owned launch cannot replace automatic NEW observation.

Retain separate actual OS receipts for Windows 11 x64 desktop and Windows 10
22H2 desktop, and a standard-user lifecycle receipt. A 19045 manifest or Server
SDK run cannot establish those desktop runtime claims. Production-signed
installation and update without disposable test trust remain a separate,
deferred release-preparation acceptance.

## Windows 10 and standard-user handoff

Use a disposable Windows 10 22H2 desktop VM and a dedicated standard user. Record
the actual OS caption, build (`10.0.19045`), desktop product type, architecture,
App Installer version and user token. Use only synthetic account data. Do not
set CI admission variables to run CI-only scripts on an ordinary machine.

1. Obtain the exact private OLD/NEW pair containing the corrected source, its
   public certificate and source/hash receipts. Verify package identity,
   architecture, signer and validity. Candidate certificates expire after two
   days; rebuild expired candidates rather than changing the clock or trust checks.
2. An administrator may preinstall only that public certificate in
   `LocalMachine\\TrustedPeople`, retaining its thumbprint for cleanup. Sign out
   of the administrator. Installation, app execution, update and uninstall must
   then run under the standard user without elevation.
3. Use the existing descriptor writer and loopback feed helper to serve OLD
   through one `.appinstaller` URI. Use the isolated account/inference fixtures;
   keep the app's normal `%APPDATA%\\Aino` resolution within this dedicated user.
4. In released v0.1.5 ZIP, create a unique ordinary chat, Bot and model selection.
   Save the actual account home and durable message IDs. Close normally, leaving
   the gateway to its ordinary lifecycle. Install OLD through `.appinstaller` and
   launch from Start. Verify retained encrypted login, original data and natural
   old-gateway replacement.
5. Publish NEW at the same local descriptor URI. Trigger the update from Settings
   and observe package replacement and automatic app restart. Record OLD/NEW
   PID and birth time; inspect the actual automatic NEW before any manual launch.
   Verify account, home, history, model and a new completed chat turn.
6. From separate OLD VM snapshots, test descriptor HTTP 404 and an observed Aino
   App Installer cancellation. A preparation failure must leave the same window
   usable. A cancelled install must permit manual OLD reopen with retained login
   and data. Missing cancellation UI is unmet coverage.
7. Uninstall and verify package/Start registration removal with external data
   retained; reinstall and inspect that data. Save per-stage screenshots,
   package/source/hash, account-home and synthetic-history receipts, marking
   failed or untested steps explicitly.
8. Remove only this test's package and disposable data. An administrator removes
   only the recorded temporary certificate thumbprint. This establishes a
   pretrusted standard-user lifecycle, not production signing trust. Production
   installation without manually added trust requires its own acceptance.

### Existing helper commands for the manual handoff

The complete candidate/reaccept entry points, native driver and GUI environment
publisher require an elevated disposable Actions runner. They cannot certify a
local standard-user session. Do not fabricate `GITHUB_ACTIONS`, `RUNNER_*` or
`AINO_PRIVATE_*` to run them. The recipe below reuses their input, certificate,
feed and fixture helpers; it remains a manual acceptance awaiting a host and does
not generate the driver's automatic `proof/acceptance.json`.

Run tool commands from the repository root using the locked PM Python/Node;
prepare isolated, process-local `HERMES_HOME`/`HERMES_RUNTIME_DIR` and activate as
in the [developer workflow](../../../website/docs/reference/package-management.md#developer-workflow),
then run `just js-install-tests`. Ensure `openssl` is on PATH. Never persist those
tool-shell data-home overrides or launch Aino from the tool shell. Replace all
placeholders below, use a new absolute work directory, and record
`git rev-parse HEAD` as the harness revision separately from the baked source.

```powershell
$ErrorActionPreference = 'Stop'
$Repo = (Get-Location).Path
$Python = (Get-Command python.exe).Source
$Work = '<new-absolute-work-directory>'
$Repository = '<owner/private-repository>'
$Source = '<full-40-character-candidate-source-commit>'
$Arch = 'x64' # Match the actual host and candidate; use arm64 on ARM64.
$RunId = '<completed-origin-run-id>'
$ArtifactId = '<exact-candidate-artifact-id>'
New-Item -ItemType Directory -Path $Work | Out-Null
$Proof = Join-Path $Work 'proof'
New-Item -ItemType Directory -Path $Proof | Out-Null
gh repo view $Repository --json isPrivate,nameWithOwner |
    Set-Content -Encoding UTF8 "$Work\origin-repository.json"
if ($LASTEXITCODE -ne 0) { throw 'Private repository lookup failed' }
$facts = Get-Content -Raw "$Work\origin-repository.json" | ConvertFrom-Json
if (-not $facts.isPrivate -or $facts.nameWithOwner -cne $Repository) { throw 'Exact private repository required' }
gh api "repos/$Repository/actions/runs/$RunId" | Set-Content -Encoding UTF8 "$Work\origin-run.json"
if ($LASTEXITCODE -ne 0) { throw 'Origin run lookup failed' }
gh api "repos/$Repository/actions/artifacts/$ArtifactId" | Set-Content -Encoding UTF8 "$Work\origin-artifact.json"
if ($LASTEXITCODE -ne 0) { throw 'Artifact lookup failed' }
@'
import json, os, sys
from pathlib import Path
from scripts.ci.windows_candidate_reuse import validate_origin, relocate_manifest
from scripts.ci.windows_candidate_reaccept import download_archive, extract_inputs
work, repository, source, arch, run_id, artifact_id = sys.argv[1:]
work = Path(work)
artifact = json.loads((work / "origin-artifact.json").read_text(encoding="utf-8-sig"))
run = json.loads((work / "origin-run.json").read_text(encoding="utf-8-sig"))
origin = validate_origin(artifact, run, source, arch, int(run_id), int(artifact_id))
(work / "artifact-origin.json").write_text(json.dumps(origin, indent=2) + "\n", encoding="utf-8")
archive, inputs = work / "candidate.zip", work / "inputs"
download_archive(repository, int(artifact_id), artifact["digest"], artifact["size_in_bytes"], archive, dict(os.environ))
inputs.mkdir()
extract_inputs(archive, inputs)
relocate_manifest(inputs, source, arch)
archive.unlink()
'@ | & $Python - $Work $Repository $Source $Arch $RunId $ArtifactId
if ($LASTEXITCODE -ne 0) { throw 'Candidate origin, archive or input verification failed' }
$Inputs = Join-Path $Work 'inputs'
$m = Get-Content -Raw "$Inputs\reuse-inputs.json" | ConvertFrom-Json
```

Use an authenticated `gh` session with access to the exact private repository;
keep tokens out of commands and evidence. These existing functions bind the
completed origin workflow, source, architecture, artifact ID/name, expiry,
archive digest/size and package SHA-256 values. Extraction admits only these
five original files: `old.msixbundle`, `new.msixbundle`, `candidate-inputs.json`,
`candidate-public.cer`, `candidate-receipt.json`. Keep them unchanged under
`$Work\inputs`; `reuse-inputs.json` is a separate derived manifest with relocated
absolute paths. OLD/NEW must preserve identity/publisher/application ID and
increase native version. A failed but completed origin can supply packages;
its artifact is not a passing lifecycle receipt. Rebuild expired two-day
certificates instead of changing the clock or checks.

In a separate administrator shell at the same checkout, set the same explicit
`$Python` and `$Work`, then use the existing public-certificate helper:

```powershell
@'
import os, sys
from pathlib import Path
from scripts.ci.windows_candidate_reaccept import trust_candidate
print(trust_candidate(Path(sys.argv[1]) / "inputs", dict(os.environ)))
'@ | & $Python - $Work
if ($LASTEXITCODE -ne 0) { throw 'Candidate public certificate trust failed' }
```

It rejects private-key input, expired/not-yet-valid certificates, foreign
subjects/signers and preexisting trust, verifies both signatures after importing
only into `LocalMachine\TrustedPeople`, and writes the owned thumbprint to
`$Work\trust-state.json`. Sign out of the administrator; use only the standard
user for the lifecycle. In its tool shell retain these host/token facts and
confirm a non-administrator token, desktop `ProductType=1` and actual
`10.0.19045.*` for the Win10 claim (record Windows 11 separately):

```powershell
Get-CimInstance Win32_OperatingSystem | Select-Object Caption,Version,BuildNumber,ProductType,OSArchitecture |
    ConvertTo-Json | Set-Content -Encoding UTF8 "$Proof\host.json"
Get-CimInstance Win32_Processor | Select-Object Name,Architecture |
    ConvertTo-Json | Set-Content -Encoding UTF8 "$Proof\processor.json"
Get-AppxPackage Microsoft.DesktopAppInstaller | Select-Object Name,Version,PackageFullName |
    ConvertTo-Json | Set-Content -Encoding UTF8 "$Proof\app-installer.json"
whoami /all | Set-Content -Encoding UTF8 "$Proof\token.txt"
$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Standard-user token required' }
```

In another PM-activated standard-user console at the same checkout, set the same
`$Work` and keep the existing combined inference/account fixture alive across
ZIP, OLD and automatic NEW. The second script argument is a prior-port
placeholder; the third is the account environment output:

```powershell
node tests/install/e2e-assets/mock-provider.mjs "$Work\mock-url" http://127.0.0.1:0 "$Work\account-env.json"
```

Wait for both files. Back in the first tool shell extract only the uppercase
keys below: the JSON also contains lowercase proxy aliases, which Windows
PowerShell 5.1 cannot decode as distinct keys. Save original User values,
including absent values, then write the fixture values and reuse only the
unguarded environment broadcast function:

```powershell
$fixture = @'
import json, sys
with open(sys.argv[1], encoding="utf-8") as source:
    values = json.load(source)
keys = ("HTTPS_PROXY", "NO_PROXY", "SSL_CERT_FILE", "NODE_USE_ENV_PROXY", "NODE_EXTRA_CA_CERTS")
print(json.dumps({key: values[key] for key in keys}))
'@ | & $Python - "$Work\account-env.json" | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw 'Fixture environment extraction failed' }
$prior = @{}
foreach ($entry in $fixture.PSObject.Properties) {
    $prior[$entry.Name] = [Environment]::GetEnvironmentVariable($entry.Name, 'User')
}
$prior | ConvertTo-Json | Set-Content -Encoding UTF8 "$Proof\prior-user-environment.json"
foreach ($entry in $fixture.PSObject.Properties) {
    [Environment]::SetEnvironmentVariable($entry.Name, [string]$entry.Value, 'User')
}
. .\tests\install\e2e-assets\windows-native-environment.ps1
Send-NativeEnvironmentChange
$UserData = Join-Path $env:APPDATA 'Aino'
$AccountHome = @'
import { resolveDesktopHermesHome } from './apps/desktop/electron/data-paths.mjs'
console.log(resolveDesktopHermesHome({ home: process.env.USERPROFILE, accountWorkspace: {
  userData: process.argv[2], origin: 'https://api.agentera.com.cn', userId: '17'
} }))
'@ | node --input-type=module - $UserData
if ($LASTEXITCODE -ne 0) { throw 'Account home resolution failed' }
$MockUrl = (Get-Content -Raw "$Work\mock-url").Trim()
node tests-js/scripts/mock-provider-config.ts $AccountHome $MockUrl
if ($LASTEXITCODE -ne 0) { throw 'Account mock configuration failed' }
node tests/install/e2e-assets/released-windows-zip.mjs --arch $Arch --out "$Work\released-zip" --python $Python --report "$Proof\released-zip-artifact.json"
if ($LASTEXITCODE -ne 0) { throw 'Released ZIP provenance verification failed' }
```

Keep normal `%APPDATA%\Aino` and the account home returned by the production
resolver. A fresh dedicated user must have no existing Aino state or User
`HERMES_HOME`, `HERMES_DESKTOP_USER_DATA_DIR` or `HERMES_DATA_DIR_SUFFIX` override.
Do not change User `APPDATA`/`LOCALAPPDATA` or import the fixture CA into a store.
Open the verified ZIP executable recorded in `released-zip-artifact.json` from
File Explorer. Sign in with `+8613800138000`, accept the fixture agreement, select
keep signed in, request a code and enter `246810`. Create the unique chat/Bot/model
evidence in checklist step 4 and retain actual account-home/session/message IDs.

A User environment write and broadcast do not prove GUI inheritance. For the
Explorer-launched ZIP, Start-launched OLD and actual automatic NEW, retain the
main-process PID/birth time, the five inherited fixture values and authenticated
fixture request/mock-response witnesses. If that binding cannot be established,
mark the stage untested. A tool-shell launch cannot substitute for Start or
automatic NEW. Keep the fixture console running; use Ctrl+C at the end so it
writes `account-env.json.proof.json`, and retain that proof without tokens.

In a third standard-user tool console at the same checkout, set the same `$Work`
and keep the existing byte-range-capable loopback feed running:

```powershell
node tests/install/e2e-assets/windows-bundled-helpers.mjs serve --feed "$Work\feed" --port-file "$Work\feed-url"
```

After its URL file exists, return to the first shell. These `descriptor` commands
call the existing local XML writer; they do not publish to a release service:

```powershell
$Feed = Join-Path $Work 'feed'
Copy-Item "$Inputs\old.msixbundle","$Inputs\new.msixbundle" -Destination $Feed
$Base = (Get-Content -Raw "$Work\feed-url").Trim()
$Helper = Join-Path $Repo 'tests\install\e2e-assets\windows-bundled-helpers.mjs'
$Shared = Join-Path $Repo 'scripts\msix-shared.mjs'
$env:HERMES_PYTHON = $Python
node $Helper descriptor --feed $Feed --base-url $Base --identity $m.old.identity --publisher $m.old.publisher --version $m.old.version --bundle old.msixbundle --msix-shared $Shared
if ($LASTEXITCODE -ne 0) { throw 'OLD descriptor failed' }
if (Get-AppxPackage -Name $m.old.identity) { throw 'Refusing to replace an existing package' }
Add-AppxPackage -AppInstallerFile "$Feed\update.appinstaller"
# Perform checklist step 4 from the actual Start entry before continuing.
node $Helper descriptor --feed $Feed --base-url $Base --identity $m.new.identity --publisher $m.new.publisher --version $m.new.version --bundle new.msixbundle --msix-shared $Shared
if ($LASTEXITCODE -ne 0) { throw 'NEW descriptor failed' }
```

For each installed stage compare `Get-AppxPackage -Name $m.old.identity`,
`Get-AppxPackageManifest` and `app\resources\install-stamp.json` with the pinned
identity, architecture, application ID, version, tag and source. Retain the
matching `Get-StartApps` entry. Observe automatic NEW before any manual launch.
For the separate preparation-failure snapshot, first let Settings report NEW
available, then move `update.appinstaller` to `update.appinstaller.recovery-held`
before clicking update. Require the apply preparation's real descriptor HTTP
404, the same usable OLD process/window, no pending relaunch marker and another
completed chat. Restore the descriptor in every outcome. A 404 before the
availability check does not test this gate. Cancellation requires an observed
Aino-bound App Installer window; missing UI is unmet coverage. Uninstall only
the exact current-user package returned by `Get-AppxPackage -Name
$m.old.identity`, then verify external data survives uninstall/reinstall.

Save `proof/manual-acceptance.json` separately from automatic driver receipts.
Use `passed`, `failed` or `untested` per stage and retain screenshots, native
package/stamp facts, process birth times, account-home/history rows, gateway
owner replacement, fixture requests and cleanup receipts. This template starts
pending; it is not a passing receipt:

```json
{
  "kind": "manual-windows-native-lifecycle", "status": "pending",
  "harnessCommit": "<full SHA>", "testedSourceCommit": "<full SHA>",
  "artifactOrigin": "../artifact-origin.json", "candidateInputs": "../inputs/candidate-inputs.json",
  "host": "host.json", "processor": "processor.json", "appInstaller": "app-installer.json", "token": "token.txt", "isElevated": false,
  "trust": { "mode": "pretrusted-test-certificate", "receipt": "../trust-state.json" },
  "fixtureBinding": { "zip": "untested", "oldStart": "untested", "automaticNew": "untested", "evidence": [] },
  "releasedZip": { "status": "untested", "artifact": "released-zip-artifact.json", "accountHome": "", "sessionIds": [], "messageIds": [] },
  "migration": { "status": "untested", "gatewayOwners": [], "evidence": [] },
  "update": { "status": "untested", "oldPid": null, "oldBirthTime": null, "newPid": null, "newBirthTime": null, "automaticNewObservedBeforeManualLaunch": false, "evidence": [] },
  "preparation404": { "status": "untested", "sameOldProcess": false, "evidence": [] },
  "cancelManualReopen": { "status": "untested", "installerObserved": false, "evidence": [] },
  "uninstallReinstall": { "status": "untested", "dataRetained": false, "evidence": [] },
  "cleanup": { "userEnvironmentRestored": false, "ownedPackageAndDataRemoved": false, "testCertificateRemoved": false },
  "productionTrustTested": false
}
```

On success or failure, restore the exact saved User values and broadcast again;
stop the two owned consoles and remove only this test's package and dedicated
user data after retaining evidence:

```powershell
$prior = Get-Content -Raw "$Proof\prior-user-environment.json" | ConvertFrom-Json
foreach ($entry in $prior.PSObject.Properties) {
    [Environment]::SetEnvironmentVariable($entry.Name, $entry.Value, 'User')
}
Send-NativeEnvironmentChange
```

Finally, in the separate administrator shell at the same checkout, use the
existing cleanup to remove only the certificate owned by `trust-state.json`:

```powershell
@'
import os, sys
from pathlib import Path
from scripts.ci.windows_candidate_reaccept import cleanup_trust
cleanup_trust(Path(sys.argv[1]), dict(os.environ))
'@ | & $Python - $Work
if ($LASTEXITCODE -ne 0) { throw 'Owned candidate trust cleanup failed' }
```

This handoff establishes only a pretrusted standard-user lifecycle. Production
installation/update without manually added trust needs separate acceptance.

The account fixture uses the real desktop bridge and encrypted local token store,
but synthetic authentication and mock inference. It does not certify production
SMS, billing or platform-model availability. See [BUILDING.md](../BUILDING.md)
for packaging and update ownership.
