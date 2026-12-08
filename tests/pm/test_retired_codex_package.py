"""Retiring Aino Code stops PM acquisition without removing installed tools."""

import os

import pytest

from pm import paths
from pm.build_operations import prepare_tools
from pm.lock import Facts, Lockfile
from pm.store import current_target


def test_standalone_engine_cannot_be_acquired_by_a_new_build(tmp_path, monkeypatch):
    pinned = Lockfile(paths.lockfile_path())
    monkeypatch.setattr(paths, "lockfile_path", lambda: tmp_path / "empty-lock.json")
    out = tmp_path / "payload-tools"
    with pytest.raises(KeyError, match="unknown package: codex"):
        prepare_tools(["codex"], out=out, target=current_target())
    assert not out.exists()
    assert pinned.version("codex") is None


def test_activation_ignores_retired_engine_facts_without_deleting_them(tmp_path, monkeypatch):
    from pm.install import activate

    store = tmp_path / "tools"
    engine = store / "codex-user-installed"
    engine.mkdir(parents=True)
    (engine / "codex").write_bytes(b"existing tool")
    monkeypatch.setenv("HERMES_RUNTIME_DIR", str(store))
    Facts(store / "facts.json").record("codex", "0.167.2", engine.name,
                                       {"PATH": [str(engine)]}, store,
                                       target=current_target(), artifacts=["a" * 64], digest="fixture")
    recorded = (store / "facts.json").read_bytes()
    monkeypatch.setenv("PATH", "")

    activate(allow_incomplete=True)

    assert str(engine) not in os.environ["PATH"]
    assert (store / "facts.json").read_bytes() == recorded
    assert (engine / "codex").read_bytes() == b"existing tool"
