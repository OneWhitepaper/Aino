"""Refuse Code execution from durable policy before adoption, admission or workers."""
from agent.code_retirement import code_metadata, code_mode_retired, require_work_execution
from gateway.session_persistence import authority_persistence


def retired_code_session(store, session_id):
    owner = store.bindings.lineage_owner(session_id)
    for sid in dict.fromkeys((session_id, owner)):
        row = store.sessions.get(sid)
        if row is not None and code_metadata(row.model_config):
            return True
    if not store.bindings.binding_marks(owner).policy:
        return False
    return code_metadata(store.bindings.receipt(owner).policy)


def require_session_work(authority, session_id):
    if retired_code_session(authority_persistence(authority), session_id):
        raise code_mode_retired()


def require_policy_work(policy):
    require_work_execution(execution_mode=policy.execution_mode, config=policy.config_json)
