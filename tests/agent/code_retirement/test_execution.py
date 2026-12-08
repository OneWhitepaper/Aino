"""Refuse retired independent engines before construction or any model work."""
from dataclasses import replace
from types import SimpleNamespace

import pytest

from persistence.core.errors import AuthorityRefusal


def test_explicit_app_server_refused_before_agent_initialization(monkeypatch):
    from agent.agent_init import init_agent
    monkeypatch.setattr('agent.agent_init._resolve_api_mode',
                        lambda *_: pytest.fail('retired engine reached provider routing'))
    with pytest.raises(AuthorityRefusal, match='code_mode_retired'):
        init_agent(SimpleNamespace(), api_mode='codex_app_server', api_key='unused', model='m')


@pytest.mark.parametrize(('mode', 'api_mode'), [('code', 'codex_responses'), ('work', 'codex_app_server')])
def test_restored_agent_refused_before_refresh_or_turn_preparation(monkeypatch, mode, api_mode):
    from agent.conversation_loop import _run_conversation_turn
    agent = SimpleNamespace(execution_mode=mode, api_mode=api_mode)
    monkeypatch.setattr('agent.conversation_loop.build_turn_context',
                        lambda *_args, **_kw: pytest.fail('retired engine reached turn preparation'))
    with pytest.raises(AuthorityRefusal, match='code_mode_retired'):
        _run_conversation_turn(agent, 'retry')
    assert vars(agent) == {'execution_mode': mode, 'api_mode': api_mode}


def test_code_managed_policy_refused_before_worker_route(tmp_path):
    from gateway.session_policy import build_policy
    from gateway.session_managed_worker import policy_if_managed
    from gateway.session_worker_construct import worker_route
    policy = replace(build_policy({'source': 'gui', 'cwd': str(tmp_path), 'model': 'm'}, {}), execution_mode='code')
    for operation in (lambda: policy_if_managed(policy), lambda: worker_route(policy, {})):
        with pytest.raises(AuthorityRefusal, match='code_mode_retired'):
            operation()


@pytest.mark.parametrize(('provider', 'api_mode', 'expected'), [
    ('openai', 'chat_completions', 'chat_completions'),
    ('openai', 'codex_responses', 'codex_responses'),
    ('openai-codex', None, 'codex_responses'),
])
def test_work_provider_modes_remain_supported(provider, api_mode, expected):
    from agent.agent_init import _resolve_api_mode
    agent = SimpleNamespace(provider=provider, _base_url_hostname='api.openai.com', _base_url_lower='', model='m')
    _resolve_api_mode(agent, api_mode, provider, 'https://api.openai.com/v1')
    assert agent.api_mode == expected


def test_work_real_agent_constructs_with_memory_disabled(tmp_path):
    from run_agent import AIAgent
    agent = AIAgent(model='gpt-5', provider='openai', api_mode='codex_responses', api_key='unused',
                    base_url='http://127.0.0.1:9/v1', enabled_toolsets=[], quiet_mode=True,
                    skip_memory=True, skip_context_files=True, skip_background_review=True, cwd=str(tmp_path))
    try:
        assert agent.api_mode == 'codex_responses'
        assert agent.provider == 'openai'
    finally:
        agent.close()
