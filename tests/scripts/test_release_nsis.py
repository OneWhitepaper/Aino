"""NSIS releases keep their own provenance, native acceptance and mutable scope."""
import base64
import hashlib
import json
from pathlib import Path

import pytest

from scripts.bundles import release_artifacts
from scripts.releases import handoff, lanes, stable, sequencer

TAG = 'v1.2.3'
CLAIM = 'rc.1-v1.2.3'
COMMIT = 'a' * 40
OBJECT = 'b' * 40
BASE = 'https://downloads.example.test'
NAME = 'AinoBundled-1.2.3-win-x64-nsis.exe'
LANE = 'windows-nsis-x64'
HANDOFF = 'win32-nsis-x64'
TARGET = 'windows/nsis/x64'


def test_nsis_is_stable_opt_in_and_never_uses_msix_jobs():
    assert LANE in lanes.NAMES
    for policy in lanes.POLICIES:
        assert LANE not in lanes.select(policy=policy)
    chosen = lanes.select(only=[LANE])
    assert lanes.targets(chosen) == {TARGET}
    assert lanes.handoffs(chosen, (HANDOFF, 'win32-x64', 'windows-universal')) == (HANDOFF,)
    assert lanes.has_bundles(chosen)
    assert not lanes.advances_desktop(chosen)
    jobs = lanes.jobs_to_run(chosen)
    assert jobs['candidates-win32-nsis-x64']
    assert not jobs['publish-bundles']
    assert not jobs['candidates-win32-x64']
    assert not jobs['candidates-win32-bundle']
    for policy in ('canary', 'commit'):
        with pytest.raises(ValueError, match='cannot run'):
            lanes.select(only=[LANE], policy=policy)


@pytest.mark.parametrize('other', ['windows', 'windows-store', 'macos-arm64', 'docker'])
def test_nsis_claim_cannot_mix_production_scopes(other):
    with pytest.raises(ValueError, match='NSIS.*separate'):
        lanes.select(only=[LANE, other])
    metadata = {'schema': 1, 'version': '1.2.3', 'attempt': 1, 'commit': COMMIT,
                'autopublish': False, 'claimEpoch': 1790000000,
                'lanesRevision': lanes.LANES_REVISION, 'lanes': sorted([LANE, other])}
    with pytest.raises(ValueError):
        stable.validate_claim(metadata, version='1.2.3', attempt=1, commit=COMMIT)


def test_generic_handoff_cannot_attest_nsis_format(tmp_path):
    package = tmp_path / NAME
    package.write_bytes(b'MZfixture')
    with pytest.raises(ValueError, match='NSIS.*format'):
        handoff.stage(CLAIM, COMMIT, HANDOFF, tmp_path, [NAME])


def candidate():
    body = b'MZinstaller fixture bytes'
    artifact = {'url': f'{BASE}/releases/tag/{CLAIM}/{NAME}', 'size': len(body),
                'sha256': hashlib.sha256(body).hexdigest(),
                'sha512': base64.b64encode(hashlib.sha512(body).digest()).decode()}
    stamp = {'source': 'build', 'tag': TAG, 'commit': COMMIT, 'baseVersion': '1.2.3',
             'windowsInstaller': 'nsis', 'updateMechanism': 'electron-updater'}
    row = {'platform': 'windows', 'arch': 'x64', 'format': 'nsis', 'tag': TAG,
           'commit': COMMIT, 'version': '1.2.3', 'identity': 'com.ablankpaper.aino-bundled',
           'authenticode': 'unsigned', 'artifact': artifact, 'stamp': stamp}
    acceptance = {'schema': 1, 'kind': 'windows-nsis-native-acceptance',
                  'status': 'accepted', 'platform': 'windows', 'arch': 'x64', 'format': 'nsis',
                  'version': '1.2.3', 'commit': COMMIT, 'claimTag': CLAIM,
                  'claimObject': OBJECT, 'artifact': {'path': NAME, **{k: v for k, v in artifact.items() if k != 'url'}},
                  'authenticode': 'unsigned', 'installedStamp': stamp,
                  'native': {'platform': 'win32', 'arch': 'x64', 'standardUser': True},
                  'checks': {key: 'passed' for key in (
                      'full-payload-install', 'old-to-new-update', 'automatic-relaunch',
                      'work-turn', 'code-turn', 'history-preserved', 'failure-recovery',
                      'uninstall-preserves-data')}}
    acceptance_bytes = (json.dumps(acceptance, sort_keys=True, indent=2) + '\n').encode()
    manifest = {'schema': 2, 'tag': TAG, 'commit': COMMIT, 'archive': CLAIM,
                'claimObject': OBJECT, 'releaseEpoch': 1790000000, 'format': 'nsis',
                'packages': [row], 'files': [{'path': NAME, **artifact}],
                'acceptance': acceptance,
                'acceptanceSha256': hashlib.sha256(acceptance_bytes).hexdigest()}
    return manifest, body, acceptance_bytes


def test_nsis_candidates_require_native_acceptance_bound_to_installer():
    manifest, _, _ = candidate()
    rows = stable.validate_candidates(manifest, TAG, COMMIT, BASE, archive=CLAIM)
    assert set(rows) == {TARGET}
    assert stable.validate_receipt(manifest, HANDOFF, TAG, COMMIT, BASE, archive=CLAIM) == rows
    stable.require_targets_match_claim(manifest, [LANE])
    stable.require_smokes_match_claim(manifest, [LANE])


@pytest.mark.parametrize('mutation', [
    lambda m: m.pop('acceptance'),
    lambda m: m.update(acceptanceSha256='0' * 64),
    lambda m: m['acceptance'].update(status='built'),
    lambda m: m['acceptance'].update(schema=True),
    lambda m: m['acceptance'].update(commit='c' * 40),
    lambda m: m['acceptance'].update(claimObject='c' * 40),
    lambda m: m['acceptance']['artifact'].update(sha256='0' * 64),
    lambda m: m['acceptance']['checks'].update(**{'old-to-new-update': 'skipped'}),
    lambda m: m['acceptance']['native'].update(standardUser=False),
    lambda m: m['packages'][0].update(format='zip'),
    lambda m: m['packages'][0]['artifact'].update(size=True),
    lambda m: m['packages'][0]['artifact'].update(sha512='bad'),
    lambda m: m['packages'][0]['stamp'].update(commit='c' * 40),
    lambda m: m['files'][0].update(sha256='0' * 64),
    lambda m: m.update(tag='canary.20261205T120000Z-v1.2.3'),
])
def test_unaccepted_or_wrong_nsis_candidates_fail_closed(mutation):
    manifest, _, _ = candidate()
    mutation(manifest)
    if manifest.get('acceptance') is not None and manifest.get('acceptanceSha256') != '0' * 64:
        # Keep the checksum valid so receipt-semantic failures cannot hide behind it.
        raw = (json.dumps(manifest['acceptance'], sort_keys=True, indent=2) + '\n').encode()
        manifest['acceptanceSha256'] = hashlib.sha256(raw).hexdigest()
    with pytest.raises(ValueError):
        stable.validate_candidates(manifest, TAG, COMMIT, BASE, archive=CLAIM)


@pytest.mark.parametrize('operation', ['publish', 'promote'])
def test_shared_publication_rejects_nsis_before_any_transport(tmp_path, operation):
    manifest, _, _ = candidate()
    with pytest.raises(ValueError, match='NSIS.*dedicated'):
        getattr(release_artifacts, operation)(manifest, tmp_path, BASE)


@pytest.mark.parametrize('state', ['running', 'green', 'published', 'burned'])
def test_sequencer_refuses_explicit_nsis_request_before_retry_or_retarget(monkeypatch, state):
    calls = []
    record = {'version': '1.2.3', 'lanes': [LANE], 'state': state,
              'retry': {'run_id': 123, 'attempt': 1}, 'needs_retarget': state != 'burned'}
    monkeypatch.setattr(sequencer, 'discover', lambda *args: [record])
    with pytest.raises(ValueError, match='NSIS.*dedicated'):
        sequencer.reconcile({'GITHUB_REPOSITORY': 'OneWhitepaper/Aino', 'REQUESTED_VERSION': '1.2.3'},
                            run=lambda args: calls.append(args) or '', read_head=lambda: None,
                            advance_head=lambda record: pytest.fail('NSIS advanced a shared head'))
    assert calls == []


def test_final_tag_cannot_be_written_by_shared_publisher():
    calls = []
    with pytest.raises(ValueError, match='NSIS.*dedicated'):
        stable.publish_attempt({'lanes': [LANE]}, repository='OneWhitepaper/Aino',
                               run=lambda args: calls.append(args), read_archive=lambda *args: b'')
    assert calls == []


def test_local_nsis_build_receipt_and_handoff_do_not_imply_acceptance(tmp_path):
    manifest, body, _ = candidate()
    (tmp_path / NAME).write_bytes(body)
    stamp = tmp_path / 'build-stamp.json'
    stamp.write_text(json.dumps(manifest['packages'][0]['stamp']))
    out = tmp_path / 'metadata-windows-nsis-x64.json'
    release_artifacts.record('windows', 'x64', tmp_path, TAG, COMMIT, out,
                             package_format='nsis', archive=CLAIM, claim_object=OBJECT,
                             stamp_file=stamp, authenticode_probe=lambda _: 'NotSigned')
    built = json.loads(out.read_text())
    assert built['status'] == 'built'
    assert built['artifact'] == manifest['acceptance']['artifact']
    assert built['claimObject'] == OBJECT
    local = tmp_path / 'handoff-win32-nsis-x64.json'
    handoff.main(['record', '--tag', CLAIM, '--commit', COMMIT, '--name', HANDOFF,
                  '--format', 'nsis', '--root', str(tmp_path), '--include', NAME,
                  '--include', out.name, '--out', str(local)])
    receipt = json.loads(local.read_text())
    assert receipt['format'] == 'nsis'
    assert {row['path'] for row in receipt['files']} == {NAME, out.name}
    handoff.validate_receipt(receipt, CLAIM, COMMIT, HANDOFF)
    with pytest.raises(ValueError, match='native acceptance'):
        release_artifacts.assemble(tmp_path, TAG, COMMIT, BASE, tmp_path / 'candidate.json',
                                   smoke_results={}, release_epoch=1790000000, archive=CLAIM,
                                   lanes=[LANE], claim_object=OBJECT)


@pytest.mark.parametrize("metadata_encoding", ["utf-8", "utf-8-sig"])
def test_nsis_assembly_binds_build_and_native_receipts(tmp_path, monkeypatch, metadata_encoding):
    manifest, body, native_bytes = candidate()
    (tmp_path / NAME).write_bytes(body)
    stamp = tmp_path / 'stamp.json'
    stamp.write_text(json.dumps(manifest['packages'][0]['stamp']))
    out = tmp_path / 'metadata-windows-nsis-x64.json'
    release_artifacts.record('windows', 'x64', tmp_path, TAG, COMMIT, out,
                             package_format='nsis', archive=CLAIM, claim_object=OBJECT,
                             stamp_file=stamp, authenticode_probe=lambda _: 'NotSigned')
    (tmp_path / 'nsis-acceptance.json').write_bytes(native_bytes)
    handoff.main(['record', '--tag', CLAIM, '--commit', COMMIT, '--name', HANDOFF,
                  '--format', 'nsis', '--root', str(tmp_path), '--include', NAME,
                  '--include', out.name, '--include', 'nsis-acceptance.json',
                  '--out', str(tmp_path / 'handoff-win32-nsis-x64.json')])
    # PowerShell-authored handoff and build metadata may carry a UTF-8 BOM.
    # Re-record after metadata encoding changes so the real receipt pins its bytes.
    out.write_text(out.read_text(encoding='utf-8-sig'), encoding=metadata_encoding)
    handoff.main(['record', '--tag', CLAIM, '--commit', COMMIT, '--name', HANDOFF,
                  '--format', 'nsis', '--root', str(tmp_path), '--include', NAME,
                  '--include', out.name, '--include', 'nsis-acceptance.json',
                  '--out', str(tmp_path / 'handoff-win32-nsis-x64.json')])
    local_handoff = tmp_path / 'handoff-win32-nsis-x64.json'
    local_handoff.write_text(local_handoff.read_text(encoding='utf-8-sig'), encoding=metadata_encoding)
    writes = []
    monkeypatch.setattr('scripts.releases.r2.put', lambda **kwargs: writes.append(kwargs))
    result = release_artifacts.assemble(tmp_path, TAG, COMMIT, BASE, tmp_path / 'candidate.json',
                                        smoke_results={}, release_epoch=1790000000, archive=CLAIM,
                                        lanes=[LANE], claim_object=OBJECT)
    stable.validate_candidates(result, TAG, COMMIT, BASE, archive=CLAIM)
    assert result['acceptanceSha256'] == hashlib.sha256(native_bytes).hexdigest()
    assert [(row['tag'], row['key'], row['immutable']) for row in writes] == [(CLAIM, 'release-candidates.json', True)]
    # A native harness accepting different bytes cannot authorize the staged artifact.
    (tmp_path / 'nsis-acceptance.json').write_text('{}')
    writes.clear()
    with pytest.raises(ValueError, match='digest'):
        release_artifacts.assemble(tmp_path, TAG, COMMIT, BASE, tmp_path / 'bad.json',
                                   smoke_results={}, release_epoch=1790000000, archive=CLAIM,
                                   lanes=[LANE], claim_object=OBJECT)
    assert not writes


def test_record_nsis_rejects_missing_native_signature_probe_or_changed_bytes(tmp_path):
    manifest, body, _ = candidate()
    stamp = tmp_path / 'stamp.json'
    stamp.write_text(json.dumps(manifest['packages'][0]['stamp']))
    (tmp_path / NAME).write_bytes(body)
    with pytest.raises(ValueError, match='Authenticode'):
        release_artifacts.record('windows', 'x64', tmp_path, TAG, COMMIT, tmp_path / 'out.json',
                                 package_format='nsis', archive=CLAIM, claim_object=OBJECT,
                                 stamp_file=stamp, authenticode_probe=lambda _: 'HashMismatch')


def test_nsis_candidate_workflow_is_read_only_and_default_graph_uses_msix():
    from ruamel.yaml import YAML
    from tests.ci.desktop_release_roles import gate

    workflow = YAML(typ='safe').load((Path(__file__).resolve().parents[2] / '.github/workflows/windows-nsis-release-candidate.yml').read_text())
    assert workflow['permissions'] == {'contents': 'read'}
    assert 'workflow_dispatch' not in workflow['on']
    for job in workflow['jobs'].values():
        assert job.get('environment') is None
        assert 'secrets' not in job
        assert job.get('permissions', workflow['permissions']) == {'contents': 'read'}
    graph = YAML(typ='safe').load((Path(__file__).resolve().parents[2] / '.github/workflows/stable-release.yml').read_text())['jobs']
    job = graph['candidates-win32-nsis-x64']
    for chosen, expected in ((lanes.DEFAULT, False), ({LANE}, True)):
        needs = {'admit': {'result': 'success', 'outputs': {'jobs': json.dumps(lanes.jobs_to_run(chosen))}}}
        assert gate(job['if'], {}, needs) == expected
    assert job['permissions'] == {'contents': 'read'} and 'secrets' not in job


def test_candidate_claim_custody_requires_the_nsis_lane():
    from scripts.releases import nsis

    metadata = {'schema': 1, 'version': '1.2.3', 'attempt': 1, 'commit': COMMIT,
                'autopublish': False, 'claimEpoch': 1790000000,
                'lanesRevision': lanes.LANES_REVISION, 'lanes': [LANE]}
    def run(args):
        if args[:2] == ['git', 'ls-remote']:
            return f'{OBJECT}\trefs/tags/{CLAIM}\n{COMMIT}\trefs/tags/{CLAIM}^{{}}'
        if args[:2] == ['git', 'cat-file']:
            return 'tag'
        if args[:2] == ['git', 'tag']:
            return json.dumps(metadata)
        if args[-1] == 'HEAD':
            return COMMIT
        if args[-1].endswith('^{commit}'):
            return COMMIT
        return OBJECT
    assert nsis.admit_build_claim(TAG, COMMIT, CLAIM, OBJECT, run=run)['claimEpoch'] == 1790000000
    metadata['lanes'] = ['windows']
    with pytest.raises(ValueError, match='NSIS'):
        nsis.admit_build_claim(TAG, COMMIT, CLAIM, OBJECT, run=run)
