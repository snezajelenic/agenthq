# AgentHQ • Product specification v1

## Outcome
A founder supplies a trusted repository and a brief, selects a budget and starts one delivery run. The team turns requirements into independently reviewable changes. The founder can leave the dashboard, return and reconstruct every published decision. Delivery ends at draft pull requests. Merge and production access stay disabled.

## Product contract
1. Setup verifies repository identity, base revision, project access, model credentials, runtime and available capacity. Show exactly which external writes Start permits. Keep rehearsal data separate. Fail closed on missing access.
2. Sophia (PO) converts the brief into ordered epics and vertical stories, including user value, exclusions, examples, acceptance criteria and priority. Match existing issues by durable story ID before creating new ones. Record assumptions publicly. Escalate incompatible requirements.
3. Atlas (architect) defines interfaces, ownership, data migrations, rollback and dependencies. Developers estimate work. QA specifies positive, negative and boundary tests before implementation. Ready requires observable criteria, a test plan, file ownership and resolved dependencies. Cycles block scheduling.
4. Alex owns UI and accessibility, James services and persistence, Leo integration and platform work. Each claims one eligible issue at a time. Use independent branches from a recorded base. Exchange contracts before parallel changes. Validate the combined diff on a temporary integration branch before marking ready for merge.
5. Emma checks behavior, Oliver API and data integrity, Mia browser flows and performance. Each publishes commands, results and missing coverage. Failures return to the author with reproduction steps. After two failed revisions block the issue. Atlas reviews risk, compatibility and maintainability. Green tests alone cannot override a rejection.
6. Create draft PRs referencing issues with change summary, evidence, limitations and rollback. Required remote checks plus independent review unlock Ready to merge. Only a confirmed merge moves to Done. Reconcile manual GitHub changes before writing.
7. GitHub Projects columns follow Backlog → Refinement → Design → Ready → Development → QA → Review → PR open → Done. Blocked records cause, owner and resume condition. Changes retain actor, timestamp, previous state and link. Never close unrelated issues.

## Operator experience
Mission control shows eight named seats, current assignment, state, elapsed time and a chronological discussion. Each message identifies its author and time. Inspect individual histories, search decisions and switch to the board without stopping work. Show actual published messages only in connected runs. Never request private reasoning. Clearly mark rehearsals, stale streams and partial results. Controls include start, pause at handoff, resume and cancel. Cancellation preserves evidence and existing external writes.
 
## Release checks
- Two browsers converge within two seconds on a local network. Reconnect replays missed events without duplicate cards. Keyboard access, readable contrast, reduced motion and a stacked mobile view are required.
- Duplicate Start creates one run. Test cancellation during a tool call, restart during issue creation, expired credentials, rate limits, conflicting edits and failed checks. No automatic duplicate publication.
- A fixture with three independent stories yields three branches and linked draft PRs. A deliberately broken test prevents publication. A dependent fourth story waits for its prerequisite.
- Measure time to first issue, queue latency, accepted stories, reopened defects, model cost and intervention count. Enforce configured spend and time ceilings before dispatch.
- Restrict launch and settings to owners. Viewers have read-only access. Redact credentials before persistence. Delete logs after 30 days unless retention is configured.

## Scope
The local pilot targets one operator, one bounded batch and three independent slices. Production gates above are release requirements. See README for implemented boundaries. Multi-organization billing, autonomous merge and deployment are outside v1.
