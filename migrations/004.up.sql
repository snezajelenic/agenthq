BEGIN;
CREATE UNIQUE INDEX one_active_run ON runs(project) WHERE state->>'status' IN ('Running','Paused');
CREATE TABLE launches(project text NOT NULL, request_key text NOT NULL, input text NOT NULL, run_id text NOT NULL, PRIMARY KEY(project,request_key));
INSERT INTO launches
SELECT DISTINCT project, item->>'key', item->>'input', item->>'start'
FROM runs CROSS JOIN LATERAL jsonb_array_elements(state->'requests') item;
COMMIT;
