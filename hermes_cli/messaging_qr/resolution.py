"""Resolve native QR setup, or the Aino adapter for a supported catalog pin.

The catalog plugins own the SDK and protocol. These bindings keep the
desktop's existing non-interactive setup until the plugins expose callbacks.
"""

from __future__ import annotations

from dataclasses import dataclass
from functools import partial
from importlib import import_module
from pathlib import Path
import sys
from typing import Awaitable, Callable

from hermes_cli.messaging_qr import feishu, qqbot, weixin


@dataclass(frozen=True)
class OnboardingCallbacks:
    onboarding_start: Callable[[str], Awaitable[dict]]
    onboarding_poll: Callable[[str, dict], Awaitable[dict]]
    onboarding_apply: Callable[[str, dict], dict]


_OFFICIAL_REPO = "https://github.com/NousResearch/hermes-official-plugins"
# The live catalog's e4bebe2 repin changed only tests in these two plugin
# subdirectories; their runtime files match the original release pins.
_LIVE_TEST_ONLY_REPIN = "e4bebe24b33aabd1680aec8409b6d79699b3a8d0"
_LEGACY = {
    "feishu": ({"5704038b05eb6ff476036b2eef03c02aed6a91c6", _LIVE_TEST_ONLY_REPIN}, feishu, "adapter"),
    "qqbot": ({"38452528e1d9dc5fa4e09c2ca66efbe9431257c1", _LIVE_TEST_ONLY_REPIN}, qqbot, "onboard"),
    "weixin": ({"d491bd91ef74d7e8791b1dda7d9600ca1a26add5"}, weixin, "adapter"),
}


def onboarding_callbacks(entry) -> OnboardingCallbacks | None:
    """Use native callbacks where present; never mix native and legacy state."""
    if entry is None:
        return None
    native = (entry.onboarding_start, entry.onboarding_poll, entry.onboarding_apply)
    if all(native):
        return OnboardingCallbacks(*native)
    if any(native) or entry.name not in _LEGACY or entry.source != "plugin":
        return None

    from hermes_cli.plugins_cmd_catalog import catalog_install_record

    # Inspect only the adapter selected by the bound profile's normal discovery.
    # The compatibility code uses private upstream helpers, so only enable it
    # for the tested catalog revisions, not arbitrary or newly re-pinned code.
    adapter = sys.modules.get(getattr(entry.adapter_factory, "__module__", ""))
    if not adapter or not getattr(adapter, "__file__", None):
        return None
    package_dir = Path(adapter.__file__).resolve().parent
    pins, api, module = _LEGACY[entry.name]
    record = catalog_install_record(package_dir)
    if not record or record["catalog_name"] != entry.name or record["tier"] != "official":
        return None
    if str(record["repo"]).rstrip("/").removesuffix(".git") != _OFFICIAL_REPO or record["sha"] not in pins:
        return None
    try:
        transport = adapter if module == "adapter" else import_module(f"{adapter.__package__}.{module}")
    except ImportError:
        # An optional plugin dependency is missing. Keep the messaging list usable.
        return None
    return OnboardingCallbacks(partial(api.start, transport), partial(api.poll, transport), partial(api.apply, transport))
