"""The isolated update rehearsal must use versions that can actually be packaged."""
from __future__ import annotations

from scripts.bundles.desktop import release_version
from scripts.releases.nsis_update_fixture import VERSIONS
from scripts.releases.semver import compare
from scripts.releases.versioning import attempt_ref, parse_attempt_ref


def test_update_pair_can_be_built_with_local_stable_claims(tmp_path):
    old, new = VERSIONS
    assert compare(old, new) < 0
    for version in (old, new):
        assert release_version(tmp_path, f"v{version}") == version
        assert parse_attempt_ref(attempt_ref(version, 1)) == (version, 1)
