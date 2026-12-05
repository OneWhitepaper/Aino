r"""Sign native-accepted Windows x64 NSIS metadata; never publish it.

Run from the exact source checkout, with the annotated claim already fetched::

    python -m scripts.releases.nsis_sign --candidate ARTIFACTS/candidate.json \
        --root ARTIFACTS --claim-tag rc.1-v1.2.3 --claim-object TAG_OBJECT \
        --commit SOURCE_COMMIT --key-file PRIVATE.pem --out manifest.json

ARTIFACTS must contain the actual EXE and canonical nsis-acceptance.json.
Trust comes only from apps/desktop/electron/updater/nsis-trust.json beside this
module's repository. The unencrypted PKCS8 PEM key must match a baked Ed25519
public key. On POSIX it must be owned by this user with no group/other access;
on Windows the operator must restrict its ACL to the signing account. Symlinks
and hardlinked keys are refused. Output is compact JSON, created exclusively
(never overwritten). --ttl-days defaults to 30 and accepts 1 through 366.

The acceptance file is evidence from a separately trusted native harness, not
an attestation synthesized here. This command checks local/remote tag custody,
freshly fetched origin main/release/* containment and receipt-bound bytes;
it neither runs native acceptance nor uploads files.
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import re
import stat
import subprocess
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

from cryptography.exceptions import UnsupportedAlgorithm
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey

from hermes_platform.host.facts import os_family
from scripts.releases import nsis, stable
from scripts.releases.versioning import parse_attempt_ref


@dataclass(frozen=True)
class SignRequest:
    candidate: Path
    root: Path
    claim_tag: str
    claim_object: str
    commit: str
    key_file: Path
    out: Path
    ttl_days: int


@dataclass(frozen=True)
class Trust:
    public_base: str
    app_id: str
    keys: dict[str, Ed25519PublicKey]


def _json_object(path: Path) -> dict:
    if path.is_symlink() or not path.is_file():
        raise ValueError("Expected a regular JSON input file")
    value = json.loads(path.read_text(encoding="utf-8-sig"))
    if not isinstance(value, dict):
        raise ValueError("Expected a JSON object")
    return value


def load_trust() -> Trust:
    path = Path(__file__).resolve().parents[2] / "apps/desktop/electron/updater/nsis-trust.json"
    data = _json_object(path)
    if (set(data) != {"publicBase", "appId", "keys"} or data["appId"] != nsis.APP_ID
            or not isinstance(data["publicBase"], str)
            or not isinstance(data["keys"], dict) or not data["keys"]):
        raise ValueError("Invalid baked NSIS trust configuration")
    base = data["publicBase"].rstrip("/")
    origin = urlsplit(base)
    if (not base.isascii() or not base.startswith("https://") or origin.geturl() != base
            or not origin.hostname or origin.netloc != origin.netloc.lower()
            or origin.username or origin.password or origin.query or origin.fragment
            or origin.port == 443 or any(p in {".", ".."} for p in origin.path.split("/"))
            or re.search(r"[%\\\s\x00-\x1f\x7f]", base)):
        raise ValueError("Baked NSIS publicBase must be canonical HTTPS")
    keys = {}
    for key_id, pem in data["keys"].items():
        if not re.fullmatch(r"[a-zA-Z0-9_-]{1,64}", key_id) or not isinstance(pem, str):
            raise ValueError("Invalid baked NSIS public key entry")
        try:
            key = serialization.load_pem_public_key(pem.encode("ascii"))
        except (ValueError, TypeError, UnsupportedAlgorithm) as error:
            raise ValueError("Invalid baked NSIS public key") from error
        if not isinstance(key, Ed25519PublicKey):
            raise ValueError("NSIS trust requires Ed25519 public keys")
        keys[key_id] = key
    return Trust(base, data["appId"], keys)


def load_private_key(path: Path) -> Ed25519PrivateKey:
    """Check the opened file before reading; parser errors never expose its bytes."""
    before = path.lstat()
    if not stat.S_ISREG(before.st_mode) or before.st_nlink != 1:
        raise ValueError("Private key must be a regular file without links")
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
    descriptor = os.open(path, flags)
    with os.fdopen(descriptor, "rb") as handle:
        info = os.fstat(handle.fileno())
        if (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1
                or (info.st_dev, info.st_ino) != (before.st_dev, before.st_ino)
                or not 0 < info.st_size <= 16384):
            raise ValueError("Private key file identity or size is invalid")
        if os_family() != "win32":
            if not hasattr(os, "getuid") or info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) & 0o077:
                raise ValueError("Private key requires owner-only permissions (chmod 600)")
        body = handle.read(16385)
    try:
        key = serialization.load_pem_private_key(body, password=None)
    except (ValueError, TypeError, UnsupportedAlgorithm):
        raise ValueError("Expected an unencrypted Ed25519 PEM private key") from None
    if not isinstance(key, Ed25519PrivateKey):
        raise ValueError("NSIS signing requires an Ed25519 private key")
    return key


def _admit(request: SignRequest, trust: Trust) -> dict:
    parsed = parse_attempt_ref(request.claim_tag)
    if (parsed is None or not re.fullmatch(r"(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)", parsed[0])
            or not re.fullmatch(r"[a-f0-9]{40}", request.commit)
            or not re.fullmatch(r"[a-f0-9]{40}", request.claim_object)
            or not 1 <= request.ttl_days <= 366):
        raise ValueError("Signing requires an exact stable claim and a TTL of 1 through 366 days")
    manifest = _json_object(request.candidate)
    if manifest.get("claimObject") != request.claim_object:
        raise ValueError("Candidate claim object differs from signing request")
    metadata = nsis.admit_build_claim(f"v{parsed[0]}", request.commit,
                                     request.claim_tag, request.claim_object)
    stable.output(["git", "fetch", "--prune", "--no-tags", "origin", *stable.release_line_refspecs("origin")])
    stable.admit_claim(request.claim_tag, request.commit,
                       on_main=lambda sha: bool(stable.output(stable.release_line_contains(sha, "origin"))))
    if stable.tagger_epoch(request.claim_object) != metadata["claimEpoch"]:
        raise ValueError("Stable claim epoch differs from its annotated tagger timestamp")
    rows = nsis.validate_candidate(manifest, f"v{parsed[0]}", request.commit, trust.public_base,
                                   metadata["claimEpoch"], archive=request.claim_tag)
    stable.require_targets_match_claim(manifest, metadata["lanes"])
    if trust.app_id != rows[nsis.TARGET]["identity"]:
        raise ValueError("Candidate app identity differs from baked trust")
    acceptance = request.root / "nsis-acceptance.json"
    if (acceptance.is_symlink() or not acceptance.is_file()
            or acceptance.read_bytes() != nsis.receipt_bytes(manifest["acceptance"])):
        raise ValueError("Missing or noncanonical native acceptance file")
    for artifact in manifest["files"]:
        nsis.verify_local_artifact(request.root / artifact["path"], artifact)
    return manifest


def sign(request: SignRequest) -> None:
    trust = load_trust()
    manifest = _admit(request, trust)
    if request.out.exists() or request.out.is_symlink():
        raise ValueError("Output already exists; refusing to overwrite")
    issued_at = time.time_ns() // 1000000
    expires_at = issued_at + request.ttl_days * 86400000
    if not 0 < issued_at < expires_at <= 2**53 - 1:
        raise ValueError("Invalid NSIS manifest timestamps")
    row = manifest["packages"][0]
    payload = {"schema": 1, "repository": "OneWhitepaper/Aino", "appId": trust.app_id,
               "platform": "win32", "arch": "x64", "format": "nsis", "version": row["version"],
               "sourceCommit": request.commit, "claimTag": request.claim_tag,
               "claimObject": request.claim_object, "acceptanceSha256": manifest["acceptanceSha256"],
               "issuedAt": issued_at, "expiresAt": expires_at, "artifact": row["artifact"]}
    encoded = json.dumps(payload, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode("utf-8")
    private_key = load_private_key(request.key_file)
    public = private_key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    matching = [key_id for key_id, key in trust.keys.items()
                if key.public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw) == public]
    if len(matching) != 1:
        raise ValueError("Private key must match exactly one baked trusted public key")
    signature = private_key.sign(b"aino-nsis-update-v1\0" + encoded)
    envelope = {"schema": 1, "keyId": matching[0], "payload": base64.b64encode(encoded).decode("ascii"),
                "signature": base64.b64encode(signature).decode("ascii")}
    body = json.dumps(envelope, separators=(",", ":"), allow_nan=False).encode("utf-8")
    if len(body) > 32768:
        raise ValueError("NSIS manifest exceeds the verifier size limit")
    with request.out.open("xb") as handle:
        handle.write(body)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--candidate", type=Path, required=True)
    parser.add_argument("--root", type=Path, required=True, help="Local installer and canonical acceptance directory")
    parser.add_argument("--claim-tag", required=True)
    parser.add_argument("--claim-object", required=True, help="Exact annotated tag object SHA")
    parser.add_argument("--commit", required=True, help="Exact peeled source commit and checkout HEAD")
    parser.add_argument("--key-file", type=Path, required=True, help="Owner-restricted Ed25519 PKCS8 PEM")
    parser.add_argument("--out", type=Path, required=True, help="New compact JSON envelope (no overwrite)")
    parser.add_argument("--ttl-days", type=int, default=30, help="Manifest lifetime: 1 through 366 (default: 30)")
    request = SignRequest(**vars(parser.parse_args(argv)))
    try:
        sign(request)
    except ValueError as error:
        print(f"NSIS signing refused: {error}", file=sys.stderr)
        return 1
    except (OSError, subprocess.SubprocessError, TypeError, KeyError, AttributeError):
        # Filesystem, git and malformed input errors may contain caller-controlled
        # content; do not reflect it into a signing job's logs.
        print("NSIS signing refused: input, claim, key or output could not be validated", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
