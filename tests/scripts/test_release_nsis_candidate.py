"""Commit-only NSIS feasibility binds every installed byte without minting acceptance."""
from __future__ import annotations

import json
from pathlib import Path
import struct
import subprocess

import pytest


SHA = "a" * 40


def _event():
    return {"repository": {"full_name": "OneWhitepaper/Aino", "private": False}}


def _env(tmp_path):
    return {"GITHUB_ACTIONS": "true", "GITHUB_EVENT_NAME": "workflow_dispatch",
            "GITHUB_REPOSITORY": "OneWhitepaper/Aino", "GITHUB_SHA": SHA,
            "GITHUB_REF": "refs/heads/codex/windows-x64-release-20261205",
            "RUNNER_ENVIRONMENT": "github-hosted", "RUNNER_OS": "Windows", "RUNNER_TEMP": str(tmp_path)}


def _image(root: Path):
    root.mkdir()
    exe = bytearray(72)
    exe[:2] = b"MZ"
    struct.pack_into("<I", exe, 60, 64)
    exe[64:70] = b"PE\0\0\x64\x86"
    (root / "hermes-aaaaaaa.exe").write_bytes(exe)
    resources = root / "resources"
    payload = resources / "agent-payload"
    (payload / "app").mkdir(parents=True)
    (payload / "bin").mkdir()
    (payload / "tools").mkdir()
    (payload / "venv/Lib/site-packages").mkdir(parents=True)
    (resources / "app.asar").write_bytes(b"compiled electron app")
    (payload / "tools/python.exe").write_bytes(exe)
    (payload / "bin/hermes.exe").write_bytes(exe)
    runtime = {"repoDir": "app", "toolsDir": "tools", "storePython": "tools/python.exe",
               "sitePackages": "venv/Lib/site-packages", "commands": {"hermes": "bin/hermes.exe"}}
    stamp = {"schemaVersion": 1, "commit": SHA, "source": "commit-build", "branch": None,
             "tag": None, "dirty": False, "payload": "bundled", "distribution": "desktop-app",
             "windowsInstaller": "nsis", "updateMechanism": "external", "displayVersion": "1.2.3", "runtime": runtime}
    for file in (resources / "install-stamp.json", payload / "app/install-stamp.json"):
        file.write_text(json.dumps(stamp), encoding="utf-8")
    (payload / "manifest.json").write_text(json.dumps({"schema": 1, "target": "win32-x64", "ref": SHA,
                                                      "runtime": runtime}), encoding="utf-8")
    return {"windowsExecutableName": "hermes-aaaaaaa", "displayName": "Aino Agent aaaaaaa",
            "appId": "com.ablankpaper.aino-bundled-aaaaaaa"}


def test_candidate_admission_is_public_hosted_feature_branch_and_exact_source(tmp_path):
    from scripts.releases import nsis_candidate as candidate

    env = _env(tmp_path)
    assert candidate.admit(env, _event()) == SHA
    assert candidate.admit({**env, "GITHUB_EVENT_NAME": "push"}, _event()) == SHA
    for changes in ({"GITHUB_SHA": "a" * 7}, {"GITHUB_EVENT_NAME": "pull_request"},
                    {"GITHUB_REF": "refs/heads/main"}, {"RUNNER_ENVIRONMENT": "self-hosted"},
                    {"RUNNER_OS": "Linux"}, {"GITHUB_REPOSITORY": "foreign/Aino"}):
        with pytest.raises(ValueError):
            candidate.admit({**env, **changes}, _event())


def test_full_image_verification_refuses_missing_or_changed_installed_payload(tmp_path):
    import shutil
    from scripts.releases import nsis_candidate as candidate

    image = tmp_path / "image"
    identity = _image(image)
    expected = candidate.inspect_image(image, SHA, identity)
    installed = tmp_path / "installed"
    shutil.copytree(image, installed)
    (installed / "Uninstall hermes-aaaaaaa.exe").write_bytes(b"uninstaller")
    marker = installed / "resources/package-type"
    marker.write_bytes(b"nsis")
    proof = candidate.verify_installed(image, installed, SHA, identity)
    assert proof["payloadVerified"] is True
    assert proof["image"]["sha256"] == expected["image"]["sha256"]
    marker.write_bytes(b"nsis-web")
    with pytest.raises(ValueError, match="package-type"):
        candidate.verify_installed(image, installed, SHA, identity)
    marker.unlink()
    with pytest.raises(ValueError, match="package-type"):
        candidate.verify_installed(image, installed, SHA, identity)
    marker.write_bytes(b"nsis")
    target = installed / "resources/agent-payload/tools/python.exe"
    target.write_bytes(b"truncated")
    with pytest.raises(ValueError, match="installed bytes"):
        candidate.verify_installed(image, installed, SHA, identity)
    target.unlink()
    with pytest.raises(ValueError, match="installed bytes"):
        candidate.verify_installed(image, installed, SHA, identity)


def test_nsis_candidate_rejects_updater_stamp_foreign_target_and_path_escape(tmp_path):
    from scripts.releases import nsis_candidate as candidate

    root = tmp_path / "image"
    identity = _image(root)
    stamp_path = root / "resources/install-stamp.json"
    stamp = json.loads(stamp_path.read_text(encoding="utf-8-sig"))
    for changes in ({"updateMechanism": "electron-updater"}, {"commit": "b" * 40}, {"dirty": True},
                    {"windowsInstaller": "msix"}, {"tag": "v1.2.3"}):
        stamp_path.write_text(json.dumps({**stamp, **changes}), encoding="utf-8")
        with pytest.raises(ValueError, match="stamp"):
            candidate.inspect_image(root, SHA, identity)
    stamp_path.write_text(json.dumps(stamp), encoding="utf-8")
    manifest_path = root / "resources/agent-payload/manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8-sig"))
    manifest_path.write_text(json.dumps({**manifest, "target": "win32-arm64"}), encoding="utf-8")
    with pytest.raises(ValueError, match="payload"):
        candidate.inspect_image(root, SHA, identity)
    manifest_path.write_text(json.dumps(manifest), encoding="utf-8")
    escaped = {**stamp, "runtime": {**stamp["runtime"], "storePython": "../../outside.exe"}}
    stamp_path.write_text(json.dumps(escaped), encoding="utf-8")
    with pytest.raises(ValueError):
        candidate.inspect_image(root, SHA, identity)


def test_safe_projection_never_uploads_raw_smoke_data_or_claims_native_acceptance(tmp_path):
    from scripts.releases import nsis_candidate as candidate

    private = tmp_path / "private"
    private.mkdir()
    image = {"files": 8, "bytes": 4096, "sha256": "b" * 64}
    (tmp_path / "public").mkdir()
    (tmp_path / "public/build.json").write_text(json.dumps({"sourceCommit": SHA, "status": "built", "image": image}), encoding="utf-8")
    (private / "installed.json").write_text(json.dumps({"payloadVerified": True, "image": image}), encoding="utf-8")
    (private / "native.json").write_text(json.dumps({"installExitCode": 0, "payloadVerified": True,
        "smokeExitCode": 0, "cleanupExitCode": 0, "installRemoved": True, "secret": "do-not-upload"}), encoding="utf-8")
    (private / "host.json").write_text(json.dumps({"caption": "Microsoft Windows Server 2025 Datacenter",
        "version": "10.0.26100", "productType": 3, "elevated": True, "architecture": "x64"}), encoding="utf-8")
    (private / "desktop-chat-installed.json").write_text(json.dumps({"status": "passed", "phase": "installed",
        "expectedCommit": SHA, "provenanceCommit": SHA, "turnComplete": True, "origin": "bundled",
        "identity": {"commit": SHA}, "tool": {"status": "passed", "name": "write_file"},
        "prompt": "private prompt", "backend": {"command": "token=private"}}), encoding="utf-8")
    summary = candidate.collect(tmp_path, SHA)
    assert summary["status"] == "passed"
    assert summary["candidateOnly"] is True
    assert summary["autoUpdateAccepted"] is False
    assert summary["standardUserAccepted"] is False
    assert summary["windows10Accepted"] is False
    assert summary["windows11Accepted"] is False
    assert summary["host"]["productType"] == 3
    assert summary["nativeToolExecuted"] is True
    assert summary["native"]["installRemoved"] is True
    chat_file = private / "desktop-chat-installed.json"
    chat = json.loads(chat_file.read_text(encoding="utf-8"))
    chat_file.write_text(json.dumps({**chat, "tool": {"status": "failed"}}), encoding="utf-8")
    assert candidate.collect(tmp_path, SHA)["status"] == "failed"
    chat_file.write_text(json.dumps(chat), encoding="utf-8")
    native_file = private / "native.json"
    native = json.loads(native_file.read_text(encoding="utf-8"))
    native_file.write_text(json.dumps({**native, "installRemoved": False}), encoding="utf-8")
    assert candidate.collect(tmp_path, SHA)["status"] == "failed"
    native_file.write_text(json.dumps(native), encoding="utf-8")
    serialized = json.dumps(summary)
    assert "private prompt" not in serialized and "do-not-upload" not in serialized and "token=" not in serialized
    (tmp_path / "public/build.json").unlink()
    assert candidate.collect(tmp_path, SHA)["status"] == "failed"
    (private / "desktop-chat-installed.json").unlink()
    assert candidate.collect(tmp_path, SHA)["status"] == "failed"


def test_build_uses_exact_commit_and_prepared_builder_without_signing_or_publishing(tmp_path, monkeypatch):
    from scripts.releases import nsis_candidate as candidate

    source = tmp_path / "source"
    source.mkdir()
    subprocess.run(["git", "init", str(source)], check=True, capture_output=True)
    (source / "tracked").write_text("source", encoding="utf-8")
    subprocess.run(["git", "add", "."], cwd=source, check=True, capture_output=True)
    subprocess.run(["git", "-c", "user.name=Fixture", "-c", "user.email=test@example.invalid",
                    "-c", "commit.gpgsign=false", "commit", "-m", "fixture"], cwd=source, check=True, capture_output=True)
    commit = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=source, text=True, encoding="utf-8").strip()
    calls = []
    identity = {}
    original_run = subprocess.run

    def execute(argv, **kwargs):
        if argv[0] == "git":
            return original_run(argv, **kwargs)
        calls.append((argv, kwargs))
        if "--prepared" in argv:
            release = source / "apps/desktop/release"
            release.mkdir(parents=True)
            identity.update(_image(release / "win-unpacked"))
            for path in (release / "win-unpacked").rglob("*.json"):
                content = path.read_text(encoding="utf-8-sig").replace(SHA, commit)
                path.write_text(content, encoding="utf-8")
            (release / "AinoBundled-1.2.3-win-x64-nsis.exe").write_bytes(b"offline EXE fixture")
        return subprocess.CompletedProcess(argv, 0)

    monkeypatch.setattr(candidate.subprocess, "run", execute)
    monkeypatch.setattr(candidate, "product_identity", lambda *_: identity)
    monkeypatch.setenv("AZURE_SIGN_PUBLISHER", "must-not-use")
    monkeypatch.setenv("CSC_LINK", "must-not-use")
    monkeypatch.setenv("CLOUDFLARE_R2_TOKEN", "must-not-use")
    root = tmp_path / "candidate"
    candidate.build(source, root, commit)
    prepare, consume = [entry[0] for entry in calls]
    assert prepare[prepare.index("--commit") + 1] == commit
    assert "--windows-nsis" in prepare and "--prepare-only" in prepare
    assert "--tag" not in prepare and "--release-commit" not in prepare
    assert consume[-2:] == ["--", "--publish=never"]
    assert consume[consume.index("--prepared") + 1] == str(root / "build/prepared.json")
    for _, options in calls:
        assert not any(key.startswith(("AZURE_", "CSC_LINK", "CLOUDFLARE_")) for key in options["env"])
    assert json.loads((root / "public/build.json").read_text(encoding="utf-8-sig"))["status"] == "built"


def test_replayed_install_matches_the_original_bytes_without_rebuilding(tmp_path):
    from scripts.releases import nsis_candidate as candidate

    installed = tmp_path / "installed"
    identity = _image(installed)
    proof = candidate.inspect_image(installed, SHA, identity)
    receipt = {**proof, "sourceCommit": SHA, "status": "built", "autoUpdateAccepted": False,
               "kind": "windows-nsis-build-feasibility"}
    (installed / "resources/package-type").write_bytes(b"nsis")
    (installed / "Uninstall hermes-aaaaaaa.exe").write_bytes(b"uninstaller")
    assert candidate.verify_replayed_install(installed, receipt, SHA)["image"] == proof["image"]
    with pytest.raises(ValueError, match="original commit"):
        candidate.verify_replayed_install(installed, receipt, "f" * 40)
    (installed / "resources/agent-payload/app/different.py").write_text("not in original")
    with pytest.raises(ValueError, match="original complete image"):
        candidate.verify_replayed_install(installed, receipt, SHA)
