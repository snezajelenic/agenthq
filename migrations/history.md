# Workflow history

Use Node 24 and run `node --test history.test.mjs`. The suite uses in-memory SQLite and a Redis double. Local rehearsal defaults to `.runs/history.sqlite`. Previous JSON checkpoints are left untouched and are not imported.

For PostgreSQL provision the `pg` 8 and `redis` 5 packages, apply `003.up.sql` with psql using ON_ERROR_STOP, and set HQ_HISTORY=postgres. Configure the pool through standard PG environment settings. The Redis client uses its default local endpoint. Use one coordinator per mode and repository, with dedicated untrimmed streams. Stop the coordinator and back up history before applying `003.down.sql`, which drops all seven tables.

Each emission stores the full snapshot in runs and outbox in one transaction. The related entity tables are available for normalized data. Current workflow reads jobs and messages from snapshots. The relay retries pending rows every second using one stream per project and run and sequence-based stream IDs. SSE reads committed history independently of Redis.

GET /events follows the latest run. Resume with Last-Event-ID formatted as run:sequence or GET /events?run=1735000000000&cursor=7. A bare cursor selects the latest run. Expect sequence 8 onward, then subsequent runs starting at 1. Keep the last processed ID per project. The coordinator waits for each write. A failed write rejects queued and later writes, closes observers, aborts active work and returns HTTP 503 for controls and new subscriptions. Restore database access and restart the coordinator to recover from the last committed snapshot.

Before accepting subscriptions, startup records a Running or Paused run as Interrupted at the next sequence. A failed recovery transaction prevents startup. Restarting an already interrupted run adds no event.
