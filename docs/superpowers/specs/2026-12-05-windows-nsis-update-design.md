# Windows x64 NSIS installation and online updates

Date: 2026-12-05 (Asia/Shanghai)

Status: design draft for user review; implementation and publication have not started.

## Goal and approved direction

The user selected a conventional Windows x64 EXE/NSIS installer with in-app
updates, without purchasing or configuring a Windows code-signing certificate.
This is a new installation shape, not permission to disable the existing MSIX,
Microsoft Store or macOS release checks.

The experience is: install the EXE once, then use Settings → About to check for
an update, download it and explicitly restart to install. No account, model,
Work/Code history, project or billing behavior changes are in scope.

## Constraints

- Ship Windows x64 only. Do not rebuild, replace or move any Mac asset/feed.
- Preserve MSIX and Store packaging, signature requirements and update behavior.
- Reuse PM payload preparation, electron-builder, electron-updater, existing
  update IPC/progress and packaged backend teardown/recovery. Do not build a
  second downloader, installer manager or updater service.
- Preserve the existing Aino user-data resolution and account isolation. Neither
  installation nor uninstallation may implicitly delete or import user history.
- Keep the three pre-existing working-tree modifications separate from this
  implementation; do not overwrite or discard them.
- Windows may display unknown-publisher/SmartScreen warnings or block execution
  under machine policy. Do not change system security settings or promise that
  application-level update signatures remove these warnings.

## Alternatives considered

1. **Keep MSIX:** least product change, but ordinary public installation requires
   an appropriate trusted code-signing identity. Not the user's selected route.
2. **NSIS plus HTTPS and hashes alone:** simpler, but an altered feed could
   authorize an altered executable. Not the selected security design.
3. **NSIS plus authenticated update metadata:** recommended. Retain the standard
   updater and add a narrow publisher-authentication boundary using a self-owned
   release key. This key is not a CA certificate and does not need to be bought.

## Installer and runtime selection

Add an explicit NSIS package-format choice throughout the existing prepared
build request, fingerprint, packaged stamp and builder arguments. Default
Windows/MSIX, ZIP/external and commit-build/external behavior remains unchanged.
Do not introduce another behavior-setting environment variable.

The x64 NSIS installer is per-user by default, uses a stable app ID and installer
identity, and retains user data on uninstall. Release NSIS stamps declare the
existing `electron-updater` mechanism plus an unambiguous package-format
discriminator. Main-process dispatch creates a Windows NSIS strategy for that
shape; the current Mac strategy remains the Mac implementation only.

Use the actual bundled payload for a size/packaging feasibility check before
extending production release orchestration. Historical x64 ZIP size is about
2.61 GB; a small sample EXE does not prove the real installer works. If an offline
NSIS EXE cannot contain/extract the final payload reliably, stop and present an
explicit NSIS-web or payload-size proposal rather than silently changing the
installation model or publishing a truncated installer.

## Update authentication and lifecycle

Embed an Ed25519 public key in the client. Keep the matching private release key
outside the repository and public artifacts, under protected publishing access.
Test candidates use a disposable, separate key and never become production
assets by changing an eligibility flag.

Authenticate bounded metadata bytes before trusting a download target. The
authenticated metadata binds the repository, source/claim identity, version,
Windows/x64/NSIS format, immutable package URL, length, SHA-256/SHA-512, update
feed digest and accepted-candidate receipt. Reject unknown keys, malformed or
expired metadata, wrong identity/scope and downgrades/replayed older targets.
Do not accept a replacement trusted public key fetched from the same feed.
Document key backup and a future client-distributed rotation path.

First evaluate native manifest-signing support before implementation: the
repository currently locks electron-updater 6.8.10 and builder 27.0.0-alpha.6,
which do not expose the complete newer Ed25519 workflow described by current
upstream documentation. Do not assume newer documentation describes those
locked versions. Prefer a tested upstream-supported implementation if its
dependency update is compatible; otherwise use the existing custom-provider
extension point to pass only verified metadata to `NsisUpdater`. No arbitrary
dependency upgrade or Mac behavior change is part of this design approval.

Keep automatic download and installation-on-quit disabled. An explicit apply
rechecks a fresh, authenticated target, then lets electron-updater own transport,
cache and progress. Verify the returned file's type, length and pinned digest
even on cache hits, and confirm the same target immediately before installation.
Only then stop the owning backend and request installation/relaunch through the
existing packaged handoff. A preparation failure leaves the current app usable;
handoff failure attempts the existing backend recovery and reports its outcome.
Do not promise rollback for a partially failed native installation without
Windows evidence.

Do not globally disable Authenticode verification or ASAR integrity. The NSIS
shape honestly records its lack of Authenticode; its update authorization is the
authenticated metadata and final-byte check, not a fabricated Publisher or a
test certificate installed into users' trust stores. First-install authenticity
is still limited by the absence of Windows code signing and the distribution
channel; update signing does not retroactively solve that bootstrap limitation.

## Build, acceptance and publication

Extend the existing release system with an opt-in `windows-nsis-x64` lane and
`win32-nsis-x64` handoff/acceptance receipt. It must not become enabled by default
for stable, canary or commit builds. Initially do not mix MSIX and NSIS within
one claim. Keep the old unsigned-ZIP candidate non-publishable.

Carry the format discriminator through artifact recording, candidate manifest,
acceptance and final receipt. Retain claim-bound source SHA, real application
version, build stamps, immutable upload digests and native installed evidence.
The signed update metadata is produced only for an accepted, receipt-bound
candidate, never arbitrary caller-supplied JSON.

Proposed mutable update scope:

```text
releases/win32/nsis/x64/stable/
```

Immutable EXE/blockmap files remain bound to their release-attempt archive.
Publish and verify those bytes before the authenticated Windows update pointer;
read the pointer back publicly. Scope restrictions also apply to retry and
recovery, not just the first workflow invocation. Never call the old combined
Mac/MSIX promotion for this NSIS-only release.

Resolve the next unused Aino release version from actual published state and
freeze the final source commit before building. Do not move `v0.1.6`, replace its
Mac assets or attribute new Windows source to its old Mac source commit. Public
release notes must identify the Windows-only scope and manual initial migration.

## Migration

Existing v0.1.5 portable ZIPs are `external` installs and cannot acquire a new
updater from a server-side feed change. Users save work, exit that app and run
the NSIS installer once. The new client must resolve the same original data and
account homes; test continuing original Work and Code conversations after a
restart. Do not run the old ZIP and new installer concurrently during migration.

The first production NSIS release establishes the future update path; acceptance
must already demonstrate OLD-to-NEW NSIS updating using isolated candidate
versions. A later real NSIS release then uses the established path.

## Acceptance gates

- Red/green contracts for package selection, stamps, prepared tools/fingerprints,
  platform dispatch and the existing Mac/MSIX/ZIP behavior.
- Manifest tamper, unknown key, wrong source/scope, expiry, downgrade, changed
  check/apply target, bad length/hash and corrupted-cache rejection.
- Release-lane admission, exact selected write scope, receipt provenance,
  immutable upload, public read-back and idempotent retry tests.
- Final-size installer and payload validation on Windows x64, including actual
  installation rather than pack/unpack metadata alone.
- Windows 10 22H2 and Windows 11 x64 standard-user installation, OLD-to-NEW
  in-app update, automatic NEW activation, effective version and original data.
- Network/404, insufficient disk, corrupt download, cancellation, installer
  failure and uninstall data-preservation evidence; do not turn missing coverage
  into a passing receipt.
- Re-run Mac updater contracts without changing its published feed or artifacts.

Python tests use `scripts/run_tests.sh` with isolated Hermes homes. Real Windows
host results remain separate from macOS unit/contract checks. No installer or
feed is published merely because the local tests pass.

## Delivery order

1. Confirm this design, especially first-install warnings/manual migration and
   authenticated update metadata.
2. Write the implementation plan; prove full-payload NSIS feasibility first.
3. Implement package selection, authenticated Windows updater and release-lane
   integration in independently tested changes.
4. Obtain Windows host acceptance; report unavailable host coverage explicitly.
5. Publish immutable Windows artifacts and then the Windows-only update pointer,
   only after all release gates pass.
