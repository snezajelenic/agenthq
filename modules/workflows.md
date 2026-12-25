# A04 workflow recovery

Send a fresh UUID as the `Idempotency-Key` header on POST /start. Retry with
the same key and identical brief to receive the original numeric run ID.
A changed brief with that key returns 409. Unkeyed calls generate a new ID
per request and retain the existing busy response. Use /pause, /resume
and /stop for the active run. Pause gates new work and acceptance of replies.
Stop aborts workers. Restart with the same mode, repository, history database
and .runs directory. Run one coordinator per installation.

Repository runs checkpoint the plan, checkout revision, design, job order,
worker replies and retry deadlines in #3 history. Each job owns its own
monotonic leaseGeneration. Compare run ID, job index, phase and generation
when tracing a verdict. Each assignment commits before execution. A single
conditional snapshot and outbox transaction publishes the accepted reply.
Retries use one and two second delays with three total assignments, including
interrupted attempts. An uncertain publish or issue creation blocks automatic
redispatch. Inspect remote state before manual recovery. Rehearsal resumes
at its saved cursor. Legacy and local meeting runs retain Interrupted behavior.

## Temporal deployment boundary

Apply migrations/004.up.sql after 003 for PostgreSQL before upgrading
coordinators. SQLite creates and backfills launches on open. The project
and request digest form a unique key claimed in the first snapshot and
outbox transaction. Keep launch rows for the entire idempotency period.

Set HQ_TEMPORAL=yes for new repository runs with matching versions of
@temporalio/client, worker, activity and workflow installed and Temporal
available at the SDK default endpoint and namespace. The run records this
choice. Checkout, planning and design use history checkpoints. The coordinator
then registers performStep on a dedicated queue, starts projectWorkflow
with reuse disabled or reattaches by project and request digest. Each child
drives implementation, verification and review through fenced checkpoints.
Activity heartbeats time out after 30 seconds. Leave the coordinator running
to serve the queue. Restart with the same shared workspace and history.

The offline restart fixture substitutes SDK calls, persists activity replies
and simulates heartbeat timeout. It does not validate SDK bundling, service
history replay or actual heartbeat timing. For live acceptance, submit the
same key twice, kill the coordinator during QA, restart, and check the
original parent and children, three builds, one accepted QA reply per
story and rejection of the pre-restart lease.

If the coordinator stops after saving a completed publish step, restart it
with the same history. The queue restores the draft PR from the saved result
before staging or checking the diff, without publishing again.

Run `node --test workflows.test.mjs history.test.mjs` and `node test.mjs`
on Node 24. The rehearsal stubs HTTP and uses a temporary database.

Each Temporal activity claims its child ID, phase and increasing generation
in run history before dispatch. The execution activity returns a proposal
without saving or reporting a verdict. Only after Temporal records that
reply does the child schedule commitStep. The coordinator checks both the
Temporal assignment and the local attempt before accepting the proposal.
Commit retries reuse the recorded reply. A coordinator losing the history
sequence fence stops locally without cancelling the shared parent.
