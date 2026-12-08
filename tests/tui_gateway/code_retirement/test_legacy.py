"""Legacy edit/retry/submit refuses before truncation or lazy agent construction."""
import threading

import pytest

from persistence_assembly import open_persistence, profile_scope
from tests.fixtures.storage_seed import seed_messages, seed_session
from tui_gateway import server


@pytest.mark.parametrize('metadata', [
    {'execution_mode': 'code'}, {'api_mode': 'codex_app_server'},
    {'gateway_runtime': {'api_mode': 'codex_app_server'}}, {'codex_thread_id': 'old-thread'},
])
@pytest.mark.parametrize('method', ['session.resume', 'prompt.submit'])
def test_legacy_code_refuses_before_build_or_truncation(tmp_path, monkeypatch, metadata, method):
    store = open_persistence(profile_scope(home=tmp_path))
    seed_session(store, 'old', 'desktop', model_config=metadata)
    seed_messages(store, 'old', {'role': 'user', 'content': 'old edit'},
                  {'role': 'assistant', 'content': 'old answer'})
    monkeypatch.setattr(server, '_hermes_home', tmp_path)
    monkeypatch.setattr(server, '_db', store)
    monkeypatch.setattr(server, '_sessions', {'live': {
        'session_key': 'old', 'history': [], 'history_lock': threading.Lock(), 'running': False, 'agent': None}})
    before = store.messages.read_transcript('old')
    row = store.sessions.get('old')
    try:
        params = {'session_id': 'old'} if method == 'session.resume' else {
            'session_id': 'live', 'text': 'retry edit', 'truncate_before_user_ordinal': 0, 'confirm_truncate': True}
        reply = server.handle_request({'id': 'request', 'method': method, 'params': params})
        assert reply['error']['data']['reason'] == 'code_mode_retired', reply
        assert 'read-only' in reply['error']['message']
        assert store.messages.read_transcript('old') == before
        assert store.sessions.get('old') == row
    finally:
        store.close()
