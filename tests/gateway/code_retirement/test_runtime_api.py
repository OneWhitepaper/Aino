"""Runtime API requests cannot bind or bill against old Code sessions."""
import json
from types import SimpleNamespace

import pytest

from gateway.platforms.api_server import APIServerAdapter
from gateway.session_api_turn import admit_api_turn
from persistence.core.errors import AuthorityRefusal
from tests.fixtures.storage_seed import seed_messages, seed_session


@pytest.mark.parametrize('source', ['desktop', 'api_server'])
def test_api_admission_refuses_code_before_binding(api, owner, source):
    seed_session(owner.persistence, 'old-code', source, model_config={'execution_mode': 'code'})
    seed_messages(owner.persistence, 'old-code', {'role': 'assistant', 'content': 'preserved'})
    with pytest.raises(AuthorityRefusal, match='code_mode_retired'):
        admit_api_turn(api, session_id='old-code', user_message='retry', conversation_history=[])
    assert not owner.persistence.admissions.list(session_id='old-code')
    assert not owner.persistence.bindings.binding_marks('old-code').policy


@pytest.mark.asyncio
async def test_rest_session_chat_refuses_before_model_lock_write(api, owner, monkeypatch):
    seed_session(owner.persistence, 'old-code', 'desktop', model_config={'execution_mode': 'code'})
    monkeypatch.setattr(api, '_parse_session_key_header', lambda _: (None, None))
    response = await api._prepare_session_chat(SimpleNamespace(match_info={'session_id': 'old-code'}))
    context, error = response
    assert context is None
    assert error.status == 409
    assert json.loads(error.text)['error']['code'] == 'code_mode_retired'


def test_direct_api_agent_construction_refuses_code_before_provider(api, owner):
    seed_session(owner.persistence, 'old-code', 'desktop', model_config={'codex_thread_id': 'old-thread'})
    with pytest.raises(AuthorityRefusal, match='code_mode_retired'):
        APIServerAdapter._create_agent(api, session_id='old-code')


@pytest.mark.asyncio
@pytest.mark.parametrize('handler', ['_handle_fork_session', '_handle_session_model_lock'])
async def test_rest_code_mutations_refuse_before_reading_or_writing_body(api, owner, handler):
    seed_session(owner.persistence, 'old-code', 'desktop', model_config={'execution_mode': 'code'})
    row = owner.persistence.sessions.get('old-code')
    # Exercise the authenticated handler body; credentials are covered by the API route tests.
    response = await getattr(APIServerAdapter, handler).__wrapped__(
        api, SimpleNamespace(match_info={'session_id': 'old-code'}))
    assert response.status == 409
    assert json.loads(response.text)['error']['code'] == 'code_mode_retired'
    assert owner.persistence.sessions.get('old-code') == row
