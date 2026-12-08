"""The native desktop packages a release builds, defined once.

A target is an (electron platform, arch) pair. Every other spelling derives from
it: the build leg and handoff name ``<platform>-<arch>``, and the manifest row
platform (``macos`` / ``windows``). Aino retains both Apple Silicon and Intel macOS builds.
"""
from __future__ import annotations

TARGETS = (("darwin", "arm64"), ("darwin", "x64"), ("win32", "arm64"), ("win32", "x64"))
MANIFEST_PLATFORM = {"darwin": "macos", "win32": "windows"}
# Manifest rows name the platform as macos/windows.
MANIFEST_TARGETS = tuple((MANIFEST_PLATFORM[platform], arch) for platform, arch in TARGETS)
# One staged handoff per target, plus the universal Windows bundle assembled from both arches.
NATIVE_LEGS = (*(f"{platform}-{arch}" for platform, arch in TARGETS), "windows-universal")


def manifest_target(row: dict) -> str:
    """NSIS and MSIX never share a candidate target or acceptance receipt."""
    if row.get("format") == "nsis":
        return f"{row.get('platform')}/nsis/{row.get('arch')}"
    return f"{row.get('platform')}/{row.get('arch')}"
