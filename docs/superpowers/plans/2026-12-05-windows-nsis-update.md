# Windows x64 NSIS Update Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans and scoped parallel workers. Follow tasks in dependency order; verify each change before publication.

**Goal:** Install the complete Aino desktop through a Windows x64 NSIS EXE and update it in-app without a commercial code-signing certificate.

**Architecture:** Extend the existing prepared desktop builder and packaged updater. Bind a Windows-only release to authenticated Ed25519 metadata and reuse electron-updater's NSIS downloader/installer. Keep MSIX and Mac behavior separate.

**Tech Stack:** Python 3.11+, TypeScript, Node crypto, electron-builder 27.0.0-alpha.6, electron-updater 6.8.10, NSIS, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-05-windows-nsis-update-design.md`

## Global Constraints

- Windows x64 only. Do not modify published Mac assets or feeds.
- Preserve default MSIX/Store, ZIP/external and commit-build/external behavior.
- Reuse existing PM preparation, update IPC, electron-updater and packaged backend handoff.
- No global signature/ASAR-integrity disable, no test-certificate distribution to users.
- Self-owned Ed25519 release key; private material never enters git, logs or public artifacts.
- Keep accounts/history/model/project files; no implicit user-data deletion.
- Real Windows acceptance is distinct from local macOS contracts.
- Preserve the three existing uncommitted preflight/fallback files.

### Task 1: Explicit NSIS packaging through the prepared builder

**Files:** `scripts/bundles/desktop.py`, `desktop_prepare.py`, `desktop_inputs.py`; `apps/desktop/scripts/{prepare-packaging-tools,prepared-packaging,run-electron-builder,write-build-stamp,before-build}.mjs`; `electron-builder.config.cjs`; corresponding existing tests.

**Interfaces:** Add `BuildRequest.windows_nsis: bool = False`, CLI `--windows-nsis`, `buildStampPayload(..., {windowsNsis:true})`; stamp `windowsInstaller: 'nsis'`. Accept only bundled `win32-x64`, no ZIP/channel/Store mixture. Release NSIS uses `electron-updater`; commit builds remain external. Builder target is explicitly `nsis`; prepared fingerprints include selected NSIS tools.

- [ ] Add behavior tests for request round-trip, changed fingerprint, forbidden combinations, correct target/stamp, unchanged existing paths; run red.
- [ ] Implement explicit selection, prepare/copy NSIS compiler/resources and verify their supplier digests through existing toolsets; skip MSIX manifest/publisher/version work for NSIS only.
- [ ] Configure per-user NSIS, stable installer identity, `deleteAppDataOnUninstall:false`, EXE/blockmap names including `nsis`; preserve other targets.
- [ ] Run focused prepared/build/stamp/config contracts and native Windows build using full payload. Reject truncated or unusable final-size artifacts.

### Task 2: Authenticated NSIS metadata protocol

**Files:** new `apps/desktop/electron/updater/nsis-protocol.ts`, colocated tests; shared public-key data; publisher tool next to existing release scripts.

**Interfaces:** `verifyNsisManifest(body, {keys, publicBase, appId, now}) → NsisManifest`. Envelope `{schema:1,keyId,payload,signature}` carries base64 exact UTF-8 payload and Ed25519 signature over a domain-prefixed payload. Payload binds repository, appId, version, source SHA, claim tag/object, acceptance digest, issued/expiry times and immutable x64 EXE length/SHA256/SHA512 URL.

- [ ] Generate disposable fixture keys; reject tamper, wrong key/scope/origin, invalid lengths/hashes/timestamps and noncanonical bytes/unknown fields; prove red.
- [ ] Implement bounded parsing/verification; no private material embedded; enforce current/new version comparison at strategy boundary.
- [ ] Verify all failure cases and cache-file digest behavior with real crypto and local temp files.

### Task 3: Windows packaged updater and main integration

**Files:** new `nsis-provider.ts`, `nsis.ts`, `nsis-client.ts` and tests under `electron/updater`; minimal `electron/main.ts` and `install-stamp.ts` changes.

**Interfaces:** Windows-only `createNsisStrategy(deps)` uses `new electronUpdater.NsisUpdater`, a supported custom `Provider` that returns only verified manifest-derived info, and `applyPackagedHandoff`. Dependencies include existing progress, teardown/restore, version and trusted key/base/app identity.

- [ ] Test check/no-update, invalid metadata, unavailable network, concurrent apply and error recovery with the real strategy and injected transport/updater.
- [ ] Keep autoDownload/install-on-quit off, downgrade/web-installer off. A fresh apply check determines one authenticated target.
- [ ] After download (including cache), require exactly one regular `.exe` with signed length and hashes; reverify target/expiry before stopping backend. Install only after verification, recover on handoff error.
- [ ] Route Windows NSIS by immutable stamp; retain current Mac, MSIX and external branches. Run typecheck and regression suites.

### Task 4: NSIS-only candidate/release provenance

**Files:** existing `scripts/releases/{lanes,handoff,stable,sequencer}.py`, `scripts/bundles/release_artifacts.py`, stable/bundled workflows; scoped NSIS helper modules if extraction is required; existing release tests.

**Interfaces:** opt-in `windows-nsis-x64` lane; `win32-nsis-x64` receipt; explicit package format discriminant. Mutable namespace `releases/win32/nsis/x64/stable/`; current shared Mac/MSIX channel and canary defaults remain unchanged.

- [ ] Test claim admission, no implicit enablement, MSIX+NSIS conflict, wrong source/format/digests/missing acceptance refusal and only-Windows write scope.
- [ ] Carry format/source/version through preparation, handoff, acceptance and final receipt. Record real unsigned Authenticode state; never promote unsigned ZIP candidates.
- [ ] Sign only fully accepted receipt-bound metadata using protected key input. Publish immutable bytes first and verify before signed pointer; enforce same scope on retries/recovery.
- [ ] Run focused release contracts and workflow validation.

### Task 5: Native Windows install and upgrade acceptance

**Files:** existing install/candidate workflows/harness, isolated NSIS fixture helpers and tests, acceptance docs.

- [ ] Build isolated OLD/NEW complete candidate packages using a disposable update key.
- [ ] Verify first install, original ZIP history/account migration, standard-user OLD→NEW in-app update, actual automatic NEW PID/version and continuing Work/Code turns.
- [ ] Exercise 404/bad download/cancel/failure recovery/uninstall preservation; cleanup only disposable candidate data and packages.
- [ ] Retain safe provenance and outcome receipts. Mark missing Windows10/11 desktop or standard-user coverage explicitly; do not fabricate acceptance.

### Task 6: Publish requested Windows release

- [ ] Resolve actual latest stable version, choose next unused version, freeze reviewed source; never move historic v0.1.6/Mac provenance.
- [ ] Provision production Ed25519 key securely; embed public key in final client; protect signing access.
- [ ] Rebuild exact reviewed final payload, collect required native receipts, publish only accepted Windows assets and metadata, then read back Windows feed.
- [ ] Update Windows download entry/release notes and verify Mac pointers unchanged. Report exact files, hashes, version and old-ZIP one-time manual migration.

## Progress

- Design approved by user: 2026-12-05, “开始”.
- Previous preflight/fallback changes remain uncommitted and preserved.
- Prepared NSIS packaging and authenticated updater implementation completed; focused local contracts and typecheck pass. Runtime and packaging implementation reviews passed.
- The target-change and final-expiry timing regressions were reproduced red and fixed; persisted malformed update history is rejected. Real locked electron-updater provider/cache/install paths and the Python-signer-to-TypeScript-verifier wire format have dedicated tests.
- Current local regression evidence: 414 Python tests pass (three host-specific skips); 86 Electron/packaging tests pass (one host-specific skip) before the additional passing cross-language test; 33 released-ZIP Node contracts pass; all 22 scripts/check gates pass.
- Review found two release isolation issues requiring correction before the first push: signer release-line containment and shared sequencer treatment of dedicated NSIS claims.
- User has no Windows 10/11 fixture and explicitly requested build plus automated verification first. A read-only full-payload hosted Windows build/install/smoke workflow is ready; its candidate-only receipt cannot authorize publication.
- Native Windows results, OLD-to-NEW automatic activation and production publication are still outstanding. No production Mac or Windows feed was changed.
