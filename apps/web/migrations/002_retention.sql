-- Retention: results are deleted after 90 days and the hashed IP address is cleared after 2 days (purgeExpired in src/lib/checks.ts).
-- Dropping NOT NULL is repeatable: it does nothing when the column is already nullable.

alter table checks alter column ip_hash drop not null;

alter table waitlist alter column ip_hash drop not null;

create index if not exists waitlist_created_idx on waitlist (created_at);
