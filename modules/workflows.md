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

The built-in server runs the snapshot dispatcher. The optional Temporal
definitions in temporal-workflows.mjs require @temporalio/workflow and a
separately configured worker. Register projectWorkflow and storyWorkflow,
start the parent with an ordered array of stories and a unique workflow ID
per launch request, and reject workflow ID reuse. Signal pause or resume on
the parent. Use Temporal cancellation for the parent and its attached children.
Register a performStep activity accepting {story, lease, previous}. Fence any
external writes by lease.id, phase and leaseGeneration and return
{leaseGeneration, accepted, ...evidence}. Activity implementation and live
Temporal integration are outside this offline verification. Do not run both
dispatchers for one launch.

If the coordinator stops after saving a completed publish step, restart it
with the same history. The queue restores the draft PR from the saved result
before staging or checking the diff, without publishing again.

Run `node --test workflows.test.mjs history.test.mjs` and `node test.mjs`
on Node 24. The rehearsal stubs HTTP and uses a temporary database.
