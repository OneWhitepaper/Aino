"""Aino session modes are durable execution choices, never a mutable UI-only flag."""

from dataclasses import asdict
from tests.fixtures.storage_read import session_row
from pathlib import Path
from types import SimpleNamespace

import pytest

from tests.gateway.fixtures.storage_handles import close_storage_handles
from tests.gateway.test_session_create_tier_cwd import _owner

pytestmark = pytest.mark.usefixtures("authority_cwd_in_tmp")


async def _create(connection, cwd, request_id, **extra):
    return await connection.dispatch({'id': request_id, 'method': 'session.create', 'params': {
        'request_id': request_id, 'source': 'gui', 'cwd': str(cwd), 'cwd_explicit': True,
        'toolsets': [], 'model': 'fixture-model', **extra}})


@pytest.mark.asyncio
@pytest.mark.parametrize('mode', ['work'])
async def test_execution_mode_survives_create_list_and_receipt_restore(tmp_path, monkeypatch, mode):
    from gateway.session_policy import restore_policy


    store, _runner, authority, connection = _owner(tmp_path / 'home', monkeypatch, {'model': {'default': 'fixture-model'}})
    try:
        result = await _create(connection, tmp_path, 'create', execution_mode=mode)
        assert 'error' not in result, result
        created = result['result']
        assert created['info']['execution_mode'] == mode
        receipt = asdict(authority.persistence.bindings.receipt(created['session_id']))
        restored = restore_policy(receipt['policy'])
        assert restored.execution_mode == mode
        listed = await connection.dispatch({'id': 'list', 'method': 'session.list', 'params': {}})
        row = next(row for row in listed['result']['sessions'] if row['session_id'] == created['session_id'])
        assert row['execution_mode'] == mode
        resumed = await connection.dispatch({'id': 'resume', 'method': 'session.resume',
                                            'params': {'session_id': created['session_id']}})
        assert resumed['result']['info']['execution_mode'] == mode
        branched = await connection.dispatch({'id': 'branch', 'method': 'session.mutate', 'params': {
            'session_id': created['session_id'], 'request_id': 'branch', 'expected_revision': 0,
            'expected_generation': 0, 'operation': 'branch', 'payload': {}}})
        assert 'error' not in branched, branched
        child = branched['result']['branched_session_id']
        assert restore_policy(asdict(authority.persistence.bindings.receipt(child))['policy']).execution_mode == mode
    finally:
        await connection.close()
        store.close_all_db_handles()


@pytest.mark.asyncio
async def test_old_sessions_default_to_work_and_mode_cannot_change_on_retry(tmp_path, monkeypatch):
    from gateway.session_policy import restore_policy


    store, _runner, authority, connection = _owner(tmp_path / 'home', monkeypatch, {'model': {'default': 'fixture-model'}})
    try:
        created = (await _create(connection, tmp_path, 'same'))['result']
        assert created['info']['execution_mode'] == 'work'
        policy = asdict(authority.persistence.bindings.receipt(created['session_id']))['policy']
        policy.pop('execution_mode', None)
        assert restore_policy(policy).execution_mode == 'work'
        changed = await _create(connection, tmp_path, 'same', execution_mode='code')
        assert changed['error']['data']['reason'] == 'code_mode_retired'
    finally:
        await connection.close()
        store.close_all_db_handles()




@pytest.mark.asyncio
@pytest.mark.parametrize('extra', [
    {'execution_mode': 'other'}, {'execution_mode': 'code', 'cwd': ''},
    {'execution_mode': 'code', 'cwd': None},
])
async def test_code_rejects_unknown_mode_and_invalid_explicit_workspace(tmp_path, monkeypatch, extra):
    store, _runner, _authority, connection = _owner(tmp_path / 'home', monkeypatch, {'model': {'default': 'fixture-model'}})
    try:
        response = await _create(connection, extra.get('cwd', tmp_path), 'invalid', execution_mode=extra['execution_mode'])
        assert 'error' in response
    finally:
        await connection.close()
        store.close_all_db_handles()
