-- Seenstat web: free checks and the agency waitlist.
-- Statements are separated by a semicolon at the end of a line (the runner splits there). Every statement is repeatable.

create table if not exists checks (
  id text primary key,
  domain text not null,
  country text,
  -- queued, running, done, failed
  status text not null default 'queued',
  -- What was asked for, plus "fake": true for example results of the fake engine.
  input jsonb not null default '{}'::jsonb,
  -- The full CheckResult of @seenstat/core once done.
  result jsonb,
  -- Reserved worst case while the check runs, the measured cost (usage.cost) once it is done.
  cost_usd double precision not null default 0,
  -- sha256 of salt and client IP. The IP itself is never stored.
  ip_hash text not null,
  -- Live progress while running: { stage, done, total }.
  progress jsonb,
  -- Short public error text when failed. Never contains key material.
  error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create index if not exists checks_domain_created_idx on checks (domain, created_at desc);

create index if not exists checks_ip_created_idx on checks (ip_hash, created_at desc);

create index if not exists checks_created_idx on checks (created_at desc);

create table if not exists waitlist (
  id bigint generated always as identity primary key,
  -- Stored lower case, so the same address cannot sign up twice.
  email text not null unique,
  agency text not null,
  clients integer not null,
  website text,
  ip_hash text not null,
  created_at timestamptz not null default now()
);
