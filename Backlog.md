# AgentHQ delivery backlog

P0 covers the core delivery flow. P1 extends collaboration and production controls. P2 covers release recovery. IDs beginning with A are technical work and P identifies product stories.

## A01 · P0 · Authenticate the selected repository and project

Replace inherited GitHub CLI sessions with repository-scoped installation access.

### Scope

The owner must know exactly where a run can write. Never silently fall back to another repository.

### Acceptance criteria

- [ ] Validate repository ID, default branch SHA, Issues, Projects and draft PR access before dispatch. Report missing grants individually.
- [ ] Refresh expiring tokens in the coordinator. Revocation blocks writes without disclosing tokens.
- [ ] Test denied access and a second repository outside the installation.

### Verification

Give access only to AgentHQ and select PulseOps. Confirm launch is denied before any worker starts.

### Dependencies

No prerequisite tickets.

P0 · Architecture · Refined by AgentHQ PO and Architect

<!-- agenthq:A01 -->

## A02 · P0 · Isolate execution and test workspaces

Keep untrusted checkout contents and tool execution separate from publishing authority.

### Scope

QA needs temporary writable storage without access to another lane or publishing authority.

### Acceptance criteria

- [ ] Run each attempt as non-root from a pinned commit with bounded CPU, memory, disk and time. Expose only approved network endpoints.
- [ ] Keep host sockets, inherited environment secrets and GitHub credentials out of workers. Provide disposable writable test storage.
- [ ] Verify teardown on cancellation, orphan cleanup after restart and isolation between concurrent workers.

### Verification

Create the same temporary file in two concurrent lanes, cancel one and verify the other retains only its own contents.

### Dependencies

No prerequisite tickets.

P0 · Architecture · Refined by AgentHQ PO and Architect

<!-- agenthq:A02 -->

## A03 · P0 · Persist workflow history and publish ordered events

Replace the single overwritten JSON checkpoint with a recoverable record per project and run.

### Scope

A founder returning after a disconnect should see the same sequence as a continuous observer.

### Acceptance criteria

- [ ] Add reversible PostgreSQL migrations for runs, stories, dependencies, attempts, messages, artifacts and outbox entries.
- [ ] Commit state and sequenced events atomically. Relay through Redis Streams and replay from durable storage by cursor.
- [ ] Test rollback and reconnect with two clients, ensuring no missing or duplicate events.

### Verification

Disconnect at event 7, publish events 8 through 12 and reconnect. Both clients show exactly 12 ordered events.

### Dependencies

No prerequisite tickets.

P0 · Architecture · Refined by AgentHQ PO and Architect

<!-- agenthq:A03 -->

## A04 · P0 · Recover workflows and prevent duplicate dispatch

Use durable workflows for project runs and individual stories so restart preserves work.

### Scope

Recovery must preserve the original run identity and completed work.

### Acceptance criteria

- [ ] Define Temporal parent and child workflows with durable timers, pause, cancellation and bounded retries.
- [ ] Use unique Start request IDs and fenced worker leases. Reject late completions after reassignment.
- [ ] Terminate a worker mid-task and restart the coordinator. Verify a single effective completion and no lost queue entries.

### Verification

Submit the same launch twice, restart during QA and verify one run and one accepted verdict after a stale worker reports.

### Dependencies

- A03 Persist workflow history and publish ordered events

P0 · Architecture · Refined by AgentHQ PO and Architect

<!-- agenthq:A04 -->

## A05 · P0 · Reconcile existing issues and create missing stories once

Preserve manual issue edits while the PO maintains a GitHub backlog across repeated runs.

### Scope

Manual issue descriptions and labels belong to the owner. Ambiguity requires clarification.

### Acceptance criteria

- [ ] Page through existing open and closed issues, excluding PRs. Match explicit issue references and stable story IDs. Flag ambiguous matches.
- [ ] Write only managed sections. Keep user-authored text and labels intact. Record action IDs and remote links.
- [ ] Simulate a timeout after creation and rate limiting. Reconcile before retry and verify one issue per story.

### Verification

Seed a closed issue with an explicit story ID and a human note. Reimport the brief twice and verify no duplicate or lost note.

### Dependencies

- A01 Authenticate the selected repository and project
- A03 Persist workflow history and publish ordered events

P0 · Architecture · Refined by AgentHQ PO and Architect

<!-- agenthq:A05 -->

## A06 · P0 · Synchronize lifecycle states with GitHub Projects

Keep issue membership and project status consistent with delivery progress.

### Scope

A manual move needs reconciliation before automation advances the card.

### Acceptance criteria

- [ ] Discover the selected project and status option IDs. Map Backlog, Refinement, Design, Ready, Development, QA, Review, PR open, Blocked and Done.
- [ ] Attach each issue once and reconcile manual moves before updating. Surface unmapped fields and conflicting transitions.
- [ ] Test duplicate sync, a renamed column and an unmerged closed PR. Only a confirmed merge sets Done.

### Verification

Manually move a QA card to Blocked and deliver an older QA update twice. Confirm one card remains with the blocker surfaced.

### Dependencies

- A05 Reconcile existing issues and create missing stories once

P0 · Architecture · Refined by AgentHQ PO and Architect

<!-- agenthq:A06 -->

## A07 · P0 · Turn briefs into validated epics and refined stories

Replace the fixed three-string plan with a versioned PO and Architect refinement contract.

### Scope

The number of stories follows the brief. A missing requirement must be visible before implementation.

### Acceptance criteria

- [ ] Generate any number of stories with stable IDs, parent epic, value, exclusions, priority, acceptance examples, estimates and uncertainty.
- [ ] Add architectural contracts, file ownership, dependencies, migration and rollback where relevant. Require QA positive, negative and boundary scenarios.
- [ ] Reject malformed output and unresolved assumptions before Ready. Validate fixtures with zero, one and four stories.

### Verification

Submit four stories including one with conflicting timeout examples. Confirm three qualify and one requires a decision.

### Dependencies

- A03 Persist workflow history and publish ordered events

P0 · Architecture · Refined by AgentHQ PO and Architect

<!-- agenthq:A07 -->

## A08 · P0 · Schedule independent work across three delivery lanes

Keep developers and QA productive without concurrent edits to the same scope.

### Scope

An available developer must not bypass unresolved dependencies to fill a lane.

### Acceptance criteria

- [ ] Select by priority, prerequisites, skill and file ownership. Assign at most one active story per developer.
- [ ] Detect dependency cycles with a visible path and reason. Retry eligibility when a prerequisite merges.
- [ ] Test three parallel stories, a dependent fourth and a conflicting fifth. Verify no duplicate claims.

### Verification

Complete QA on a prerequisite without merging. Confirm the dependent story stays queued until a verified merge.

### Dependencies

- A04 Recover workflows and prevent duplicate dispatch
- A07 Turn briefs into validated epics and refined stories

P0 · Architecture · Refined by AgentHQ PO and Architect

<!-- agenthq:A08 -->

## A09 · P0 · Run independent tests and route defects to their author

Replace text-prefix QA verdicts with verified evidence on the exact change under review.

### Scope

Every failed acceptance check must return actionable evidence to its author.

### Acceptance criteria

- [ ] Record revision hash, test commands, exit codes, artifacts and acceptance coverage for each QA attempt. Missing or failed required tests block approval.
- [ ] Send reproducible defects to the author, retest revised changes and block after two unsuccessful revisions.
- [ ] Verify a misleading PASS message cannot override a failing test and outdated evidence cannot approve a new revision.

### Verification

Return an exit code of 1 alongside a PASS response. Check the defect includes reproduction steps and two failed revisions block further attempts.

### Dependencies

- A02 Isolate execution and test workspaces
- A08 Schedule independent work across three delivery lanes

P0 · Architecture · Refined by AgentHQ PO and Architect

<!-- agenthq:A09 -->

## A10 · P0 · Gate branch publication and draft PR creation

Ensure only reviewed changes reach the selected repository.

### Scope

The owner retains merge authority. Draft creation is the final autonomous publication step.

### Acceptance criteria

- [ ] Validate allowed paths, protected files, patch size, secrets, base SHA, QA evidence and structured architect approval in a separate publisher.
- [ ] Push only a managed branch. Link the issue, change summary, test evidence, risks and rollback in one idempotent draft PR.
- [ ] Test branch conflicts, interrupted publication and repeated delivery. Never force push, merge or deploy.

### Verification

Simulate a lost draft creation response. Retry and verify one linked draft, no default branch update and no merge.

### Dependencies

- A01 Authenticate the selected repository and project
- A05 Reconcile existing issues and create missing stories once
- A09 Run independent tests and route defects to their author

P0 · Architecture · Refined by AgentHQ PO and Architect

<!-- agenthq:A10 -->

## A11 · P1 · Verify webhook events and reconcile remote changes

Track GitHub edits, checks and merges without relying on local process state.

### Scope

A delayed notification cannot restore obsolete approval or undo a newer manual change.

### Acceptance criteria

- [ ] Validate webhook signatures and installation scope. Deduplicate delivery IDs and recover missed events through periodic reconciliation.
- [ ] Read current remote state before acting on delayed events. Invalidate reviews on changed head SHA.
- [ ] Test invalid signatures, replay, out-of-order events and revocation.

### Verification

Change the head from revision A to B and replay a success for A. Verify B remains unapproved.

### Dependencies

- A01 Authenticate the selected repository and project
- A03 Persist workflow history and publish ordered events

P1 · Architecture · Refined by AgentHQ PO and Architect

<!-- agenthq:A11 -->

## A12 · P1 · Validate combined changes before merge readiness

Catch incompatible changes across independently tested branches.

### Scope

Readiness reflects compatibility across the release, while actual merging remains manual.

### Acceptance criteria

- [ ] Create a temporary integration revision from the current base and candidate heads. Run repository checks and cross-feature tests.
- [ ] Record conflicts against affected stories. Require current remote checks and independent approval for the reviewed revisions.
- [ ] Test two individually green changes that fail together. Keep both drafts blocked until revalidated.

### Verification

Combine two passing branches that conflict over a shared API. Verify both drafts show the integration failure and neither is merge-ready.

### Dependencies

- A10 Gate branch publication and draft PR creation
- A11 Verify webhook events and reconcile remote changes

P1 · Architecture · Refined by AgentHQ PO and Architect

<!-- agenthq:A12 -->

## A13 · P1 · Carry decisions between meetings and delivery attempts

Replace fixed meeting assignments with project-aware handoffs for all eight roles.

### Scope

Accepted decisions must follow the story even after a restart. Discussions alone do not change scope.

### Acceptance criteria

- [ ] Load scoped project decisions, story revisions and prior published messages for each role. Keep rehearsal and real contexts separate.
- [ ] Persist versioned decisions with owners, affected stories and superseded references. Pass accepted decisions into development and QA.
- [ ] Restart between refinement and implementation and verify preserved decisions without leakage across repositories.

### Verification

Supersede a 30-second timeout with 45 seconds, restart and confirm developer and QA receive 45 seconds as current.

### Dependencies

- A03 Persist workflow history and publish ordered events
- A07 Turn briefs into validated epics and refined stories

P1 · Architecture · Refined by AgentHQ PO and Architect

<!-- agenthq:A13 -->

## A14 · P0 · Enforce per-run cost and runtime ceilings

Prevent concurrent model calls from overspending the configured allowance.

### Scope

The selected ceiling covers meetings and retries as well as implementation.

### Acceptance criteria

- [ ] Reserve time and cost atomically before dispatch. Account for retries and meeting calls. Reject requests with unavailable price or exhausted budget.
- [ ] Reconcile usage after completion and reclaim stale reservations without double charging.
- [ ] Test eight concurrent requests against an allowance for two and verify no additional starts.

### Verification

Reserve the remaining allowance for two planning calls. Confirm a simultaneous retry is held and the owner sees the budget reason.

### Dependencies

- A04 Recover workflows and prevent duplicate dispatch

P0 · Architecture · Refined by AgentHQ PO and Architect

<!-- agenthq:A14 -->

## A15 · P1 · Protect retained messages, logs and artifacts

Limit stored sensitive material and make retention predictable.

### Scope

Minutes and exports must respect the same privacy boundary as live discussion.

### Acceptance criteria

- [ ] Redact credentials before event persistence, log output, export and model handoff. Never store private model reasoning.
- [ ] Encrypt artifacts at rest, scope short-lived access by project and purge expired data after the configured retention period, default 30 days.
- [ ] Exercise fake secrets, expired links, cross-project reads and repeated cleanup.

### Verification

Send a synthetic credential in a meeting, export minutes and advance 31 days. Verify masking before expiry and no retained artifact afterward.

### Dependencies

- A03 Persist workflow history and publish ordered events

P1 · Architecture · Refined by AgentHQ PO and Architect

<!-- agenthq:A15 -->

## A16 · P1 · Automate regression and GitHub integration testing

Detect workflow regressions before enabling unattended runs.

### Scope

Unattended runs require repeatable proof of the complete release gates.

### Acceptance criteria

- [ ] Run existing Node tests, bundle consistency checks and deterministic mock Codex and GitHub scenarios on pull requests without publishing secrets.
- [ ] Exercise duplicate Start, worker failure, credential expiry, rejected reviews, rate limits and interrupted PR creation.
- [ ] Provide an opt-in disposable repository test that verifies three linked drafts and a blocked failing change.

### Verification

Run fixtures with publication disabled and verify zero remote writes. In the disposable repository verify only the three successful stories create drafts.

### Dependencies

- A10 Gate branch publication and draft PR creation
- A12 Validate combined changes before merge readiness
- A14 Enforce per-run cost and runtime ceilings
- A15 Protect retained messages, logs and artifacts

P1 · Architecture · Refined by AgentHQ PO and Architect

<!-- agenthq:A16 -->

## A17 · P2 · Package services and rehearse release recovery

Give operators a reproducible deployment and rollback path.

### Scope

Recovery should preserve evidence and resume safely before owners allow new runs.

### Acceptance criteria

- [ ] Provide pinned service configuration, health checks, migrations and a documented local startup sequence for coordinator, workers, PostgreSQL, Redis and Temporal.
- [ ] Alert on stale leases, outbox lag, webhook lag and exhausted budgets. Include diagnostics keyed by run and story.
- [ ] Restore a staging backup, replay pending events and roll back one release without duplicating GitHub writes. Record evidence and release criteria.

### Verification

Restore a snapshot taken after a draft was created but before acknowledgment. Replay and confirm exactly one draft and one linked story.

### Dependencies

- A16 Automate regression and GitHub integration testing

P2 · Architecture · Refined by AgentHQ PO and Architect

<!-- agenthq:A17 -->

## P01 · P0 · Configure a delivery run from the dashboard

As an owner I want to verify the destination and spending limits before launching.

### Scope

Bind preflight to repository ID, head SHA, project and limits. Recheck server-side on launch and invalidate stale responses when fields change.

### Acceptance criteria

- [ ] Select repository, project, branch, mode, brief, time ceiling and spend cap. Show resolved commit and allowed writes.
- [ ] Disable launch on missing project access, credentials, runtime, capacity or invalid limits. Explain each failure and allow rechecking.
- [ ] Verify that switching to rehearsal clears external writes and connected run data.

### Verification

Delay the first preflight, switch repositories, then return the old success. Confirm Start remains disabled.

### Dependencies

- A01 Authenticate the selected repository and project
- A14 Enforce per-run cost and runtime ceilings

P0 · Product · Refined by AgentHQ PO and Architect

<!-- agenthq:P01 -->

## P02 · P0 · Review generated epics and acceptance criteria before dispatch

As a PO I need an inspectable backlog that connects the brief to independently testable stories.

### Scope

Render versioned plan and dependency data. Show the server readiness verdict and explain blocked edges without requiring manual approval for valid stories.

### Acceptance criteria

- [ ] Group work by epic and show priority, value, scope exclusions, assumptions, examples and observable acceptance checks.
- [ ] Reveal estimate, contract, owner, dependency chain and QA cases per story. Mark missing readiness inputs and cyclic dependencies.
- [ ] Verify a four-story brief renders all stories including a blocked dependent one.

### Verification

Create a four-story plan with a two-story cycle. Only those two remain blocked after the other two become ready.

### Dependencies

- A07 Turn briefs into validated epics and refined stories
- A08 Schedule independent work across three delivery lanes

P0 · Product · Refined by AgentHQ PO and Architect

<!-- agenthq:P02 -->

## P03 · P0 · Surface operator decisions and blocked work

As an owner I need to resolve contradictory requirements without restarting unaffected work.

### Scope

Implement project-scoped owner and viewer sessions. Enforce authorization on every mutation. Resolve questions by ID and expected version in one transaction.

### Acceptance criteria

- [ ] Display a queue of unresolved questions with impact, responsible role, linked story, options and resume condition.
- [ ] Record owner answer, actor and time in the discussion. A viewer cannot answer.
- [ ] Show a resolved item once after refreshing and keep unrelated stories running.

### Verification

Submit conflicting answers from two owner tabs and replay as a viewer. Verify one resolution and one resumed workflow.

### Dependencies

- A03 Persist workflow history and publish ordered events
- A04 Recover workflows and prevent duplicate dispatch

P0 · Product · Refined by AgentHQ PO and Architect

<!-- agenthq:P03 -->

## P04 · P0 · Make pause, cancellation and recovery visible

As an operator I need to know which commands took effect and what remains after stopping.

### Scope

Send commands with run version and request ID. Render acknowledged state from durable events and preserve links to completed writes.

### Acceptance criteria

- [ ] Separate pause requested, paused, cancelling, interrupted and terminal states. List in-flight calls and pending handoffs.
- [ ] Before cancellation display surviving external writes and local artifacts. After cancellation link those artifacts.
- [ ] A second browser reflects acknowledged controls. Stale or read-only clients cannot submit controls.

### Verification

Pause during a long-running tool call, cancel after handoff, then reconnect both clients. Verify no dispatch after cancellation.

### Dependencies

- P03 Surface operator decisions and blocked work
- A04 Recover workflows and prevent duplicate dispatch

P0 · Product · Refined by AgentHQ PO and Architect

<!-- agenthq:P04 -->

## P05 · P1 · Run daily, planning and refinement meetings against real project work

As a team member I need meetings to resolve current delivery issues rather than repeat sample assignments.

### Scope

Build room agendas from a project snapshot. Key each expected contribution by meeting and role. Distinguish a timeout from an agent reply.

### Acceptance criteria

- [ ] Daily collects progress, next steps and blockers from eight roles using actual assignments.
- [ ] Planning records capacity, selected issues and ownership. Refinement links decisions, questions and test examples to each affected issue.
- [ ] Verify the connected run shows all three rooms and no sample tasks. Missing responses remain visibly incomplete.

### Verification

Withhold the QA reply and replay a developer response. Verify seven distinct participants and one missing role.

### Dependencies

- A13 Carry decisions between meetings and delivery attempts
- A14 Enforce per-run cost and runtime ceilings

P1 · Product · Refined by AgentHQ PO and Architect

<!-- agenthq:P05 -->

## P06 · P1 · Schedule and launch project meetings

As an owner I want meetings on demand and a daily at a chosen local time.

### Scope

Use durable timers with IANA timezones and a unique project, room and local occurrence key. Define how skipped and repeated local times are handled.

### Acceptance criteria

- [ ] Configure timezone, weekdays and time. Preview next occurrence, disable schedule or launch a meeting manually.
- [ ] Avoid duplicate meetings across refresh, restart and daylight-saving changes. Show reason when paused or over budget.
- [ ] Verify two scheduled days produce distinct agendas linked to the same project.

### Verification

Restart during a fall clock change and verify only one daily meeting at the repeated time.

### Dependencies

- P05 Run daily, planning and refinement meetings against real project work
- A04 Recover workflows and prevent duplicate dispatch

P1 · Product · Refined by AgentHQ PO and Architect

<!-- agenthq:P06 -->

## P07 · P1 · Route threaded questions between agents

As a contributor I need to ask a teammate a question and receive a traceable reply.

### Scope

Store parent message IDs and explicit recipient IDs. Deduplicate deliveries and escalate unanswered questions when turn or cost limits are reached.

### Acceptance criteria

- [ ] Route a published mention to the named role with its story and thread context. Link the response to the original question.
- [ ] Show pending, answered and escalated questions. Bound follow-ups by turn and spend limits.
- [ ] Verify a PO question reaches a developer and QA can reference the reply without exposing private reasoning.

### Verification

Replay one mention twice and exhaust the thread limit. Confirm one response and one escalation.

### Dependencies

- P05 Run daily, planning and refinement meetings against real project work
- P03 Surface operator decisions and blocked work

P1 · Product · Refined by AgentHQ PO and Architect

<!-- agenthq:P07 -->

## P08 · P1 · Keep searchable decisions and meeting minutes across runs

As an architect I want future runs to reuse the latest accepted decisions.

### Scope

Index project-scoped decision revisions, preserve source message references and apply identical authorization and expiry rules to search and export.

### Acceptance criteria

- [ ] Browse by project, run, room, participant and issue. Search decision text and link to its original message.
- [ ] Record decision, author, date, action owner and superseded decisions. Only current accepted decisions enter subsequent context.
- [ ] Export timestamped minutes and action items. Test isolation between two projects and retention expiry.

### Verification

Supersede a decision in project A and search from project B. Confirm no match there and only the newest revision in A’s next agenda.

### Dependencies

- P05 Run daily, planning and refinement meetings against real project work
- A15 Protect retained messages, logs and artifacts

P1 · Product · Refined by AgentHQ PO and Architect

<!-- agenthq:P08 -->

## P09 · P1 · Expand the agent inspector and live activity feed

As an observer I need to distinguish actual activity from a delayed or failed worker.

### Scope

Keep active role and scroll anchor independent of event rendering. Derive stale state from heartbeats and resume from the last committed cursor.

### Acceptance criteria

- [ ] Show all eight roles with assignment, elapsed time, state, last update and issue link.
- [ ] Open one seat to inspect redacted tool milestones, changed files, evidence and handoffs in sequence.
- [ ] Flag stale feeds and partial results. Verify a reconnect preserves selection and shows each event once within two seconds of replay.

### Verification

Disconnect during two tool calls, reconnect with a repeated event and check selection, order and deduplication.

### Dependencies

- A03 Persist workflow history and publish ordered events
- A15 Protect retained messages, logs and artifacts

P1 · Product · Refined by AgentHQ PO and Architect

<!-- agenthq:P09 -->

## P10 · P1 · Display the GitHub delivery board and review evidence

As an operator I want the real project lifecycle and publication evidence in one view.

### Scope

Join status history and evidence by issue ID and head SHA. Mark stale reviews and expose the last successful sync timestamp.

### Acceptance criteria

- [ ] Render all nine lifecycle columns plus blocked work with cause, owner and resume condition. Cards link to issues and draft PRs.
- [ ] Show stage history, QA commands and results, remaining gaps, review outcome, required checks and rollback notes.
- [ ] Verify a failed check remains visible and an unmerged PR never appears Done. Mark stale sync clearly.

### Verification

Force a new head after review, then deliver an older green check. Verify the current card remains unapproved.

### Dependencies

- A06 Synchronize lifecycle states with GitHub Projects
- A09 Run independent tests and route defects to their author
- A10 Gate branch publication and draft PR creation
- A11 Verify webhook events and reconcile remote changes

P1 · Product · Refined by AgentHQ PO and Architect

<!-- agenthq:P10 -->

## P11 · P1 · Report delivery performance and model spend

As an owner I want to understand throughput, bottlenecks and remaining budget.

### Scope

Derive counters from unique event IDs and attempt records. Use server timestamps and integer currency units for spend totals.

### Acceptance criteria

- [ ] Show time to first issue, queue latency, accepted stories, reopened defects, interventions and model spend per run.
- [ ] Show actual and reserved spend against cap plus remaining runtime. Label unavailable cost distinctly from zero.
- [ ] Validate totals against a fixture with retries, repeated events and a reopened defect. Exclude rehearsals from project totals.

### Verification

Replay a retry with 20 cents billed, 30 cents reserved and a duplicate charge event. Verify the totals remain 20 and 30 cents respectively.

### Dependencies

- A03 Persist workflow history and publish ordered events
- A14 Enforce per-run cost and runtime ceilings

P1 · Product · Refined by AgentHQ PO and Architect

<!-- agenthq:P11 -->

## P12 · P1 · Verify accessible mobile and keyboard operation

As a keyboard or mobile user I need to follow meetings and manage a run without losing focus.

### Scope

Use semantic controls, a live status region and stable focus targets. Respect reduced-motion preferences and preserve dialog return focus.

### Acceptance criteria

- [ ] Make role cards, room filters, timeline, board and dialogs keyboard accessible with visible focus and accessible names.
- [ ] Provide readable contrast, reduced movement and stacked layouts at 360px. Preserve focus and reading position during live updates.
- [ ] Exercise launch, filter, inspect and pause using only the keyboard and check narrow screens for clipped actions.

### Verification

Run keyboard-only browser tests at 360px and desktop widths with live events arriving while a dialog is open.

### Dependencies

- P04 Make pause, cancellation and recovery visible
- P09 Expand the agent inspector and live activity feed
- P10 Display the GitHub delivery board and review evidence

P1 · Product · Refined by AgentHQ PO and Architect

<!-- agenthq:P12 -->