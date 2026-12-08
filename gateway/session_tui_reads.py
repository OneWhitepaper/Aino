"""Main's TUI text for the session reads its sidecar answered itself: /status, /context.

On main the TUI's ``slash.exec`` never reached the messaging gateway's handlers: ``/status`` was
``session.status`` (``Hermes TUI Status``), ``/context`` was ``_format_live_context_output`` (the
conversation counts, then the desktop gauge's category table). A TUI session on the shared owner
gets the same lines here, read from the owner's live agent and stored row; every other surface keeps
the gateway's own handlers (``gateway/session_commands.py``). ``/cron``, the classic CLI's handler
that main's TUI ran in its slash worker, is gateway/session_cron_commands.py.
"""
from __future__ import annotations

import asyncio
import contextlib
from collections import Counter
from pathlib import Path

from gateway.session_persistence import authority_persistence
from persistence.core.errors import AuthorityRefusal
from persistence.conversation.messages import ConversationRequest

# The TUI surfaces whose /status and /context read as main's TUI sidecar did.
_TUI_SOURCES = frozenset({'tui'})


def tui_read(policy, name: str, arg: str):
    """The renderer for a TUI session's read of *name*, or None to keep the gateway handler."""
    if policy is None or policy.source not in _TUI_SOURCES:
        return None
    if name == 'status':
        return _status
    if name == 'context':
        return _context
    return None


def _stored_id(authority, ref) -> str:
    with contextlib.suppress(Exception):
        return authority_persistence(authority).bindings.receipt(ref.session_id).entry['session_id'] or ref.session_id
    return ref.session_id


def _context_id(authority, ref) -> str:
    """The compression tip the session's model context lives in; the runtime id may still name a parent."""
    return authority_persistence(authority).lineage.tip(_stored_id(authority, ref))


def _model_history(store, tip) -> list:
    """The tip's working context: its active rows as live replay loads them, minus the ``session_meta``
    bookkeeping the gateway strips before the model sees history. Superseded segments are not read."""
    return [m.as_openai_message() for m in store.messages.read_conversation(
        tip, ConversationRequest(repair_alternation=True, include_row_ids=True)) if m.role != 'session_meta']


def _status(authority, ref, live, policy, agent, arg) -> str:
    """``tui_gateway/methods_session.py`` ``session.status`` on main, for the owner's session."""
    from gateway.run import _profile_runtime_scope
    from hermes_cli.status_report import build_status_fields, egress_status_lines, status_lines
    from tui_gateway import server
    stored = _stored_id(authority, ref)
    row = {}
    with contextlib.suppress(Exception):
        if (record := authority_persistence(authority).sessions.get(stored)) is not None:
            row = {'started_at': record.started_at, 'last_activity_at': record.last_activity_at, 'title': record.title}
    running = authority._handle(ref).execution_state != 'idle'
    fields = build_status_fields(
        stored, agent, row, model=policy.current_model(authority) if agent is None else None,
        provider=policy.provider if agent is None else None,
        tokens=getattr(agent, 'session_total_tokens', 0) if agent is not None else None,
        agent_running=running, home=authority.profile_id)
    if fields['provider'] == 'custom':  # the adapter's billing class: show the entry the session runs on
        from hermes_cli.runtime_provider_custom import session_provider_identity
        with _profile_runtime_scope(Path(authority.profile_id)):
            fields['provider'] = session_provider_identity('custom', getattr(agent, 'requested_provider', None),
                getattr(agent, 'base_url', None) or policy.base_url, fields['model'])
    project = server._project_info_for_cwd(policy.cwd)
    with _profile_runtime_scope(Path(authority.profile_id)):  # /egress's section reads the owner's profile
        egress = egress_status_lines()
    return '\n'.join([
        'Hermes TUI Status', '', *status_lines(fields, 'session_id', 'path'),
        *([f"Project: {project['name']}"] if project else []),
        *status_lines(fields, 'title', 'model', 'created', 'last_activity', 'tokens', 'agent_running'), *egress])


def _context(authority, ref, live, policy, agent, arg) -> str:
    """Main's ``_format_live_context_output``: counts by role, model/provider, then the category
    table off the live agent (``render_context_breakdown_lines(grid=False)``), else the stored usage."""
    stored = _context_id(authority, ref)
    rows = []
    with contextlib.suppress(Exception):
        rows = [m.as_openai_message() for m in authority_persistence(authority).messages.read_conversation(
            stored, ConversationRequest(include_lineage=True, include_row_ids=True))]
    from gateway.session_controls import display_projection
    messages = display_projection(rows, authority.profile_id, db=authority_persistence(authority), session_id=ref.session_id) if rows else []
    breakdown: list[str] = []
    if agent is not None:
        with contextlib.suppress(Exception):
            from agent.context_breakdown import (
                compute_context_details, compute_session_context_breakdown, render_context_breakdown_lines)
            payload = compute_session_context_breakdown(agent, _model_history(authority_persistence(authority), stored))
            details = None
            if arg.strip().lower() in {'all', 'full', 'details'}:
                with contextlib.suppress(Exception):
                    details = compute_context_details(agent)
            breakdown = render_context_breakdown_lines(payload, details=details, grid=False)
    lines = [f'Conversation: {len(messages)} messages' if messages else 'Conversation is empty (no messages yet).']
    roles = Counter(str(msg.get('role') or 'unknown') for msg in messages)
    lines.append('  ' + ', '.join(f'{r}: {roles.get(r, 0)}' for r in ('user', 'assistant', 'tool', 'system')))
    if model := (getattr(agent, 'model', '') if agent is not None else '') or policy.current_model(authority):
        lines.append(f'Model: {model}')
    # Main read the provider off the compute-host metadata mirror, which a local session never
    # filled, so its TUI always printed ``auto`` here; kept as main's text.
    lines.append('Provider: auto')
    if breakdown:
        return '\n'.join([*lines, '', *breakdown])
    compressor = getattr(agent, 'context_compressor', None) if agent is not None else None
    used, maximum = (int(getattr(compressor, name, 0) or 0) for name in ('last_prompt_tokens', 'context_length'))
    if used and maximum:
        lines.append(f'Context usage: {used:,} / {maximum:,} tokens ({used / maximum * 100:.1f}%)')
    elif used:
        lines.append(f'Context usage: {used:,} tokens')
    if count := int(getattr(compressor, 'compression_count', 0) or 0):
        lines.append(f'Compressions: {count:,}')
    return '\n'.join(lines)


async def run_tui_read(authority, ref, live, policy, render, arg) -> dict:
    """Render off the owner loop, inside the owning profile and the session's workspace."""
    from gateway.session_authorities import owner_scope
    from gateway.session_commands import _session_workspace
    agent = authority.agent(ref)

    def build():
        with owner_scope(authority), _session_workspace(authority.runner, live.source):
            return render(authority, ref, live, policy, agent, arg)
    return {'type': 'exec', 'output': await asyncio.to_thread(build)}


async def context_breakdown(connection, ref, params) -> dict:
    """``session.context_breakdown`` on the owner: the category estimate (``compute_session_context_
    breakdown``) and context-file manifest over the compression tip's model history,
    built in the session's workspace. Before the agent exists, the persisted transcript
    and system prompt still provide immediate category estimates; live-only categories are added
    once the agent is resident."""
    from gateway.session_busy_controls import authorize
    from persistence.core.errors import AuthorityRefusal
    if set(params) - {'session_id', 'profile'} or not isinstance(ref.session_id, str) or not ref.session_id:
        raise AuthorityRefusal('invalid_params')
    authorize(connection, ref, params, 'session:read')
    authority = connection.authority
    live = authority.sessions.get(ref.session_id)
    if live is None:
        raise AuthorityRefusal('not_found')
    task = live.context_breakdown_task
    if task is None or task.done():
        task = live.context_breakdown_task = asyncio.create_task(_read_context_breakdown(connection, ref, live))
        task.add_done_callback(lambda done: _context_breakdown_finished(live, done))
    return dict(await asyncio.shield(task))


def _context_breakdown_finished(live, task) -> None:
    if live.context_breakdown_task is task:
        live.context_breakdown_task = None
    if not task.cancelled():
        task.exception()  # A viewer may have left before a failed read settled.


async def _read_context_breakdown(connection, ref, live) -> dict:
    from persistence.core.errors import AuthorityRefusal as RuntimeStoreError
    authority = connection.authority
    # A transcript/model edit can race the first snapshot. Re-read once rather than publish it
    # under newer intent; a continuously changing turn should retry after it settles.
    for _ in range(2):
        agent = authority.agent(ref)
        if agent is None:
            payload = await asyncio.to_thread(_cold_context_breakdown, authority, ref, live)
        else:
            payload = await asyncio.to_thread(_live_context_breakdown, authority, ref, live, agent)
        if payload is not None:
            return payload
    raise AuthorityRefusal('session_busy')


def _live_context_breakdown(authority, ref, live, agent) -> dict | None:
    from gateway.session_authorities import owner_scope
    from gateway.session_commands import _session_workspace
    stored = _context_id(authority, ref)
    from agent.context_breakdown import compute_session_context_breakdown
    from agent.context_file_sources import context_file_sources_for_agent
    with owner_scope(authority), _session_workspace(authority.runner, live.source):
        # Reuse the payload while neither the transcript nor the agent moved.
        key = (_agent_context_marks(agent), authority_persistence(authority).messages.conversation_revision(stored))
        cached = live.context_breakdown
        if cached is not None and cached[0] == (id(agent), key):
            return dict(cached[1])
        conversation = _model_history(authority_persistence(authority), stored)
        payload = compute_session_context_breakdown(agent, conversation)
        payload['context_files'] = context_file_sources_for_agent(agent)
        if (authority.agent(ref) is not agent or _context_id(authority, ref) != stored
                or key != (_agent_context_marks(agent), authority_persistence(authority).messages.conversation_revision(stored))):
            return None
        live.context_breakdown = ((id(agent), key), payload)
        return dict(payload)


def _cold_context_breakdown(authority, ref, live) -> dict | None:
    """Use the frozen prompt/tools and provider anchor without constructing an agent."""
    from agent.usage_anchor import USAGE_ANCHOR_MODEL_CONFIG_KEY, context_usage_from_history
    from agent.context_breakdown import compute_cold_context_categories
    from gateway.session_authorities import owner_scope
    with owner_scope(authority):
        stored = _context_id(authority, ref)
        store = authority_persistence(authority)
        row = store.sessions.get(stored)
        anchor = row.model_config.get(USAGE_ANCHOR_MODEL_CONFIG_KEY) if row else None
        key = ('cold', stored, store.messages.conversation_revision(stored), repr(anchor), repr(row))
        cached = live.context_breakdown
        if cached is not None and cached[0] == key:
            return dict(cached[1])
        history = _model_history(store, stored)
        prompt = row.system_prompt if row else None
        usage = context_usage_from_history(history, anchor, prompt)
        payload = _stored_breakdown(row, history, usage, tip=stored, store=store)
        if not prompt:
            payload.update(compute_cold_context_categories(history, prompt))
        if (authority.agent(ref) is not None or _context_id(authority, ref) != stored
                or key[2] != store.messages.conversation_revision(stored)
                or store.sessions.get(stored) != row):
            return None
        live.context_breakdown = (key, payload)
        return dict(payload)


def _stored_breakdown(row, conversation, usage, *, tip, store) -> dict:
    """``stored_context_breakdown`` over the session row's frozen system prompt and tools[] pin (*row*, a
    ``SessionRecord`` or None), beside its stored usage and saved prompt-cache clock. Tools are measured as
    the next agent restores them (``pinned_tool_defs``); a pin hash whose row was swept reads as no pin."""
    from agent.context_breakdown import stored_context_breakdown
    from agent.prompt_cache_clock import current_generation, stored_cache_window
    from agent.tool_snapshot import pinned_tool_defs
    breakdown = {'categories': [], 'estimated_total': 0}
    # No prompt until an agent first built one: nothing to measure yet, the contract's pre-build shape.
    if prompt := (row.system_prompt if row is not None else None):
        breakdown = stored_context_breakdown(prompt, pinned_tool_defs(row.tool_pin), conversation)
    return {**breakdown, 'context_max': int(usage.get('context_max') or 0),
            'context_percent': int(usage.get('context_percent') or 0), 'context_used': int(usage.get('context_used') or 0),
            'context_estimated': bool(usage.get('context_estimated', False)),
            'context_source': str(usage.get('context_source') or 'unknown'), 'model': str(usage.get('model') or (row.model if row else None) or ''),
            'prompt_cache': stored_cache_window((row.prompt_cache_clock if row else None), session_id=tip,
                                                generation=current_generation(store.usage, tip), saved_route=_saved_route(row))}


def _saved_route(row) -> tuple:
    """``(provider, base_url, model)`` as the row persists them (``session.mutate`` writes the model and
    ``model_config.provider``; ``update_session_model`` also the base_url)."""
    if row is None:
        return None, None, None
    config = row.model_config
    return config.get('provider'), config.get('base_url'), row.model


def _agent_context_marks(agent) -> tuple:
    """What the breakdown reads off the agent besides the transcript: model, toolset size, window,
    measured prompt tokens, compressions and the usage anchors."""
    comp = getattr(agent, 'context_compressor', None)
    return (getattr(agent, 'model', None), getattr(agent, 'provider', None), len(getattr(agent, 'tools', None) or ()),
            *(getattr(comp, name, None) for name in ('context_length', 'last_prompt_tokens', 'compression_count')),
            repr(getattr(agent, '_turn_base_usage_anchor', None)), repr(getattr(agent, '_usage_anchor', None)))
