"""Compatibility refusal for the retired engine's CLI command."""
import argparse
import json

from agent.code_retirement import CODE_RETIRED_MESSAGE


def cmd_codex_runtime_migrate(args: argparse.Namespace) -> int:
    result = {'reason': 'code_mode_retired', 'message': CODE_RETIRED_MESSAGE}
    print(json.dumps(result) if args.json else result['message'])
    return 1


def build_codex_runtime_parser(subparsers) -> None:
    parser = subparsers.add_parser('codex-runtime', help='Retired; use a Work chat')
    actions = parser.add_subparsers(dest='codex_runtime_action')
    migration = actions.add_parser('migrate', help='Retired')
    migration.add_argument('--dry-run', action='store_true')
    migration.add_argument('--json', action='store_true')
    migration.set_defaults(func=cmd_codex_runtime_migrate)
    parser.set_defaults(func=lambda args: cmd_codex_runtime_migrate(argparse.Namespace(json=False)))
