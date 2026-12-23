-- Playbook lessons (src/lib/playbook.ts, docs/emails.md): the switch people use to turn them off in Settings, Notifications.
-- The app runs this file on its own. It sends nothing: lessons stay off until PLAYBOOK_ON in src/lib/playbookPlan.ts is true.

alter table public.notification_prefs add column if not exists playbook boolean not null default true; -- playbook lessons
