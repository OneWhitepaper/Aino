"""Retired Code requests cannot mutate history or admit a turn through the owner."""
from dataclasses import asdict

import pytest

from gateway.session_contract import SessionRef
from gateway.session_local import commit_local_session, stage_local_session
from gateway.session_policy import build_policy
from tests.fixtures.storage_seed import seed_messages, seed_session
from tests.gateway.test_session_create_tier_cwd import _owner

pytestmark = pytest.mark.usefixtures('authority_cwd_in_tmp')


def _seed_code(authority, connection, cwd, kind):
    if kind == 'canonical':
        from dataclasses import replace
        policy = build_policy({'source': 'gui', 'cwd': str(cwd), 'model': 'm', 'toolsets': []}, {})
        receipt = stage_local_session(authority, connection.actor, {'request_id': 'old-code'}, trusted_policy=policy)
        receipt['policy'] = asdict(replace(policy, execution_mode='code'))
        commit_local_session(authority.persistence, epoch=authority.epoch, receipt=receipt)
        sid = receipt['session_id']
    else:
        sid = 'old-code'
        metadata = ({'execution_mode': 'code', 'cwd': str(cwd)} if kind == 'legacy' else
                    {'gateway_runtime': {'provider': 'openai', 'api_mode': 'codex_app_server'}})
        seed_session(authority.persistence, sid, 'desktop', model='m', cwd=str(cwd), model_config=metadata)
    seed_messages(authority.persistence, sid, {'role': 'user', 'content': 'edit file'},
                  {'role': 'assistant', 'content': 'historic answer'})
    return sid


def _assert_retired(response):
    assert response['error']['data']['reason'] == 'code_mode_retired', response
    assert 'read-only' in response['error']['message']
    assert 'Work' in response['error']['message']


@pytest.mark.asyncio
@pytest.mark.parametrize('mode', ['code', 'projectless'])
async def test_new_code_refused_before_workspace_or_binding(tmp_path, monkeypatch, mode):
    home = tmp_path / 'home'
    store, _, authority, connection = _owner(home, monkeypatch, {'model': {'default': 'm'}})
    try:
        params = {'source': 'gui', 'request_id': 'new', 'execution_mode': 'code', 'model': 'm', 'toolsets': []}
        if mode == 'code':
            params.update(cwd=str(tmp_path), cwd_explicit=True)
        response = await connection.dispatch({'id': 'new', 'method': 'session.create', 'params': params})
        _assert_retired(response)
        assert not (home / 'code').exists()
        assert not authority.persistence.bindings.list_lineages()
    finally:
        await connection.close()
        store.close_all_db_handles()


@pytest.mark.asyncio
@pytest.mark.parametrize('kind', ['canonical', 'legacy', 'app_server'])
@pytest.mark.parametrize('action', ['resume', 'submit', 'rewind', 'reset', 'compress', 'branch', 'model'])
async def test_old_code_refuses_execution_and_edits_without_touching_history(tmp_path, monkeypatch, kind, action):
    store, _, authority, connection = _owner(tmp_path / 'home', monkeypatch, {'model': {'default': 'm'}})
    try:
        from gateway.session_local_migration import bind_native_transport
        bind_native_transport(authority, connection.actor, {'provider': 'local',
            'profile_id': authority.profile_id, 'instance_id': authority.instance_id})
        sid = _seed_code(authority, connection, tmp_path, kind)
        output = tmp_path / 'keep.txt'
        output.write_text('historical file')
        before = authority.persistence.sessions.get(sid)
        history = authority.persistence.messages.read_transcript(sid)
        bindings = authority.persistence.bindings.binding_marks(sid)
        if action == 'resume':
            response = await connection.dispatch({'id': action, 'method': 'session.resume', 'params': {'session_id': sid}})
        elif action == 'submit':
            from gateway.session_contract import Submission
            from persistence.core.errors import AuthorityRefusal
            # Runtime API callers use the authority directly, without the WS adapter.
            with pytest.raises(AuthorityRefusal) as error:
                await authority.submit(connection.actor, Submission('retry', SessionRef(authority.profile_id, sid),
                    {'text': 'retry the edit'}, 'queue'))
            assert error.value.reason == 'code_mode_retired'
            response = {'error': {'data': {'reason': error.value.reason},
                                  'message': getattr(error.value, 'wire_message', str(error.value))}}
        else:
            response = await connection.dispatch({'id': action, 'method': 'session.mutate', 'params': {
                'session_id': sid, 'request_id': action, 'expected_revision': 0, 'expected_generation': 0,
                'operation': action, 'payload': {}}})
        _assert_retired(response)
        assert authority.persistence.messages.read_transcript(sid) == history
        assert authority.persistence.sessions.get(sid) == before
        assert authority.persistence.bindings.binding_marks(sid) == bindings
        assert not authority.persistence.admissions.list(session_id=sid)
        assert output.read_text() == 'historical file'
    finally:
        await connection.close()
        store.close_all_db_handles()
