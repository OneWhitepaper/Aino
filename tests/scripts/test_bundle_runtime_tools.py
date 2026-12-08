"""Desktop staging ships Hermes without acquiring the retired coding engine."""

import pytest

from pm.lock import Facts, Lockfile
from pm.store import ALL_TARGETS
from scripts.bundles import native


@pytest.mark.parametrize("target", ALL_TARGETS)
def test_bundle_plan_requires_python_without_requesting_a_standalone_engine(target, tmp_path, monkeypatch):
    names = native._bundle_package_names(target)
    assert {"python", "uv"} <= set(names)
    assert "codex" not in names

    monkeypatch.setattr(native, "_lockfile", lambda: Lockfile(tmp_path / "missing-lock.json"))
    assert native._bundle_package_names(target) == ["python"]


def test_reused_bundle_store_drops_retired_engine_without_touching_user_install(tmp_path):
    staged = tmp_path / "payload-tools"
    user = tmp_path / "user-tools"
    target = native.current_target()
    for store in (staged, user):
        engine = store / f"codex-0.167.2-{target}"
        engine.mkdir(parents=True)
        (engine / "codex").write_bytes(b"user installed tool")
        Facts(store / "facts.json").record("codex", "0.167.2", engine.name, {}, store,
                                          target=target, artifacts=["a" * 64], digest="fixture")
    user_facts = (user / "facts.json").read_bytes()
    python = staged / "python-fixture"
    python.mkdir()
    (python / "python").write_bytes(b"Hermes interpreter")
    Facts(staged / "facts.json").record("python", "fixture", python.name, {}, staged,
                                        target=target, artifacts=["b" * 64], digest="fixture")

    native.prune_staged_store(staged, native._bundle_package_names(target))

    assert Facts(staged / "facts.json").get("codex") is None
    assert not (staged / f"codex-0.167.2-{target}").exists()
    assert (python / "python").read_bytes() == b"Hermes interpreter"
    assert (user / "facts.json").read_bytes() == user_facts
    assert (user / f"codex-0.167.2-{target}/codex").read_bytes() == b"user installed tool"
