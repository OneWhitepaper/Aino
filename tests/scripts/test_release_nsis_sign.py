"""Receipt-bound signing with disposable keys and a real, local annotated claim."""
from __future__ import annotations

import base64
import hashlib
import json
import os
import subprocess
from dataclasses import dataclass, replace
from pathlib import Path

import pytest
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from scripts.releases import lanes, nsis, nsis_sign, stable


@dataclass(frozen=True)
class SigningFixture:
    repo: Path
    remote: Path
    root: Path
    candidate: Path
    key_file: Path
    key: Ed25519PrivateKey
    trust_file: Path
    commit: str
    claim_object: str
    out: Path

    def argv(self) -> list[str]:
        return ["--candidate", str(self.candidate), "--root", str(self.root),
                "--claim-tag", "rc.1-v1.2.3", "--claim-object", self.claim_object,
                "--commit", self.commit, "--key-file", str(self.key_file), "--out", str(self.out)]


def git(repo: Path, *args: str) -> str:
    return subprocess.check_output(["git", "-C", str(repo), *args],
                                   text=True, encoding="utf-8", stderr=subprocess.PIPE, timeout=30).strip()


def write_candidate(fixture: SigningFixture, manifest: dict) -> None:
    fixture.candidate.write_text(json.dumps(manifest), encoding="utf-8")


@pytest.fixture
def signing(tmp_path, monkeypatch):
    repo = tmp_path / "checkout"
    repo.mkdir()
    git(repo, "init", "-b", "main")
    git(repo, "config", "user.name", "NSIS fixture")
    git(repo, "config", "user.email", "fixture@example.test")
    git(repo, "config", "commit.gpgsign", "false")
    git(repo, "config", "tag.gpgsign", "false")
    (repo / "source").write_text("disposable source\n")
    git(repo, "add", "source")
    git(repo, "commit", "-m", "fixture source")
    commit = git(repo, "rev-parse", "HEAD")
    metadata = {"schema": 1, "version": "1.2.3", "attempt": 1, "commit": commit,
                "autopublish": False, "claimEpoch": 1790000000,
                "lanesRevision": lanes.LANES_REVISION, "lanes": [nsis.LANE]}
    monkeypatch.setenv("GIT_COMMITTER_DATE", "@1790000000 +0000")
    git(repo, "tag", "-a", "rc.1-v1.2.3", "-m", json.dumps(metadata))
    claim_object = git(repo, "rev-parse", "refs/tags/rc.1-v1.2.3")
    remote = tmp_path / "origin.git"
    git(repo, "clone", "--bare", str(repo), str(remote))
    git(repo, "remote", "add", "origin", str(remote))
    root = tmp_path / "artifacts"
    root.mkdir()
    body = b"MZ disposable NSIS installer fixture"
    filename = "AinoBundled-1.2.3-win-x64-nsis.exe"
    (root / filename).write_bytes(body)
    artifact = {"url": f"https://downloads.example.test/releases/tag/rc.1-v1.2.3/{filename}",
                "size": len(body), "sha256": hashlib.sha256(body).hexdigest(),
                "sha512": base64.b64encode(hashlib.sha512(body).digest()).decode()}
    stamp = {"source": "build", "tag": "v1.2.3", "commit": commit, "baseVersion": "1.2.3",
             "windowsInstaller": "nsis", "updateMechanism": "electron-updater"}
    acceptance = {"schema": 1, "kind": "windows-nsis-native-acceptance", "status": "accepted",
                  "platform": "windows", "arch": "x64", "format": "nsis", "version": "1.2.3",
                  "commit": commit, "claimTag": "rc.1-v1.2.3", "claimObject": claim_object,
                  "artifact": {"path": filename, **{k: v for k, v in artifact.items() if k != "url"}},
                  "authenticode": "unsigned", "installedStamp": stamp,
                  "native": {"platform": "win32", "arch": "x64", "standardUser": True},
                  "checks": dict.fromkeys(nsis.NATIVE_CHECKS, "passed")}
    acceptance_body = nsis.receipt_bytes(acceptance)
    (root / "nsis-acceptance.json").write_bytes(acceptance_body)
    row = {"platform": "windows", "arch": "x64", "format": "nsis", "tag": "v1.2.3",
           "commit": commit, "version": "1.2.3", "identity": nsis.APP_ID,
           "authenticode": "unsigned", "artifact": artifact, "stamp": stamp}
    manifest = {"schema": 2, "tag": "v1.2.3", "commit": commit, "archive": "rc.1-v1.2.3",
                "claimObject": claim_object, "releaseEpoch": metadata["claimEpoch"], "format": "nsis",
                "packages": [row], "files": [{"path": filename, **artifact}], "acceptance": acceptance,
                "acceptanceSha256": hashlib.sha256(acceptance_body).hexdigest()}
    key = Ed25519PrivateKey.generate()
    key_file = tmp_path / "disposable-private.pem"
    key_file.write_bytes(key.private_bytes(serialization.Encoding.PEM,
                                          serialization.PrivateFormat.PKCS8,
                                          serialization.NoEncryption()))
    key_file.chmod(0o600)
    public = key.public_key().public_bytes(serialization.Encoding.PEM,
                                          serialization.PublicFormat.SubjectPublicKeyInfo).decode()
    trust_file = repo / "apps/desktop/electron/updater/nsis-trust.json"
    trust_file.parent.mkdir(parents=True)
    trust_file.write_text(json.dumps({"publicBase": "https://downloads.example.test", "appId": nsis.APP_ID,
                                      "keys": {"disposable-fixture": public}}))
    fixture = SigningFixture(repo, remote, root, root / "candidate.json", key_file, key,
                             trust_file, commit, claim_object, tmp_path / "manifest.json")
    write_candidate(fixture, manifest)
    monkeypatch.chdir(repo)
    # Resolve the baked trust data from the disposable checkout, with no CLI trust override.
    monkeypatch.setattr(nsis_sign, "__file__", str(repo / "scripts/releases/nsis_sign.py"))
    return fixture


def retarget_source(fixture: SigningFixture) -> SigningFixture:
    """Bind synthetic acceptance to a new, real source and annotated tag."""
    git(fixture.repo, "checkout", "-b", "feature/source")
    git(fixture.repo, "commit", "--allow-empty", "-m", "feature-only source")
    commit = git(fixture.repo, "rev-parse", "HEAD")
    metadata = json.loads(git(fixture.repo, "tag", "-l", "rc.1-v1.2.3", "--format=%(contents)"))
    metadata["commit"] = commit
    git(fixture.repo, "tag", "-a", "-f", "rc.1-v1.2.3", "-m", json.dumps(metadata))
    claim_object = git(fixture.repo, "rev-parse", "refs/tags/rc.1-v1.2.3")
    git(fixture.remote, "fetch", "--force", str(fixture.repo),
        "refs/heads/feature/source:refs/heads/feature/source", "refs/tags/rc.1-v1.2.3:refs/tags/rc.1-v1.2.3")
    manifest = json.loads(fixture.candidate.read_text())
    manifest["commit"] = manifest["packages"][0]["commit"] = manifest["acceptance"]["commit"] = commit
    manifest["packages"][0]["stamp"]["commit"] = commit
    manifest["acceptance"]["installedStamp"]["commit"] = commit
    manifest["claimObject"] = manifest["acceptance"]["claimObject"] = claim_object
    acceptance = nsis.receipt_bytes(manifest["acceptance"])
    (fixture.root / "nsis-acceptance.json").write_bytes(acceptance)
    manifest["acceptanceSha256"] = hashlib.sha256(acceptance).hexdigest()
    write_candidate(fixture, manifest)
    return replace(fixture, commit=commit, claim_object=claim_object)


@pytest.mark.parametrize("stale_ref", [None, "refs/remotes/origin/main", "refs/remotes/origin/release/1.2.3"])
def test_feature_only_source_rejects_before_key_access_despite_stale_refs(signing, monkeypatch, capsys, stale_ref):
    source = retarget_source(signing)
    if stale_ref:
        git(source.repo, "update-ref", stale_ref, source.commit)
    monkeypatch.setattr(nsis_sign, "load_private_key", lambda *args: pytest.fail("off-line source reached key loader"))
    assert nsis_sign.main(source.argv()) == 1
    assert "not on main or a release/* branch" in capsys.readouterr().err
    assert not source.out.exists()
    assert git(source.repo, *stable.release_line_contains(source.commit, "origin")[1:]) == ""


@pytest.mark.parametrize("line", ["main", "release/1.2.3"])
def test_signer_admits_source_on_fresh_remote_release_line(signing, line):
    source = retarget_source(signing)
    git(source.remote, "fetch", "--force", str(source.repo), f"refs/heads/feature/source:refs/heads/{line}")
    # Local branches and tracking refs still point at the old source.
    git(source.repo, "update-ref", f"refs/remotes/origin/{line}", signing.commit)
    assert nsis_sign.main(source.argv()) == 0
    assert git(source.repo, "rev-parse", f"refs/remotes/origin/{line}") == source.commit
    envelope = json.loads(source.out.read_text())
    payload = base64.b64decode(envelope["payload"], validate=True)
    source.key.public_key().verify(base64.b64decode(envelope["signature"], validate=True),
                                   b"aino-nsis-update-v1\0" + payload)
    assert json.loads(payload)["sourceCommit"] == source.commit


def test_release_line_fetch_failure_rejects_before_key_access(signing, monkeypatch):
    output = stable.output

    def unavailable_fetch(args):
        if args[:2] == ["git", "fetch"]:
            raise subprocess.CalledProcessError(1, args)
        return output(args)

    monkeypatch.setattr(stable, "output", unavailable_fetch)
    monkeypatch.setattr(nsis_sign, "load_private_key", lambda *args: pytest.fail("failed fetch reached key loader"))
    assert nsis_sign.main(signing.argv()) == 1
    assert not signing.out.exists()


def test_signs_only_the_receipt_bound_protocol_payload(signing):
    assert nsis_sign.main(signing.argv()) == 0
    body = signing.out.read_bytes()
    envelope = json.loads(body)
    assert set(envelope) == {"schema", "keyId", "payload", "signature"}
    assert envelope["schema"] == 1 and envelope["keyId"] == "disposable-fixture"
    assert body == json.dumps(envelope, separators=(",", ":")).encode()
    payload = base64.b64decode(envelope["payload"], validate=True)
    signature = base64.b64decode(envelope["signature"], validate=True)
    signing.key.public_key().verify(signature, b"aino-nsis-update-v1\0" + payload)
    with pytest.raises(InvalidSignature):
        signing.key.public_key().verify(signature, payload)
    with pytest.raises(InvalidSignature):
        signing.key.public_key().verify(signature, b"aino-nsis-update-v1\0" + payload + b" ")
    result = json.loads(payload)
    candidate = json.loads(signing.candidate.read_text())
    assert payload == json.dumps(result, separators=(",", ":"), ensure_ascii=False).encode()
    issued, expires = result.pop("issuedAt"), result.pop("expiresAt")
    assert type(issued) is int and issued > 0 and expires - issued == 30 * 86400000
    assert result == {"schema": 1, "repository": "OneWhitepaper/Aino", "appId": nsis.APP_ID,
                      "platform": "win32", "arch": "x64", "format": "nsis", "version": "1.2.3",
                      "sourceCommit": signing.commit, "claimTag": "rc.1-v1.2.3",
                      "claimObject": signing.claim_object,
                      "acceptanceSha256": candidate["acceptanceSha256"],
                      "artifact": candidate["packages"][0]["artifact"]}


@pytest.mark.parametrize("damage", [
    "missing-acceptance", "noncanonical-acceptance", "changed-acceptance", "missing-installer",
    "installer-size", "installer-digest", "source", "claim-object", "receipt-digest", "sha512",
    "not-accepted", "incomplete-checks", "wrong-stamp", "foreign-url", "epoch", "arbitrary-json",
])
def test_rejects_unaccepted_or_tampered_inputs_before_key_access(signing, monkeypatch, damage):
    manifest = json.loads(signing.candidate.read_text())
    acceptance = signing.root / "nsis-acceptance.json"
    installer = signing.root / "AinoBundled-1.2.3-win-x64-nsis.exe"
    changes = {
        "missing-acceptance": acceptance.unlink,
        "noncanonical-acceptance": lambda: acceptance.write_text(json.dumps(manifest["acceptance"])),
        "changed-acceptance": lambda: acceptance.write_bytes(acceptance.read_bytes() + b" "),
        "missing-installer": installer.unlink,
        "installer-size": lambda: installer.write_bytes(b"MZchanged"),
        "installer-digest": lambda: installer.write_bytes(b"X" * installer.stat().st_size),
        "source": lambda: manifest.update(commit="a" * 40),
        "claim-object": lambda: manifest.update(claimObject="b" * 40),
        "receipt-digest": lambda: manifest.update(acceptanceSha256="0" * 64),
        "sha512": lambda: manifest["packages"][0]["artifact"].update(sha512=base64.b64encode(b"0" * 64).decode()),
        "not-accepted": lambda: manifest["acceptance"].update(status="built"),
        "incomplete-checks": lambda: manifest["acceptance"]["checks"].update({"old-to-new-update": "skipped"}),
        "wrong-stamp": lambda: manifest["packages"][0]["stamp"].update(commit="a" * 40),
        "foreign-url": lambda: manifest["packages"][0]["artifact"].update(url="https://foreign.example.test/payload.exe"),
        "epoch": lambda: manifest.update(releaseEpoch=manifest["releaseEpoch"] + 1),
        "arbitrary-json": manifest.clear,
    }
    changes[damage]()
    write_candidate(signing, manifest)
    monkeypatch.setattr(nsis_sign, "load_private_key", lambda *args: pytest.fail("key accessed before admission"))
    assert nsis_sign.main(signing.argv()) == 1
    assert not signing.out.exists()


@pytest.mark.parametrize("claim", ["v1.2.3", "canary.20261205T120000Z-v1.2.3",
                                   "commit.20261205T120000Z-v1.2.3", "rc.1-v1.2.3-beta.1"])
def test_only_stable_attempt_claims_can_reach_the_key(signing, monkeypatch, claim):
    args = signing.argv()
    args[args.index("--claim-tag") + 1] = claim
    monkeypatch.setattr(nsis_sign, "load_private_key", lambda *args: pytest.fail("key accessed"))
    assert nsis_sign.main(args) == 1
    assert not signing.out.exists()


@pytest.mark.parametrize("damage", ["remote-deleted", "remote-object", "remote-commit", "local-object",
                                    "checkout", "lightweight", "lane", "metadata-source", "tagger-epoch"])
def test_real_git_claim_custody_fails_before_key_access(signing, monkeypatch, damage):
    ref = "refs/tags/rc.1-v1.2.3"
    args = signing.argv()

    def replace_remote_object():
        git(signing.repo, "tag", "-a", "different-object", "-m", "different")
        git(signing.remote, "fetch", str(signing.repo), "refs/tags/different-object:refs/tags/different-object")
        git(signing.remote, "update-ref", ref, git(signing.repo, "rev-parse", "different-object"))

    def advance_checkout():
        git(signing.repo, "commit", "--allow-empty", "-m", "other source")

    def replace_remote_commit():
        advance_checkout()
        git(signing.repo, "tag", "-a", "other-source", "-m", "other source")
        git(signing.remote, "fetch", str(signing.repo), "refs/tags/other-source:refs/tags/other-source")
        git(signing.remote, "update-ref", ref, git(signing.repo, "rev-parse", "other-source"))
        git(signing.repo, "checkout", "--detach", signing.commit)

    def rewrite_claim():
        if damage == "lightweight":
            git(signing.repo, "tag", "-d", "rc.1-v1.2.3")
            git(signing.repo, "tag", "rc.1-v1.2.3")
        else:
            metadata = json.loads(git(signing.repo, "tag", "-l", "rc.1-v1.2.3", "--format=%(contents)"))
            changes = {"lane": {"lanes": ["docker"]}, "metadata-source": {"commit": "c" * 40},
                       "tagger-epoch": {"claimEpoch": metadata["claimEpoch"] + 1}}
            metadata.update(changes[damage])
            git(signing.repo, "tag", "-a", "-f", "rc.1-v1.2.3", "-m", json.dumps(metadata))
        obj = git(signing.repo, "rev-parse", ref)
        git(signing.remote, "fetch", "--force", str(signing.repo), f"{ref}:{ref}")
        args[args.index("--claim-object") + 1] = obj
        manifest = json.loads(signing.candidate.read_text())
        manifest["claimObject"] = manifest["acceptance"]["claimObject"] = obj
        receipt = nsis.receipt_bytes(manifest["acceptance"])
        (signing.root / "nsis-acceptance.json").write_bytes(receipt)
        manifest["acceptanceSha256"] = hashlib.sha256(receipt).hexdigest()
        write_candidate(signing, manifest)

    actions = {"remote-deleted": lambda: git(signing.remote, "update-ref", "-d", ref),
               "remote-object": replace_remote_object, "remote-commit": replace_remote_commit,
               "checkout": advance_checkout,
               "local-object": lambda: git(signing.repo, "tag", "-a", "-f", "rc.1-v1.2.3", "-m", "changed local object"),
               **dict.fromkeys(("lightweight", "lane", "metadata-source", "tagger-epoch"), rewrite_claim)}
    actions[damage]()
    monkeypatch.setattr(nsis_sign, "load_private_key", lambda *args: pytest.fail("key accessed"))
    assert nsis_sign.main(args) == 1
    assert not signing.out.exists()


@pytest.mark.parametrize("damage", ["different-key", "malformed", "public-only"])
def test_untrusted_or_invalid_private_keys_fail_without_key_logging(signing, capsys, damage):
    if damage == "different-key":
        body = Ed25519PrivateKey.generate().private_bytes(serialization.Encoding.PEM,
                  serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
    elif damage == "public-only":
        body = signing.key.public_key().public_bytes(serialization.Encoding.PEM,
                                                    serialization.PublicFormat.SubjectPublicKeyInfo)
    else:
        body = b"PRIVATE_SENTINEL_invalid_private_material"
    signing.key_file.write_bytes(body)
    assert nsis_sign.main(signing.argv()) == 1
    captured = capsys.readouterr()
    assert body.decode() not in captured.err + captured.out
    assert not signing.out.exists()


@pytest.mark.platforms("posix")
@pytest.mark.parametrize("damage", ["public-permissions", "symlink", "hardlink", "installer-symlink",
                                    "acceptance-symlink"])
def test_regular_private_key_and_receipt_files_are_required(signing, tmp_path, damage):
    if damage == "public-permissions":
        signing.key_file.chmod(0o644)
    elif damage == "hardlink":
        os.link(signing.key_file, tmp_path / "key-alias")
    else:
        source = {"symlink": signing.key_file,
                  "installer-symlink": signing.root / "AinoBundled-1.2.3-win-x64-nsis.exe",
                  "acceptance-symlink": signing.root / "nsis-acceptance.json"}[damage]
        target = tmp_path / "linked-file"
        source.rename(target)
        source.symlink_to(target)
    assert nsis_sign.main(signing.argv()) == 1
    assert not signing.out.exists()


def test_output_never_overwrites_existing_files(signing):
    signing.out.write_bytes(b"existing signed metadata")
    assert nsis_sign.main(signing.argv()) == 1
    assert signing.out.read_bytes() == b"existing signed metadata"


@pytest.mark.parametrize("days", ["0", "-1", "367"])
def test_invalid_ttl_fails_before_key_access(signing, monkeypatch, days):
    monkeypatch.setattr(nsis_sign, "load_private_key", lambda *args: pytest.fail("key accessed"))
    assert nsis_sign.main([*signing.argv(), "--ttl-days", days]) == 1
    assert not signing.out.exists()
