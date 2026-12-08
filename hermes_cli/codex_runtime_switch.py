"""Retirement response for older /model --runtime clients; Hermes owns all new turns."""
from dataclasses import dataclass

from agent.code_retirement import CODE_RETIRED_MESSAGE


@dataclass
class CodexRuntimeStatus:
    success: bool
    new_value: str | None = None
    old_value: str | None = None
    message: str = ''
    requires_new_session: bool = False


def runtime_flag_args(model_args: str) -> str | None:
    tokens = (model_args or '').strip().split(None, 1)
    if not tokens or tokens[0].lower() != '--runtime':
        return None
    return tokens[1].strip() if len(tokens) > 1 else ''


def parse_args(arg_string: str) -> tuple[str | None, list[str]]:
    return None, [CODE_RETIRED_MESSAGE]


def get_current_runtime(config: dict) -> str:
    return 'auto'


def apply(config: dict, new_value: str | None, *, persist_callback=None) -> CodexRuntimeStatus:
    return CodexRuntimeStatus(success=False, message=CODE_RETIRED_MESSAGE)
