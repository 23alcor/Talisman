-- Short-lived inference work. The Mac polls outbound; its model has no public endpoint.
CREATE TABLE manager_jobs (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  request TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  lease TEXT,
  lease_until INTEGER,
  deadline INTEGER NOT NULL,
  result TEXT,
  error TEXT,
  usage TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX manager_jobs_pending ON manager_jobs(status, deadline);
