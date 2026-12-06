"""Build two disposable update fixtures with local-only tags and ephemeral trust."""
from __future__ import annotations

from datetime import UTC, datetime
import json
import os
from pathlib import Path
import re
import subprocess
import sys

from pm.filesystem import remove_tree
from scripts.releases.nsis_candidate import ROOT, document, write
from scripts.releases.versioning import attempt_ref


# Four-digit majors are reserved by the release tooling for historical CalVer.
VERSIONS = ("990.0.1", "990.0.2")
HOST = "https://aino-nsis-update.invalid"
APP_ID = "com.ablankpaper.aino-bundled"
KEY_ID = "ephemeral-ci-only"


def call(argv: list[str], env: dict[str, str], *, result: bool = False) -> str:
    return (subprocess.run(argv, cwd=ROOT, env=env, capture_output=result, text=True, encoding="utf-8",
                           check=True, timeout=3 * 60 * 60).stdout or "").strip()


def build_pair(env: dict[str, str], base: str, workspace: Path, output: Path) -> dict:
    versioned = {}
    for version in VERSIONS:
        claim = attempt_ref(version, 1)
        call(["git", "tag", "-a", claim, "-m", "LOCAL TEST ONLY: ephemeral NSIS acceptance"], env)
        claim_object = call(["git", "rev-parse", f"refs/tags/{claim}"], env, result=True)
        directory = workspace / version
        desktop = [sys.executable, "scripts/bundles/desktop.py"]
        selection = {**env, "RELEASE_CLAIM_TAG": claim, "RELEASE_CLAIM_OBJECT": claim_object}
        try:
            call([*desktop, "--tag", f"v{version}", "--release-commit", base, "--windows-nsis", "--variant",
                  "bundled", "--prepare-only", "--clean", "--work", str(directory)], selection)
            build = output / version
            call([*desktop, "--prepared", str(directory / "prepared.json"), "--", "--publish=never",
                  f"-c.directories.output={build}"], selection)
            installer = build / f"AinoBundled-{version}-win-x64-nsis.exe"
            if not installer.is_file() or installer.stat().st_size == 0:
                raise ValueError("The complete local test installer was not produced")
            stamp = document(build / "win-unpacked/resources/install-stamp.json")
            if (stamp.get("commit") != base or stamp.get("displayVersion") != version
                    or stamp.get("windowsInstaller") != "nsis" or stamp.get("updateMechanism") != "electron-updater"):
                raise ValueError("The fixture did not build as an updater-enabled Windows installer")
            remove_tree(build / "win-unpacked")
            versioned[version] = {"version": version, "installer": str(installer), "claimObject": claim_object}
        finally:
            call(["git", "tag", "-d", claim], env)
    return versioned


def main() -> None:
    event = document(Path(os.environ["GITHUB_EVENT_PATH"]))
    repo = event.get("repository", {})
    if (os.environ.get("GITHUB_ACTIONS") != "true" or os.environ.get("RUNNER_OS") != "Windows"
            or os.environ.get("RUNNER_ENVIRONMENT") != "github-hosted" or repo.get("full_name") != "OneWhitepaper/Aino"
            or repo.get("private") is not False
            or os.environ.get("GITHUB_REF") != "refs/heads/codex/windows-x64-nsis-update-e2e-20261206"):
        raise ValueError("Refusing to prepare the local test versions outside the dedicated Windows validation")
    from pm.store import current_target
    if current_target() != "win32-x64":
        raise ValueError("A native Windows x64 runner is required")
    env = {k: v for k, v in os.environ.items() if not k.startswith(("AZURE_", "CSC_", "WIN_CSC_", "CLOUDFLARE_", "RELEASE_CLAIM_"))}
    identity = "aino-nsis-local-fixture"
    env.update(GIT_AUTHOR_NAME=identity, GIT_COMMITTER_NAME=identity,
               GIT_AUTHOR_EMAIL="nsis-fixtures@localhost", GIT_COMMITTER_EMAIL="nsis-fixtures@localhost",
               CSC_IDENTITY_AUTO_DISCOVERY="false")
    if call(["git", "rev-parse", "HEAD"], env, result=True) != os.environ["GITHUB_SHA"]:
        raise ValueError("The CI fixture generator requires its exact workflow checkout")
    root = Path(os.environ["RUNNER_TEMP"]).resolve() / "aino-nsis-upgrade"
    root.mkdir(exist_ok=False)
    private = root / "signing-private.pem"
    key = call(["node", "-e", "const {privateKey,publicKey}=require('node:crypto').generateKeyPairSync('ed25519');"
                "require('node:fs').writeFileSync(process.argv[1],privateKey.export({format:'pem',type:'pkcs8'}),{flag:'wx'});"
                "process.stdout.write(publicKey.export({format:'pem',type:'spki'}))", str(private)], env, result=True)
    if not key.startswith("-----BEGIN PUBLIC KEY-----"):
        raise ValueError("Ephemeral fixture key not generated")
    trust = "apps/desktop/electron/updater/nsis-trust.json"
    write(ROOT / trust, {"publicBase": HOST, "appId": APP_ID, "keys": {KEY_ID: key + "\n"}})
    call(["git", "add", "--", trust], env)
    call(["git", "-c", "core.hooksPath=NUL", "-c", "commit.gpgsign=false", "commit", "-m",
          "Local NSIS test trust: never publish"], env)
    base = call(["git", "rev-parse", "HEAD"], env, result=True)
    if not re.fullmatch(r"[a-f0-9]{40}", base) or base == os.environ["GITHUB_SHA"]:
        raise ValueError("The unpublishable fixture revision is missing")
    epoch = datetime.now(UTC).isoformat(timespec="seconds")
    prepared = build_pair({**env, "GIT_COMMITTER_DATE": epoch}, base, root / "work", root / "sealed")
    write(root / "private-setup.json", {"appId": APP_ID, "privateKeyFile": str(private), "commit": base,
                                         "old": prepared[VERSIONS[0]], "new": prepared[VERSIONS[1]]})


if __name__ == "__main__":
    main()
