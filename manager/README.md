# Local context manager

The model runs on the Mac; skull-fort remains the authoritative vault and sole writer. A small worker polls Cloudflare over authenticated HTTPS, calls a loopback model server, and reports results. No tunnel or public model port is needed. A future PC can run the same worker against a local OpenAI-compatible endpoint.

## Behavior

- `get_context(query, tag?, cursor?)` uses the local small model to route and select source notes. Keep returned tags/cursors per conversation. Pending requests are resumed with `get_context(request_id=...)`.
- Links come from Markdown, folders, and project metadata. The model only writes routing descriptions and selects supplied IDs. Output text is copied from source excerpts, not invented by the manager. Ambiguous projects prompt clarification.
- Retrieval uses SQLite FTS5, known project scopes, bounded graph expansion, recency hints, and an indexed fallback. There are at most 30 routing hubs, 12 initial source candidates, 20 fallback candidates, and six returned source excerpts. `not_found` never proves absence.
- Hub descriptions are derived from up to 30 recent member notes; they are routing hints, not authoritative project summaries. A change to those inputs invalidates the description. Rebuildable descriptions and separate last-read timestamps live in the Mac's private `context.sqlite3`, not in human-authored vault files.
- The local worker verifies model readiness and sends heartbeats every five seconds. With `MANAGER_REQUIRED=true`, client reads, new writes, and capture uploads are denied after the readiness heartbeat expires (30 seconds). There is a bounded detection window, not instant disconnection detection. Existing accepted writes may finish. Internal sync/applier operations and MCP discovery remain available for recovery.
- `SUMMARY_PROVIDER=local` moves captured-chat summaries to the Mac; it does not fall back to a hosted provider. Local summaries read at most 24,000 transcript characters (start and end); full transcripts remain retained. Paused local summaries wait for the Mac.
- Inference jobs have deadlines, leases, queue limits, and a per-worker instance fence. Source hashes and exact excerpts are checked at completion and again before returning context. A changed source requires a fresh request.

## Mac setup

Use Python 3.11+ with SQLite FTS5. Install `mlx-lm==0.32.2` in an isolated environment and download `mlx-community/Qwen3.5-4B-4bit` to a permanent local directory. The model should be evaluated on the target machine; memory and latency depend on context length and other applications.

```sh
python3 manager/install-macos.py --python /absolute/venv/bin/python \
  --model /absolute/model/directory --url https://talisman.YOU.workers.dev
npx wrangler secret put MANAGER_TOKEN < ~/.config/talisman/manager-token
```

Deploy the additive database migration and code first, with `MANAGER_REQUIRED=false`. Start the generated `dev.talisman.model` and `dev.talisman.manager` launch agents, then enable `MANAGER_REQUIRED=true` and `SUMMARY_PROVIDER=local` in the private Wrangler config and deploy. The installer never starts a vault writer or changes vault ownership.

The manager token is separate from MCP and sync tokens. It can claim inference work and read a redacted mirror; it cannot use the vault-applier or sync-write APIs. Keep it private. Local inference listens only on `127.0.0.1:8766`. The installer copies worker code to `~/.local/share/talisman/manager/`, so switching repository branches cannot remove the running service. Re-run the installer and reload the manager launch agent after worker-code updates. Both services belong to the logged-in user's launchd session; they start on login and restart on failure. Sleep pauses inference and causes the cloud gate to close.

Logs and rebuildable caches live in `~/.local/state/talisman-manager/`. `metrics.jsonl` records model identity, job kind, hashed request, timings, usage, and outcomes; it does not log prompts or answer text. This is operational metadata, not yet a controlled research dataset. Hub-update calls are counted too.

## Moving to a PC

Install a local OpenAI-compatible inference server and run:

```sh
python3 manager/talisman-manager.py --url https://talisman.YOU.workers.dev \
  --token-file /private/manager-token --model LOCAL_MODEL_ID \
  --model-url http://127.0.0.1:11434/v1
```

Stop the Mac manager and wait for its 30-second lease to expire before starting the replacement. Vault writer ownership is a separate decision; keep one writer. Disable the Mac launch agents if retiring that host. Turn `MANAGER_REQUIRED=false` to intentionally restore mirror-only client access during recovery; this is an explicit policy change, not an automatic fallback.

## Verification

`npm test` includes manager API/lease/source-validation and retrieval tests. Live verification should exercise tagged and untagged context, resume a pending request, and stop/restart the manager to test fail-closed access. Raw read/write tools remain deterministic and only require manager readiness; `get_context` and captured-session summarization perform inference. This first version does not give the model autonomous permission to edit or reorganize human notes.
