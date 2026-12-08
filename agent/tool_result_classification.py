"""Terminal verdicts for managed tool operations."""

import json
import re
from typing import Any

from agent.managed_inference_errors import MANAGED_TOOL_TERMINAL_REASONS


def stamp_terminal_tool_failure(message: dict, result: Any) -> None:
    """Keep the terminal verdict outside tool content that can spill or gain hints."""
    data = result
    if isinstance(data, str):
        try:
            data = json.loads(data)
        except ValueError:
            return
    if not isinstance(data, dict) or data.get("success") is not False:
        return
    if reason := _terminal_failure_reason(data):
        failure = {"failure_reason": reason, "failure_retryable": False}
        if reason == "managed_image_service_error":
            if type(status := data.get("status_code")) is int and 500 <= status < 600:
                failure["status_code"] = status
            request_id = data.get("request_id")
            if isinstance(request_id, str) and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}", request_id):
                failure["request_id"] = request_id
        metadata = message.get("display_metadata")
        message["display_metadata"] = {
            **(metadata if isinstance(metadata, dict) else {}),
            "terminal_failure": failure,
        }


def terminal_tool_failure_reason(message: dict) -> str | None:
    failure = terminal_tool_failure(message)
    return failure["failure_reason"] if failure is not None else None


def terminal_tool_failure(message: dict) -> dict | None:
    metadata = message.get("display_metadata")
    failure = metadata.get("terminal_failure") if isinstance(metadata, dict) else None
    return failure if isinstance(failure, dict) and _terminal_failure_reason(failure) else None


def _terminal_failure_reason(failure: dict) -> str | None:
    reason = failure.get("failure_reason")
    if isinstance(reason, str) and reason in MANAGED_TOOL_TERMINAL_REASONS and failure.get("failure_retryable") is False:
        return reason
    return None
