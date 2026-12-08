"""Read historical Code markers without permitting the retired independent executor."""
from collections.abc import Mapping
import json

from persistence.core.errors import AuthorityRefusal

CODE_RETIRED_MESSAGE = (
    'Aino Code has been retired. Its transcripts and files are read-only. Start a new Work chat to continue.'
)


def code_metadata(value):
    """Recognize persisted execution metadata; an openai-codex provider alone is ordinary Work."""
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except ValueError:
            return False
    if not isinstance(value, Mapping):
        return False
    return (value.get('execution_mode') == 'code'
            or value.get('api_mode') == 'codex_app_server'
            or value.get('openai_runtime') == 'codex_app_server'
            or bool(value.get('codex_thread_id'))
            or any(code_metadata(value.get(key)) for key in ('gateway_runtime', 'model', 'config_json', 'request_json')))


def code_mode_retired():
    error = AuthorityRefusal('code_mode_retired', field='execution_mode', detail=CODE_RETIRED_MESSAGE)
    error.wire_code = 4001
    error.wire_message = CODE_RETIRED_MESSAGE
    return error


def require_work_execution(*, execution_mode='work', api_mode=None, config=None):
    if execution_mode == 'code' or api_mode == 'codex_app_server' or code_metadata(config):
        raise code_mode_retired()
