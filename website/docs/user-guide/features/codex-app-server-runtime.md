---
title: Aino Work and retired Code history
sidebar_label: Retired Code history
---

# Aino Work and retired Code history

Aino Desktop now uses **Hermes** for all new conversations. The independent
Aino Code / Codex App Server execution mode has been removed. The brand header
no longer switches engines, and Work/Code handoff and Code compatibility controls
are no longer offered. Work retains its tools, skills, plugins, terminal and file
capabilities, including ordinary software-development tasks.

## Existing Code history

Old Code records keep their original execution metadata. They are available from
the conversation list as **read-only history**; opening them reads the saved
transcript and never starts Codex or converts it into a Hermes session. Sending,
retrying, branching or mutating an old Code conversation is refused before a model
request is admitted. Start a new Work chat to continue, and deliberately select
any project files or text you want it to use.

Retirement does not delete transcripts, Codex rollouts, projectless workspaces,
project repositories, credentials or independently installed user tools. Existing
Code navigation/draft data is preserved but is not restored as a new-chat launch
preference. Account, connection and profile boundaries remain unchanged.

## Model compatibility

Hermes continues to use the configured Aino built-in, provider or custom model.
OpenAI/GPT, Chat Completions, Responses, Anthropic Messages and the normal
`openai-codex` model-provider/OAuth connection are not the removed engine.
The selected account, endpoint, model and billing route are not replaced.
Custom endpoint detection remains available in Settings; any inference-based
connection test can incur the provider's normal charges.

New native bundles no longer download or carry the standalone Codex engine or
its execution/sandbox helpers. A legacy `codex_app_server` execution setting is
refused rather than silently changed into another model route. Configure an
ordinary Hermes model connection and start a new Work conversation instead.
