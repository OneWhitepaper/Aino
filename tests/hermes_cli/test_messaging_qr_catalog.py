"""Desktop QR setup against registered catalog-shaped adapters and real profile storage."""

import json
from contextlib import nullcontext
from pathlib import Path
from types import ModuleType, SimpleNamespace
import sys
from unittest.mock import AsyncMock, Mock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from gateway.platform_registry import PlatformEntry, platform_registry
from hermes_cli.messaging_qr.resolution import onboarding_callbacks
from hermes_cli.web_routers import messaging_onboarding
from hermes_cli.web_server_messaging import _build_catalog_entry
from hermes_constants import get_hermes_home

_REPO = "https://github.com/NousResearch/hermes-official-plugins"
_PINS = {
    "feishu": "5704038b05eb6ff476036b2eef03c02aed6a91c6",
    "qqbot": "38452528e1d9dc5fa4e09c2ca66efbe9431257c1",
    "weixin": "d491bd91ef74d7e8791b1dda7d9600ca1a26add5",
}


def _registered_adapter(monkeypatch, platform, home):
    package_dir = home / "plugins" / platform
    package_dir.mkdir(parents=True)
    package_name = f"hermes_plugins.test_{platform}"
    adapter = ModuleType(f"{package_name}.adapter")
    adapter.__file__ = str(package_dir / "adapter.py")
    adapter.__package__ = package_name
    monkeypatch.setitem(sys.modules, adapter.__name__, adapter)
    factory = type("Adapter", (), {"__module__": adapter.__name__})

    if platform == "feishu":
        adapter._init_registration = Mock()
        adapter._begin_registration = Mock(return_value={
            "qr_url": "https://qr.example/scan", "device_code": "opaque-device", "expire_in": 300, "interval": 2,
        })
        adapter._accounts_base_url = Mock()
        adapter._post_registration = Mock(return_value={
            "client_id": "app", "client_secret": "opaque-secret", "user_info": {"open_id": "new-owner"},
        })
    elif platform == "qqbot":
        onboard = ModuleType(f"{package_name}.onboard")
        monkeypatch.setitem(sys.modules, onboard.__name__, onboard)
        onboard._create_bind_task = Mock(return_value=("task", "opaque-key"))
        onboard.build_connect_url = Mock(return_value="https://qr.example/scan")
        onboard.BindStatus = SimpleNamespace(EXPIRED=3, COMPLETED=2)
        onboard._poll_bind_result = Mock(return_value=(2, "app", "cipher", "new-owner"))
        onboard.decrypt_secret = Mock(return_value="opaque-secret")
    else:
        adapter.check_weixin_requirements = Mock(return_value=True)
        adapter._new_session = lambda: nullcontext()
        adapter._fetch_qr = AsyncMock(return_value=("opaque-qr", "https://qr.example/scan"))
        adapter._api_get = AsyncMock(return_value={
            "status": "confirmed", "ilink_bot_id": "app", "bot_token": "opaque-secret",
            "ilink_user_id": "new-owner",
        })
        adapter.ILINK_BASE_URL = "https://ilinkai.weixin.qq.com"
        adapter.EP_GET_QR_STATUS = "ilink/bot/get_qrcode_status"

        def save_account(home, *, account_id, **_):
            # Record the account chosen by the real apply callback; no network requests.
            (Path(home) / f"account-{account_id}").touch()

        adapter.save_weixin_account = save_account

    return PlatformEntry(name=platform, label=platform, adapter_factory=factory, check_fn=lambda: True,
                         source="plugin")


def _record_install(home, platform, *, sha=None):
    (home / "plugins" / ".install-metadata.json").write_text(json.dumps({
        platform: {"catalog": {"name": platform, "tier": "official", "repo": _REPO, "sha": sha or _PINS[platform]}},
    }), encoding="utf-8")


@pytest.mark.parametrize(("platform", "prefix", "secret_key"), [
    ("feishu", "FEISHU", "FEISHU_APP_SECRET"), ("qqbot", "QQ", "QQ_CLIENT_SECRET"),
    ("weixin", "WEIXIN", "WEIXIN_TOKEN"),
])
def test_desktop_uses_installed_pin_for_qr_without_switching_profiles(monkeypatch, platform, prefix, secret_key):
    from hermes_cli import profiles
    from hermes_cli.catalog_platform_listing import provided_platforms

    root = get_hermes_home()
    worker = root / "profiles" / "worker"
    worker.mkdir(parents=True)
    (worker / "config.yaml").write_text("model: {default: keep-model}\n", encoding="utf-8")
    (worker / ".env").write_text(f"{prefix}_ALLOWED_USERS=existing\n{prefix}_ALLOW_ALL_USERS=false\n", encoding="utf-8")
    (root / ".env").write_text("PRIVATE_MARKER=untouched\n", encoding="utf-8")
    entry = _registered_adapter(monkeypatch, platform, worker)
    _record_install(worker, platform)
    assert onboarding_callbacks(entry) is None  # no install record in the launch profile

    from hermes_cli.web_server_profiles import _config_profile_scope

    monkeypatch.setattr(profiles, "_get_default_hermes_home", lambda: root)
    monkeypatch.setattr(profiles, "_get_profiles_root", lambda: root / "profiles")
    monkeypatch.setattr(messaging_onboarding, "_pairings", {})
    monkeypatch.setattr("hermes_cli.catalog_platform_listing.refresh_platform_plugins", lambda: None)
    with _config_profile_scope("worker"):
        platform_registry.register(entry)
        assert platform in provided_platforms()
        assert _build_catalog_entry(platform, entry)["onboarding"] is True

    app = FastAPI()
    app.include_router(messaging_onboarding.router)
    base = f"/api/messaging/platforms/{platform}/onboarding"
    with TestClient(app) as client:
        start = client.post(f"{base}/start?profile=worker")
        assert start.status_code == 200
        assert "opaque-" not in start.text
        pairing = f"{base}/{start.json()['pairing_id']}"
        assert client.get(f"{pairing}?profile=default").status_code == 404
        poll = client.get(f"{pairing}?profile=worker")
        assert poll.json()["status"] == "ready"
        assert "opaque-" not in poll.text
        assert secret_key not in (worker / ".env").read_text()
        endpoint = f"{pairing}/apply?profile=worker"
        applied = client.post(endpoint)
        assert applied.json() == {"ok": True, "platform": platform, "needs_activation": True, "account_id": "app"}
        assert client.post(endpoint).json() == applied.json()

    saved = (worker / ".env").read_text()
    assert f"{secret_key}=opaque-secret" in saved
    assert f"{prefix}_ALLOWED_USERS=existing,new-owner" in saved
    assert f"{prefix}_ALLOW_ALL_USERS=false" in saved
    assert (root / ".env").read_text() == "PRIVATE_MARKER=untouched\n"
    assert "keep-model" in (worker / "config.yaml").read_text()
    if platform == "weixin":
        assert (worker / "account-app").is_file()


@pytest.mark.parametrize("platform", ["feishu", "qqbot"])
def test_current_live_catalog_repin_keeps_qr_available(monkeypatch, platform):
    home = get_hermes_home()
    entry = _registered_adapter(monkeypatch, platform, home)
    _record_install(home, platform, sha="e4bebe24b33aabd1680aec8409b6d79699b3a8d0")
    assert _build_catalog_entry(platform, entry)["onboarding"] is True


def test_unrecognized_catalog_revision_does_not_enable_legacy_qr(monkeypatch):
    home = get_hermes_home()
    entry = _registered_adapter(monkeypatch, "feishu", home)
    _record_install(home, "feishu", sha="a" * 40)
    assert onboarding_callbacks(entry) is None
    entry.onboarding_start = AsyncMock()
    entry.onboarding_poll = AsyncMock()
    entry.onboarding_apply = Mock()
    assert onboarding_callbacks(entry).onboarding_start is entry.onboarding_start
