# Offline workers for ticket 2

Set HQ_WORKER_IMAGE to a locally provisioned, audited Linux image such as
`worker@sha256:<64 lowercase hex digits>`. Use a dedicated local Docker
daemon and one coordinator per checkout. The image must include GNU timeout,
Node, Git and an executable /usr/local/bin/agenthq-agent that reads a prompt
on stdin, works offline in its current directory and writes only its final
answer to stdout. Supply no credentials, baked secrets or image volumes.
The image and offline model are deployment prerequisites and are not included.
No endpoints are approved. There is no host CLI fallback.

Before dispatch on each real run, recover() removes containers labelled for
this checkout, including leftovers from a prior coordinator. A restarted
coordinator does this on its next real run. Each attempt gets one CPU,
1 GiB memory, 128 processes, 512 MiB temporary storage and 15 minutes.
The worker sees a synthetic Git baseline from the pinned SHA and any staged
changes. Original history is excluded. Only developer patches are applied
with git apply --index. Treat reports and patches as untrusted input.

Run `node --test executor.test.mjs` for the simulated runtime suite.
For the pending Docker check, use two clean clones at the same SHA and
start two attempts on one executor with separate dir values. Have the test
agent write its lane name to /tmp/same.txt and wait. After both writes,
call `a.cancel()`, check that `a.done` rejects, then have B read the file
and check that `await b.done` returns only B. Confirm both containers are
gone. Also interrupt the coordinator and verify recovery on the next run.

Even if creation times out, the executor requests removal by attempt name.
If execution and cleanup both fail, inspect the AggregateError.errors array
for the original failure followed by the removal error.
