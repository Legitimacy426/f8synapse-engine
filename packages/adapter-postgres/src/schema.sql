-- f8synapse PostgreSQL Schema
-- Reference DDL for all tables used by @f8synapse/adapter-postgres
-- All CREATE TABLE statements are idempotent (IF NOT EXISTS)

-- Workflow executions table
CREATE TABLE IF NOT EXISTS f8synapse_executions (
  id UUID PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  workflow_id TEXT NOT NULL,
  status TEXT NOT NULL,
  state JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for efficient querying by tenant and status
CREATE INDEX IF NOT EXISTS idx_executions_tenant_status
  ON f8synapse_executions (tenant_id, status);

CREATE INDEX IF NOT EXISTS idx_executions_tenant_workflow
  ON f8synapse_executions (tenant_id, workflow_id);

-- Execution checkpoints for durable recovery
CREATE TABLE IF NOT EXISTS f8synapse_checkpoints (
  id UUID PRIMARY KEY,
  execution_id UUID NOT NULL REFERENCES f8synapse_executions(id) ON DELETE CASCADE,
  tenant_id TEXT NOT NULL,
  node_id TEXT NOT NULL,
  state JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_checkpoints_execution_id
  ON f8synapse_checkpoints (execution_id, tenant_id);

-- Audit trail for execution events
CREATE TABLE IF NOT EXISTS f8synapse_audit (
  id UUID PRIMARY KEY,
  execution_id UUID NOT NULL,
  tenant_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  node_id TEXT,
  details JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_execution_id
  ON f8synapse_audit (execution_id, tenant_id, created_at);

-- Workflow definitions storage
CREATE TABLE IF NOT EXISTS f8synapse_workflows (
  id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  definition JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (id, tenant_id)
);

-- Secrets storage (tenant-scoped key-value pairs)
CREATE TABLE IF NOT EXISTS f8synapse_secrets (
  tenant_id TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (tenant_id, key)
);
