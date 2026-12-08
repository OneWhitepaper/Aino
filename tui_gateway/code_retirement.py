"""Guard legacy RPC writes before handler-side queues, truncation or lazy agent builds."""
from agent.code_retirement import code_metadata, code_mode_retired
from gateway.session_code_retirement import retired_code_session

_READ_METHODS = frozenset({'session.info', 'session.history', 'session.list', 'session.transcript',
                           'session.events.since', 'session.detach', 'session.close'})


def legacy_refusal(rid, method, params):
    from tui_gateway import server
    retired = code_metadata(params)
    sid = params.get('session_id')
    session = server._sessions.get(sid) if sid else None
    if session is not None:
        agent = session.get('agent')
        retired |= (code_metadata(session) or code_metadata(session.get('model_override'))
                    or getattr(agent, 'execution_mode', None) == 'code'
                    or getattr(agent, 'api_mode', None) == 'codex_app_server')
    if not retired and sid and method not in _READ_METHODS:
        with server._profile_db(params) as db, server._persistence_for(db) as store:
            if store is not None:
                retired = retired_code_session(store, session.get('session_key', sid) if session else sid)
    if retired and method not in _READ_METHODS:
        error = code_mode_retired()
        return server._err(rid, error.wire_code, error.wire_message,
                           {'reason': error.reason, 'field': error.field, 'detail': error.detail})
    return None
