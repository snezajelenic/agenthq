# AgentHQ • Architecture decision record

## Local vertical slice
Browser → loopback Node HTTP service → run coordinator → Codex CLI processes and optional GitHub CLI adapter. Server-sent events carry authoritative snapshots. Commands use same-origin POST. One writer serializes state changes and atomically replaces a local checkpoint. A restart interrupts active work instead of replaying side effects. Keep the server on the trusted operator’s computer. The local checkpoint is plaintext.

The planner emits three bounded work items. Design consumes the plan. Three isolated clones of the same commit allow parallel implementation without sharing an index. QA reads the corresponding changed tree. Architecture review consumes the change and QA report. Each gate must explicitly approve. The host owns git staging, branch publication and GitHub writes. Worker text is data, never a shell command. Local clones isolate edits only. Treat repository code and test scripts as trusted in this pilot.

## Production evolution
Use a durable workflow per run with child workflows per story. Temporal owns timers, retries and cancellation. PostgreSQL stores runs, stories, dependency edges, attempts, messages, artifacts and an outbox. Use unique keys (repo, run, story, action, revision) and transactional leases with fencing tokens. On ambiguous remote success search for the embedded action ID and reconcile before retry. Retry transient failures with bounded exponential backoff and GitHub retry headers. Route permanent errors to Blocked.

Events carry run ID, monotonic sequence, actor, type, target, timestamp and typed payload. Commit events with state, then fan out via Redis Streams. Resume by sequence from the database. Large logs and test reports go to encrypted object storage with short-lived access. Agents consume scoped threads, accepted decisions and versioned contracts. Stale reviews invalidate on head SHA change.

Use GitHub App installation tokens limited to selected repositories, issues, contents, pull requests and separately authorized Projects. Verify webhook signatures, deduplicate delivery IDs and compare head revisions. Map project field IDs at onboarding. GitHub owns issue and PR truth. Workflow history owns execution truth. Never infer merges from local success.

Production workers run in disposable non-root containers with resource limits, default-deny egress, no host sockets and no publishing secrets. A broker validates paths, diff size, protected files, base SHA, test evidence and policy before pushing. Treat issue text and repository instructions as untrusted. Require operator approval for privilege changes. Reserve model budget per attempt. Export structured traces by run and story. Alert on stale leases, queue growth, budget exhaustion and webhook lag.

## Rollout
Validate rehearsal and local workers first. Next use a disposable private repository to exercise partial failures and remote reconciliation. Enable Projects sync and CI gates before unattended production. Scale workers independently of the read API. Restore checkpoints and replay outbox in a staging recovery drill before enabling multiple tenants.
