CREATE TABLE IF NOT EXISTS public.gm_executions (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id    integer NOT NULL REFERENCES public.tenants(id),
  request_id   text NOT NULL,
  cmd          text NOT NULL DEFAULT '',
  player_ids   text NOT NULL DEFAULT '',
  status       text NOT NULL DEFAULT 'processing',
  operator     text NOT NULL DEFAULT '',
  approver     text NOT NULL DEFAULT '',
  work_order   text NOT NULL DEFAULT '',
  attempt      integer NOT NULL DEFAULT 1,
  result       jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS gm_executions_tenant_request_key ON public.gm_executions (tenant_id, request_id);
CREATE INDEX IF NOT EXISTS gm_executions_tenant_status_created_idx ON public.gm_executions (tenant_id, status, created_at DESC);
CREATE TABLE IF NOT EXISTS public.gm_execution_audit (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id    integer NOT NULL REFERENCES public.tenants(id),
  request_id   text NOT NULL DEFAULT '',
  cmd          text NOT NULL DEFAULT '',
  kind         text NOT NULL DEFAULT 'execution',
  operator     text NOT NULL DEFAULT '',
  approver     text NOT NULL DEFAULT '',
  work_order   text NOT NULL DEFAULT '',
  player_ids   text NOT NULL DEFAULT '',
  risk         text NOT NULL DEFAULT '',
  params       jsonb NOT NULL DEFAULT '{}'::jsonb,
  changes      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gm_execution_audit_tenant_created_idx ON public.gm_execution_audit (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS gm_execution_audit_request_idx ON public.gm_execution_audit (tenant_id, request_id);
CREATE TABLE IF NOT EXISTS public.gm_player_profiles (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id    integer NOT NULL REFERENCES public.tenants(id),
  player_id    text NOT NULL,
  data         jsonb NOT NULL DEFAULT '{}'::jsonb,
  version      integer NOT NULL DEFAULT 1,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS gm_player_profiles_tenant_player_key ON public.gm_player_profiles (tenant_id, player_id);
ALTER TABLE public.gm_executions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gm_execution_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gm_player_profiles ENABLE ROW LEVEL SECURITY;
