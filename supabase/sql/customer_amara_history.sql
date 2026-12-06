begin;

create table if not exists public.gr_amara_conversations (
    id uuid primary key default gen_random_uuid(),

    user_id uuid not null
        references auth.users(id)
        on delete cascade,

    title text not null
        check (
            char_length(title) between 1 and 120
        ),

    messages jsonb not null
        default '[]'::jsonb,

    conversation_state jsonb not null
        default '{}'::jsonb,

    revision integer not null
        default 1
        check (revision > 0),

    created_at timestamptz not null
        default now(),

    updated_at timestamptz not null
        default now(),

    constraint gr_amara_messages_array
        check (
            jsonb_typeof(messages) = 'array'
        ),

    constraint gr_amara_state_object
        check (
            jsonb_typeof(conversation_state) = 'object'
        ),

    constraint gr_amara_messages_size
        check (
            octet_length(messages::text) <= 2097152
        ),

    constraint gr_amara_state_size
        check (
            octet_length(conversation_state::text) <= 4096
        )
);

create index if not exists
    gr_amara_conversations_user_updated_idx

on public.gr_amara_conversations (
    user_id,
    updated_at desc,
    id desc
);

alter table public.gr_amara_conversations
    enable row level security;

revoke all on table public.gr_amara_conversations
    from public, anon, authenticated;

grant select, insert, delete
    on table public.gr_amara_conversations
    to authenticated;

grant update (
    title,
    messages,
    conversation_state,
    revision,
    updated_at
)
    on public.gr_amara_conversations
    to authenticated;

drop policy if exists gr_amara_select_own
    on public.gr_amara_conversations;

create policy gr_amara_select_own
    on public.gr_amara_conversations
    for select
    to authenticated
    using (
        user_id = (select auth.uid())

        and coalesce(
            (select auth.jwt()) ->> 'is_anonymous',
            'false'
        ) = 'false'
    );

drop policy if exists gr_amara_insert_own
    on public.gr_amara_conversations;

create policy gr_amara_insert_own
    on public.gr_amara_conversations
    for insert
    to authenticated
    with check (
        user_id = (select auth.uid())

        and coalesce(
            (select auth.jwt()) ->> 'is_anonymous',
            'false'
        ) = 'false'
    );

drop policy if exists gr_amara_update_own
    on public.gr_amara_conversations;

create policy gr_amara_update_own
    on public.gr_amara_conversations
    for update
    to authenticated
    using (
        user_id = (select auth.uid())

        and coalesce(
            (select auth.jwt()) ->> 'is_anonymous',
            'false'
        ) = 'false'
    )
    with check (
        user_id = (select auth.uid())

        and coalesce(
            (select auth.jwt()) ->> 'is_anonymous',
            'false'
        ) = 'false'
    );

drop policy if exists gr_amara_delete_own
    on public.gr_amara_conversations;

create policy gr_amara_delete_own
    on public.gr_amara_conversations
    for delete
    to authenticated
    using (
        user_id = (select auth.uid())

        and coalesce(
            (select auth.jwt()) ->> 'is_anonymous',
            'false'
        ) = 'false'
    );

notify pgrst, 'reload schema';

commit;