"""Receipt-bound NSIS candidate validation; no signing keys or native acceptance runner.

Native acceptance is supplied by the Windows harness, never inferred from a build
or a smoke job. Production signing and publication remain separate capabilities.
"""
from __future__ import annotations

import base64
import binascii
import hashlib
import json
import os
import subprocess
import re
from pathlib import Path
from typing import Iterable
from urllib.parse import urlsplit

from scripts.releases.versioning import parse_attempt_ref

LANE = "windows-nsis-x64"
HANDOFF = "win32-nsis-x64"
TARGET = "windows/nsis/x64"
APP_ID = "com.ablankpaper.aino-bundled"
MUTABLE_PREFIX = "releases/win32/nsis/x64/stable/"
NATIVE_CHECKS = frozenset({
    "full-payload-install", "old-to-new-update", "automatic-relaunch", "work-turn",
    "code-turn", "history-preserved", "failure-recovery", "uninstall-preserves-data",
})


def require_dedicated(lanes: Iterable[str]) -> None:
    """Shared sequencer/recovery must never publish an NSIS release."""
    if LANE in lanes:
        raise ValueError("NSIS requires a dedicated accepted-receipt signing/publication interface")


def shared_records(records: Iterable[dict], *, requested_version: str | None = None) -> list[dict]:
    """Keep dedicated claims out of shared publication without blocking other lanes."""
    shared = []
    for record in records:
        if LANE in record["lanes"]:
            if record["version"] == requested_version:
                require_dedicated(record["lanes"])
        else:
            shared.append(record)
    return shared


def is_nsis(manifest: dict) -> bool:
    return manifest.get("format") == "nsis" or any(
        row.get("format") == "nsis" for row in manifest.get("packages", []) if isinstance(row, dict))


def receipt_bytes(receipt: dict) -> bytes:
    """The archive receipt serialization whose exact bytes acceptanceSha256 pins."""
    return (json.dumps(receipt, sort_keys=True, indent=2, allow_nan=False) + "\n").encode("utf-8")


def _hex(value: object, length: int) -> bool:
    return isinstance(value, str) and re.fullmatch(rf"[a-f0-9]{{{length}}}", value) is not None


def _artifact(artifact: object, expected_url: str) -> dict:
    if not isinstance(artifact, dict) or set(artifact) != {"url", "size", "sha256", "sha512"}:
        raise ValueError("NSIS needs exact artifact URL, size and digests")
    if (artifact["url"] != expected_url or type(artifact["size"]) is not int
            or not 0 < artifact["size"] <= 2**53 - 1 or not _hex(artifact["sha256"], 64)):
        raise ValueError("Invalid NSIS artifact identity, size or digest")
    try:
        digest = base64.b64decode(artifact["sha512"], validate=True)
    except (ValueError, TypeError, binascii.Error) as error:
        raise ValueError("Invalid NSIS SHA512 digest") from error
    if len(digest) != 64 or base64.b64encode(digest).decode() != artifact["sha512"]:
        raise ValueError("Invalid NSIS SHA512 digest")
    return artifact


def _stamp(stamp: object, tag: str, commit: str, version: str) -> None:
    if (not isinstance(stamp, dict) or stamp.get("commit") != commit or stamp.get("tag") != tag
            or stamp.get("baseVersion") != version or stamp.get("windowsInstaller") != "nsis"
            or stamp.get("updateMechanism") != "electron-updater"
            or stamp.get("source") not in {"build", "ci"}
            or stamp.get("channelBuild") is not None or stamp.get("dirty") is True):
        raise ValueError("NSIS installed build stamp provenance/format mismatch")


def validate_accepted_receipt(receipt: dict, *, version: str, commit: str,
                              claim_tag: str, claim_object: str, artifact: dict) -> dict:
    """Validate native evidence against independently pinned claim and EXE facts.

    ``artifact`` has path/size/sha256/sha512, not a caller-selected URL. The
    protected signer must pin claim custody separately and hash the actual EXE.
    No build/smoke receipt is accepted by this interface.
    """
    parsed = parse_attempt_ref(claim_tag)
    filename = f"AinoBundled-{version}-win-x64-nsis.exe"
    if (parsed is None or parsed[0] != version or not _hex(commit, 40)
            or not _hex(claim_object, 40) or not isinstance(artifact, dict)
            or artifact.get("path") != filename):
        raise ValueError("NSIS acceptance requires exact stable claim and artifact")
    # Validate artifact facts without inventing a URL in the native receipt.
    facts = {k: v for k, v in artifact.items() if k != "path"}
    _artifact({"url": filename, **facts}, filename)
    if (not isinstance(receipt, dict) or type(receipt.get("schema")) is not int
            or receipt["schema"] != 1 or receipt.get("kind") != "windows-nsis-native-acceptance"
            or receipt.get("status") != "accepted" or receipt.get("platform") != "windows"
            or receipt.get("arch") != "x64" or receipt.get("format") != "nsis"
            or receipt.get("version") != version or receipt.get("commit") != commit
            or receipt.get("claimTag") != claim_tag or receipt.get("claimObject") != claim_object
            or receipt.get("artifact") != artifact or receipt.get("authenticode") != "unsigned"):
        raise ValueError("NSIS native acceptance identity differs from candidate")
    native, checks = receipt.get("native"), receipt.get("checks")
    if (not isinstance(native, dict) or native.get("platform") != "win32"
            or native.get("arch") != "x64" or native.get("standardUser") is not True
            or not isinstance(checks, dict) or set(checks) != NATIVE_CHECKS
            or any(result != "passed" for result in checks.values())):
        raise ValueError("NSIS needs complete standard-user native acceptance")
    _stamp(receipt.get("installedStamp"), f"v{version}", commit, version)
    return receipt


def _acceptance(manifest: dict, row: dict) -> None:
    receipt = manifest.get("acceptance")
    if not isinstance(receipt, dict):
        raise ValueError("NSIS requires native acceptance of the exact source artifact")
    artifact = {"path": f"AinoBundled-{row['version']}-win-x64-nsis.exe",
                **{k: v for k, v in row["artifact"].items() if k != "url"}}
    validate_accepted_receipt(receipt, version=row["version"], commit=row["commit"],
                              claim_tag=manifest["archive"], claim_object=manifest["claimObject"],
                              artifact=artifact)
    if receipt.get("installedStamp") != row.get("stamp"):
        raise ValueError("NSIS installed stamp differs from package provenance")
    if hashlib.sha256(receipt_bytes(receipt)).hexdigest() != manifest.get("acceptanceSha256"):
        raise ValueError("NSIS acceptance receipt digest mismatch")


def _files(manifest: dict, artifact: dict, filename: str, base: str) -> None:
    files = manifest.get("files")
    if not isinstance(files, list) or not files or len(files) > 2:
        raise ValueError("NSIS needs exact immutable file receipts")
    seen = set()
    for item in files:
        if not isinstance(item, dict) or item.get("path") not in {filename, filename + ".blockmap"}:
            raise ValueError("NSIS file receipt has wrong package format or path")
        path = item["path"]
        if path in seen:
            raise ValueError("Duplicate NSIS file receipt")
        seen.add(path)
        actual = _artifact({k: v for k, v in item.items() if k != "path"},
                           f"{base}/releases/tag/{manifest['archive']}/{path}")
        if path == filename and actual != artifact:
            raise ValueError("NSIS package and immutable file receipts disagree")
    if filename not in seen:
        raise ValueError("NSIS installer missing from immutable file receipts")


def validate_candidate(manifest: dict, tag: str, commit: str, public_base: str | None,
                       release_epoch: int | None = None, *, archive: str) -> dict:
    """Admit one stable NSIS target only after full native acceptance."""
    parsed = parse_attempt_ref(archive) if isinstance(archive, str) else None
    if (parsed is None or tag != f"v{parsed[0]}" or not _hex(commit, 40)
            or type(manifest.get("schema")) is not int or manifest["schema"] != 2
            or manifest.get("tag") != tag or manifest.get("commit") != commit
            or manifest.get("archive") != archive or manifest.get("format") != "nsis"
            or not _hex(manifest.get("claimObject"), 40)
            or type(manifest.get("releaseEpoch")) is not int or manifest["releaseEpoch"] <= 0
            or (release_epoch is not None and manifest["releaseEpoch"] != release_epoch)):
        raise ValueError("NSIS stable claim identity mismatch")
    packages = manifest.get("packages")
    if not isinstance(packages, list) or len(packages) != 1 or not isinstance(packages[0], dict):
        raise ValueError("NSIS requires exactly one package target")
    row = packages[0]
    version = parsed[0]
    if (row.get("platform") != "windows" or row.get("arch") != "x64" or row.get("format") != "nsis"
            or row.get("tag") != tag or row.get("commit") != commit or row.get("version") != version
            or row.get("identity") != APP_ID or row.get("authenticode") != "unsigned"
            or any(key in row for key in ("publisher", "teamId", "legacyCommitBuild", "request"))):
        raise ValueError("NSIS package source, format or identity mismatch")
    # Claim-only validation (no transport) still checks a self-consistent HTTPS archive origin.
    suffix = f"/releases/tag/{archive}/AinoBundled-{version}-win-x64-nsis.exe"
    url = (row.get("artifact") or {}).get("url", "")
    base = public_base.rstrip("/") if public_base else url.removesuffix(suffix)
    origin = urlsplit(base)
    if (origin.scheme != "https" or not origin.hostname or origin.username or origin.password
            or origin.query or origin.fragment or any(p in {".", ".."} for p in origin.path.split("/"))
            or any(c in base for c in "%\\")):
        raise ValueError("NSIS public origin must use HTTPS")
    artifact = _artifact(row.get("artifact"), base + suffix)
    _stamp(row.get("stamp"), tag, commit, version)
    _files(manifest, artifact, f"AinoBundled-{version}-win-x64-nsis.exe", base)
    _acceptance(manifest, row)
    return {TARGET: row}


def verify_local_artifact(path: Path, artifact: dict) -> None:
    """Receipt-bound bytes, including SHA512, are checked again before publication."""
    if path.is_symlink() or not path.is_file() or path.stat().st_size != artifact["size"]:
        raise ValueError("NSIS artifact size or type mismatch")
    sha256, sha512 = hashlib.sha256(), hashlib.sha512()
    with path.open("rb") as handle:
        while chunk := handle.read(1024 * 1024):
            sha256.update(chunk)
            sha512.update(chunk)
    if (sha256.hexdigest() != artifact["sha256"]
            or base64.b64encode(sha512.digest()).decode() != artifact["sha512"]):
        raise ValueError("NSIS artifact digest mismatch")


def validate_handoff(receipt: dict) -> None:
    """The separate handoff cannot carry MSIX/ZIP or a non-stable claim."""
    parsed = parse_attempt_ref(receipt.get("tag", ""))
    if receipt.get("format") != "nsis":
        raise ValueError("NSIS handoff requires an explicit format discriminator")
    if parsed is None:
        raise ValueError("NSIS handoff requires a stable attempt claim")
    filename = f"AinoBundled-{parsed[0]}-win-x64-nsis.exe"
    paths = {row["path"] for row in receipt["files"]}
    allowed = {filename, filename + ".blockmap", "metadata-windows-nsis-x64.json", "nsis-acceptance.json"}
    if filename not in paths or not paths <= allowed:
        raise ValueError("NSIS handoff has wrong package format or unrelated files")


def _probe_authenticode(package: Path) -> str:
    return subprocess.check_output([
        "powershell", "-NoProfile", "-NonInteractive", "-Command",
        "(Get-AuthenticodeSignature -LiteralPath $env:NSIS_ARTIFACT).Status.ToString()",
    ], env={**os.environ, "NSIS_ARTIFACT": str(package.resolve())},
        text=True, encoding="utf-8", timeout=30).strip()


def record_build(root: Path, tag: str, commit: str, archive: str, claim_object: str,
                 stamp_file: Path, *, authenticode_probe=None) -> dict:
    """Record build bytes and stamp; this deliberately has no native acceptance."""
    parsed = parse_attempt_ref(archive) if isinstance(archive, str) else None
    if parsed is None or tag != f"v{parsed[0]}" or not _hex(commit, 40) or not _hex(claim_object, 40):
        raise ValueError("NSIS build requires an exact stable claim identity")
    if stamp_file is None or stamp_file.is_symlink() or not stamp_file.is_file():
        raise ValueError("NSIS build requires the packaged build stamp")
    stamp = json.loads(stamp_file.read_text(encoding="utf-8-sig"))
    _stamp(stamp, tag, commit, parsed[0])
    filename = f"AinoBundled-{parsed[0]}-win-x64-nsis.exe"
    package = root / filename
    if package.is_symlink() or not package.is_file() or package.stat().st_size <= 0:
        raise ValueError("NSIS build requires one regular nonempty installer")
    probe = authenticode_probe or _probe_authenticode
    if probe(package) != "NotSigned":
        raise ValueError("NSIS Authenticode state must be observed as NotSigned")
    with package.open("rb") as handle:
        sha256 = hashlib.file_digest(handle, "sha256").hexdigest()
    with package.open("rb") as handle:
        sha512 = base64.b64encode(hashlib.file_digest(handle, "sha512").digest()).decode()
    artifact = {"path": filename, "size": package.stat().st_size, "sha256": sha256, "sha512": sha512}
    return {"schema": 1, "kind": "windows-nsis-build", "status": "built", "commit": commit,
            "version": parsed[0], "platform": "windows", "arch": "x64", "format": "nsis",
            "claimTag": archive, "claimObject": claim_object, "artifact": artifact,
            "authenticode": "unsigned", "stamp": stamp}


def assemble_candidate(root: Path, tag: str, commit: str, public_base: str,
                       release_epoch: int, archive: str) -> dict:
    """Reuse handoff hashes and require separate, exact native acceptance bytes."""
    from scripts.releases.handoff import receipt_name, validate_receipt

    path = root / receipt_name(HANDOFF)
    if not path.is_file():
        raise ValueError("Missing candidate handoff: win32-nsis-x64")
    handoff = json.loads(path.read_text(encoding="utf-8-sig"))
    files = validate_receipt(handoff, archive, commit, HANDOFF)
    by_name = {row["path"]: row for row in files}
    for name in ("metadata-windows-nsis-x64.json", "nsis-acceptance.json"):
        if name not in by_name or not (root / name).is_file():
            raise ValueError("NSIS requires build provenance and native acceptance receipts")
        body = (root / name).read_bytes()
        if len(body) != by_name[name]["size"] or hashlib.sha256(body).hexdigest() != by_name[name]["sha256"]:
            raise ValueError("NSIS receipt local digest mismatch")
    built = json.loads((root / "metadata-windows-nsis-x64.json").read_text(encoding="utf-8-sig"))
    acceptance_body = (root / "nsis-acceptance.json").read_bytes()
    acceptance = json.loads(acceptance_body)
    if (built.get("schema") != 1 or built.get("kind") != "windows-nsis-build" or built.get("status") != "built"
            or built.get("claimTag") != archive or built.get("commit") != commit
            or built.get("format") != "nsis" or built.get("platform") != "windows" or built.get("arch") != "x64"):
        raise ValueError("NSIS build receipt source or format mismatch")
    artifact = built["artifact"]
    staged = by_name.get(artifact["path"], {})
    if any(staged.get(k) != artifact[k] for k in ("path", "size", "sha256")):
        raise ValueError("NSIS build artifact differs from staged receipt")
    url = f"{public_base.rstrip('/')}/releases/tag/{archive}/{artifact['path']}"
    row = {"platform": "windows", "arch": "x64", "format": "nsis", "tag": tag,
           "commit": commit, "version": built["version"], "identity": APP_ID,
           "authenticode": built["authenticode"], "stamp": built["stamp"],
           "artifact": {"url": url, **{k: v for k, v in artifact.items() if k != "path"}}}
    manifest = {"schema": 2, "tag": tag, "commit": commit, "archive": archive,
                "claimObject": built["claimObject"], "releaseEpoch": release_epoch, "format": "nsis",
                "packages": [row], "files": [{**artifact, "url": url}], "acceptance": acceptance,
                "acceptanceSha256": hashlib.sha256(acceptance_body).hexdigest()}
    # The canonical receipt serialization makes the embedded and archived digest identical.
    if acceptance_body != receipt_bytes(acceptance):
        raise ValueError("NSIS native acceptance must use canonical receipt bytes")
    validate_candidate(manifest, tag, commit, public_base, release_epoch, archive=archive)
    return manifest


def admit_build_claim(tag: str, commit: str, claim_tag: str, claim_object: str, *, run=None) -> dict:
    """Read-only custody check for a native candidate workflow, with no signing secrets."""
    from scripts.releases.stable import output, validate_claim
    from scripts.releases.versioning import tag_record

    run = run or output
    parsed = parse_attempt_ref(claim_tag)
    if parsed is None or tag != f"v{parsed[0]}" or not _hex(commit, 40) or not _hex(claim_object, 40):
        raise ValueError("NSIS candidate requires an exact stable claim")
    ref = f"refs/tags/{claim_tag}"
    remote = dict(line.split()[::-1] for line in run(
        ["git", "ls-remote", "origin", ref, f"{ref}^{{}}"]
    ).splitlines())
    if (remote.get(ref) != claim_object or remote.get(f"{ref}^{{}}") != commit
            or run(["git", "rev-parse", ref]) != claim_object
            or run(["git", "cat-file", "-t", claim_object]) != "tag"
            or run(["git", "rev-parse", f"{ref}^{{commit}}"] ) != commit
            or run(["git", "rev-parse", "HEAD"]) != commit):
        raise ValueError("NSIS claim custody or source checkout changed")
    metadata = validate_claim(tag_record(run(["git", "tag", "-l", claim_tag, "--format=%(contents)"])),
                              version=parsed[0], attempt=parsed[1], commit=commit)
    if LANE not in metadata["lanes"]:
        raise ValueError("NSIS candidate requires its own opted-in lane")
    return metadata
