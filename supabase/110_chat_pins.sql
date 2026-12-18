-- Zippie Chats (the chats sidebar): pin a chat to the top, or archive it out of the list without deleting it.
-- Safe to run twice; the code reads chats without these columns until it has run.

alter table public.ask_threads add column if not exists pinned_at timestamptz;
alter table public.ask_threads add column if not exists archived_at timestamptz;
