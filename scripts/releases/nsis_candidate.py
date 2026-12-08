"""Build and inspect a disposable full NSIS installer; never authorize a release."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

from pm.filesystem import is_junction, long_root
from pm.package import machine_matches_binary
from scripts.bundles.desktop_prepare import require_source


ROOT = Path(__file__).resolve().parents[2]


def admit(env: dict, event: dict) -> str:
    repository = event.get("repository", {})
    if (env.get("GITHUB_ACTIONS") != "true" or env.get("RUNNER_ENVIRONMENT") != "github-hosted"
            or env.get("RUNNER_OS") != "Windows" or env.get("GITHUB_REPOSITORY") != "OneWhitepaper/Aino"
            or repository.get("full_name") != "OneWhitepaper/Aino" or repository.get("private") is not False
            or env.get("GITHUB_EVENT_NAME") not in {"push", "workflow_dispatch"}
            or env.get("GITHUB_REF") != "refs/heads/codex/windows-x64-release-20261205"):
        raise ValueError("Public hosted Windows candidate feature-branch execution required")
    commit = env.get("GITHUB_SHA", "")
    if not re.fullmatch(r"[a-f0-9]{40}", commit):
        raise ValueError("Exact source SHA required")
    return commit


def document(path: Path) -> dict:
    if path.is_symlink() or not path.is_file() or path.stat().st_size > 1024 * 1024:
        raise ValueError(f"Missing or oversized candidate document: {path.name}")
    value = json.loads(path.read_text(encoding="utf-8-sig"))
    if not isinstance(value, dict):
        raise ValueError("Candidate document must be an object")
    return value


def write(path: Path, value: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2) + "\n", encoding="utf-8")


def file_hash(path: Path, algorithm: str = "sha256") -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, algorithm).hexdigest()


def child(root: Path, relative: str) -> Path:
    if not isinstance(relative, str) or not relative or "\\" in relative or ":" in relative:
        raise ValueError("Invalid payload relative path")
    path = root / relative
    if path.is_symlink() or is_junction(path) or not path.resolve().is_relative_to(root.resolve()):
        raise ValueError("Payload path escapes image")
    if not path.exists():
        raise ValueError("Required payload path missing")
    return path


def inventory(root: Path) -> dict:
    root = long_root(root)
    result = {}
    for path in sorted(root.rglob("*")):
        if path.is_symlink() or is_junction(path):
            raise ValueError("Candidate image must contain sealed files, not links")
        if path.is_file():
            result[path.relative_to(root).as_posix()] = {"size": path.stat().st_size, "sha256": file_hash(path)}
    return result


def image_summary(files: dict) -> dict:
    raw = json.dumps(files, sort_keys=True, separators=(",", ":")).encode()
    return {"files": len(files), "bytes": sum(item["size"] for item in files.values()),
            "sha256": hashlib.sha256(raw).hexdigest()}


def inspect_image(root: Path, commit: str, identity: dict) -> dict:
    stamp = document(child(root, "resources/install-stamp.json"))
    expected = {"schemaVersion": 1, "commit": commit, "source": "commit-build", "branch": None,
                "tag": None, "dirty": False, "payload": "bundled", "distribution": "desktop-app",
                "windowsInstaller": "nsis", "updateMechanism": "external"}
    if any(key not in stamp or stamp[key] != value for key, value in expected.items()):
        raise ValueError("Candidate stamp must identify this exact external NSIS commit build")
    version = stamp.get("displayVersion", "")
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise ValueError("Invalid candidate stamp version")
    payload = child(root, "resources/agent-payload")
    manifest = document(payload / "manifest.json")
    runtime = stamp.get("runtime", {})
    if (manifest.get("target") != "win32-x64" or manifest.get("ref") != commit
            or manifest.get("runtime") != runtime):
        raise ValueError("Candidate payload identity differs from stamp")
    for name in ("repoDir", "toolsDir", "storePython", "sitePackages"):
        child(payload, runtime.get(name))
    commands = runtime.get("commands", {})
    if not commands.get("hermes"):
        raise ValueError("Candidate payload has no hermes launcher")
    for relative in commands.values():
        child(payload, relative)
    if document(child(payload, runtime["repoDir"] + "/install-stamp.json")) != stamp:
        raise ValueError("Embedded payload stamp differs from desktop stamp")
    child(root, "resources/app.asar")
    executable = child(root, identity["windowsExecutableName"] + ".exe")
    if machine_matches_binary(executable, "win32-x64") is not True:
        raise ValueError("Packaged executable is not native Windows x64")
    files = inventory(root)
    payload_files = {name: value for name, value in files.items() if name.startswith("resources/agent-payload/")}
    return {"version": version, "exe": executable.name, "appId": identity["appId"],
            "image": image_summary(files), "payload": image_summary(payload_files)}


def verify_installed(image: Path, installed: Path, commit: str, identity: dict) -> dict:
    proof = inspect_image(image, commit, identity)
    expected, actual = inventory(image), installed_files(installed, identity)
    if expected != actual:
        missing = sorted(expected.keys() - actual.keys())
        extra = sorted(actual.keys() - expected.keys())
        changed = sorted(name for name in expected.keys() & actual.keys() if expected[name] != actual[name])
        counts = f"{len(missing)} missing, {len(extra)} extra, {len(changed)} changed"
        examples = {"missing": missing[:4], "extra": extra[:4], "changed": changed[:4]}
        raise ValueError(f"NSIS installed bytes differ from the complete unpacked image: {counts}; {examples}")
    installed_proof = inspect_image(installed, commit, identity)
    return {**proof, "payloadVerified": True, "installedImage": installed_proof["image"]}


def installed_files(installed: Path, identity: dict) -> dict:
    actual = inventory(installed)
    marker = actual.pop("resources/package-type", None)
    if marker != {"size": 4, "sha256": hashlib.sha256(b"nsis").hexdigest()}:
        raise ValueError("Invalid or missing NSIS package-type marker")
    actual.pop(f"Uninstall {identity['windowsExecutableName']}.exe", None)
    return actual


def verify_replayed_install(installed: Path, receipt: dict, commit: str) -> dict:
    exe = receipt.get("exe", "")
    if (receipt.get("sourceCommit") != commit or receipt.get("kind") != "windows-nsis-build-feasibility"
            or receipt.get("status") != "built" or receipt.get("autoUpdateAccepted") is not False
            or not re.fullmatch(r"[A-Za-z0-9._-]+\.exe", exe)):
        raise ValueError("Replay requires only the original commit build receipt")
    identity = {"windowsExecutableName": exe[:-4], "appId": receipt["appId"]}
    proof = inspect_image(installed, commit, identity)
    installed_image = image_summary(installed_files(installed, identity))
    if installed_image != receipt.get("image") or proof["payload"] != receipt.get("payload"):
        raise ValueError("Replayed NSIS installation differs from the original complete image")
    return {**proof, "image": installed_image, "payloadVerified": True}


def product_identity(source: Path, commit: str) -> dict:
    env = {**os.environ, "HERMES_DESKTOP_VARIANT": "bundled", "HERMES_BUILD_COMMIT": commit,
           "HERMES_PAYLOAD_TAG": "", "_HERMES_CHANNEL_REQUEST_JSON": ""}
    return json.loads(subprocess.check_output(["node", "-e", "console.log(JSON.stringify(require(process.argv[1])))",
                      str(source / "apps/desktop/product-identity.cjs")], cwd=source, env=env, text=True, timeout=30, encoding="utf-8"))


def build(source: Path, root: Path, commit: str) -> None:
    require_source(source, commit)
    if root.is_symlink() or is_junction(root) or (root / "build").exists():
        raise ValueError("Candidate work must be fresh and owned")
    root.mkdir(exist_ok=True)
    release = source / "apps/desktop/release"
    if release.exists():
        raise ValueError("Candidate requires fresh release output")
    env = {key: value for key, value in os.environ.items()
           if not key.startswith(("AZURE_", "CSC_", "WIN_CSC_", "CLOUDFLARE_", "RELEASE_CLAIM_"))}
    for key in ("HERMES_PAYLOAD_TAG", "HERMES_BUILD_COMMIT", "_HERMES_CHANNEL_REQUEST_JSON"):
        env.pop(key, None)
    env["CSC_IDENTITY_AUTO_DISCOVERY"] = "false"
    work = root / "build"
    script = str(source / "scripts/bundles/desktop.py")
    subprocess.run([sys.executable, script, "--repo", str(source), "--commit", commit, "--variant", "bundled",
                    "--windows-nsis", "--prepare-only", "--work", str(work), "--cache", str(source / ".cache/desktop-inputs")],
                   cwd=source, env=env, check=True, timeout=3 * 60 * 60)
    subprocess.run([sys.executable, script, "--prepared", str(work / "prepared.json"), "--", "--publish=never"],
                   cwd=source, env=env, check=True, timeout=2 * 60 * 60)
    identity = product_identity(source, commit)
    image = release / "win-unpacked"
    proof = inspect_image(image, commit, identity)
    installer = release / f"AinoBundled-{proof['version']}-win-x64-nsis.exe"
    if not installer.is_file() or installer.stat().st_size == 0:
        raise ValueError("Full offline NSIS installer missing")
    receipt = {"schema": 1, "kind": "windows-nsis-build-feasibility", "sourceCommit": commit,
               "candidateOnly": True, "autoUpdateAccepted": False, "status": "built", **proof,
               "installer": {"name": installer.name, "size": installer.stat().st_size,
                             "sha256": file_hash(installer), "sha512": file_hash(installer, "sha512")}}
    write(root / "public/build.json", receipt)
    write(root / "private/selection.json", {"installer": str(installer), "image": str(image), "identity": identity})
    if os.environ.get("GITHUB_OUTPUT"):
        with Path(os.environ["GITHUB_OUTPUT"]).open("a", encoding="utf-8") as stream:
            stream.write(f"installer={installer}\n")


def collect(root: Path, commit: str) -> dict:
    summary = {"schema": 1, "kind": "windows-nsis-feasibility", "sourceCommit": commit,
               "candidateOnly": True, "publishable": False, "autoUpdateAccepted": False,
               "standardUserAccepted": False, "windows10Accepted": False, "windows11Accepted": False,
               "status": "failed", "evidenceComplete": False}
    private = root / "private"
    try:
        host = document(private / "host.json")
        if (not re.fullmatch(r"Microsoft Windows [A-Za-z0-9 .()_-]{1,100}", host.get("caption", ""))
                or not re.fullmatch(r"\d+\.\d+\.\d+(?:\.\d+)?", host.get("version", ""))
                or host.get("productType") not in (1, 2, 3) or type(host.get("elevated")) is not bool
                or host.get("architecture") != "x64"):
            raise ValueError("Invalid host facts")
        summary["host"] = {key: host[key] for key in ("caption", "version", "productType", "elevated", "architecture")}
        native = document(private / "native.json")
        summary["native"] = {key: native.get(key) == 0 and type(native.get(key)) is int
                             for key in ("installExitCode", "smokeExitCode", "cleanupExitCode")}
        for key in ("payloadVerified", "installRemoved"):
            summary["native"][key] = native.get(key) is True
        built = document(root / "public/build.json")
        installed = document(private / "installed.json")
        if (built.get("sourceCommit") != commit or built.get("status") != "built"
                or installed.get("payloadVerified") is not True or not built.get("image")
                or installed.get("image") != built["image"]):
            raise ValueError("Missing bound build or installed image evidence")
        chat = document(private / "desktop-chat-installed.json")
        summary["packagedDesktopLaunched"] = (chat.get("status") == "passed" and chat.get("phase") == "installed"
            and chat.get("expectedCommit") == commit and chat.get("provenanceCommit") == commit
            and chat.get("identity", {}).get("commit") == commit and chat.get("turnComplete") is True
            and chat.get("origin") == "bundled")
        tool = chat.get("tool", {})
        summary["nativeToolExecuted"] = tool.get("status") == "passed" and tool.get("name") == "write_file"
        if summary["packagedDesktopLaunched"] and summary["nativeToolExecuted"] and all(summary["native"].values()):
            summary["status"] = "passed"
        summary["evidenceComplete"] = True
    except (ValueError, OSError):
        summary["evidenceComplete"] = False
    write(root / "public/candidate.json", summary)
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("build", "verify", "collect", "replay-verify", "replay-collect"))
    parser.add_argument("--commit")
    parser.add_argument("--receipt", type=Path)
    args = parser.parse_args()
    root = Path(os.environ["RUNNER_TEMP"]).resolve() / "aino-nsis-candidate"
    if args.command.startswith("replay-"):
        if (os.environ.get("GITHUB_REPOSITORY") != "OneWhitepaper/Aino"
                or os.environ.get("GITHUB_REF") != "refs/heads/codex/windows-x64-nsis-acceptance-20261206"
                or os.environ.get("GITHUB_ACTIONS") != "true" or os.environ.get("RUNNER_ENVIRONMENT") != "github-hosted"
                or os.environ.get("RUNNER_OS") != "Windows" or not re.fullmatch(r"[a-f0-9]{40}", args.commit or "")):
            raise ValueError("Replay requires the disposable Windows acceptance branch and a full build SHA")
        if args.command == "replay-collect":
            if collect(root, args.commit)["status"] != "passed":
                raise ValueError("Replayed install receipt did not record a complete pass")
            return
        receipt = document(args.receipt)
        proof = verify_replayed_install(root / "smoke/install", receipt, args.commit)
        write(root / "public/build.json", receipt)
        write(root / "private/installed.json", proof)
        return
    commit = admit(dict(os.environ), document(Path(os.environ["GITHUB_EVENT_PATH"])))
    if args.command == "collect":
        collect(root, commit)
        return
    from pm.store import current_target
    if current_target() != "win32-x64" or machine_matches_binary(Path(sys.executable), "win32-x64") is not True:
        raise ValueError("Native Windows x64 interpreter required")
    if args.command == "build":
        build(ROOT, root, commit)
        return
    selection = document(root / "private/selection.json")
    proof = verify_installed(Path(selection["image"]), root / "smoke/install", commit, selection["identity"])
    if proof["image"] != document(root / "public/build.json")["image"]:
        raise ValueError("Reference image changed after build")
    write(root / "private/installed.json", proof)


if __name__ == "__main__":
    main()
