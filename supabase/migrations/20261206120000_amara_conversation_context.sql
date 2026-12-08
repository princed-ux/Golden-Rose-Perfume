
begin;

create table if not exists public.gr_amara_customer_preferences (
  user_id uuid primary key
    references auth.users(id) on delete cascade,

  preferred_style text not null
    check (
      preferred_style in (
        'woody',
        'floral',
        'fresh',
        'sweet',
        'fruity',
        'musk',
        'amber'
      )
    ),

  updated_at timestamptz not null default now()
);

alter table public.gr_amara_customer_preferences
  enable row level security;

revoke all on table public.gr_amara_customer_preferences
  from public, anon, authenticated;

grant select, insert, delete
  on table public.gr_amara_customer_preferences
  to authenticated;

grant update (preferred_style, updated_at)
  on table public.gr_amara_customer_preferences
  to authenticated;

drop policy if exists gr_amara_preference_owner
  on public.gr_amara_customer_preferences;

create policy gr_amara_preference_owner
  on public.gr_amara_customer_preferences
  for all
  to authenticated
  using (
    user_id = (select auth.uid())
    and coalesce(
      (select auth.jwt())->>'is_anonymous',
      'false'
    ) = 'false'
  )
  with check (
    user_id = (select auth.uid())
    and coalesce(
      (select auth.jwt())->>'is_anonymous',
      'false'
    ) = 'false'
  );


-- ============================================================
-- AMARA CUSTOMER ACCESS
--
-- Only verified customer identities and active owners may
-- access Amara. Employees cannot bypass workspace restrictions
-- by calling the customer assistant directly.
--
-- This function is callable only by the trusted backend.
-- ============================================================

create or replace function public.gr_amara_customer_access(
  p_user_id uuid
)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select
    p_user_id is not null
    and not exists (
      select 1
      from golden_rose.staff_members s
      where s.user_id = p_user_id
        and (
          s.role is distinct from 'owner'
          or s.status is distinct from 'active'
          or s.revoked_at is not null
        )
    );
$$;

revoke all on function
  public.gr_amara_customer_access(uuid)
  from public, anon, authenticated;

grant execute on function
  public.gr_amara_customer_access(uuid)
  to service_role;


-- ============================================================
-- OWNED CONVERSATION CONTEXT
--
-- Reads remain subject to the customer's own RLS permissions.
-- Conversation identifiers alone never authorize access.
-- ============================================================

create or replace function public.gr_amara_conversation_context(
  p_conversation_id uuid,
  p_revision integer
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'state',
    c.conversation_state,

    'preferredStyle',
    p.preferred_style,

    'messages',
    (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'role',
            m.item->>'role',

            'text',
            left(m.item->>'text', 600)
          )
          order by m.position
        ),
        '[]'::jsonb
      )
      from (
        select
          i as position,
          c.messages->i as item

        from generate_series(
          greatest(
            0,
            jsonb_array_length(c.messages) - 10
          ),
          jsonb_array_length(c.messages) - 1
        ) as i
      ) as m

      where m.item->>'role' in ('customer', 'amara')
        and jsonb_typeof(m.item->'text') = 'string'
        and m.item->>'retryable' is distinct from 'true'
    )
  )

  from public.gr_amara_conversations c

  left join public.gr_amara_customer_preferences p
    on p.user_id = c.user_id

  where c.id = p_conversation_id
    and c.user_id = (select auth.uid())
    and c.revision = p_revision;
$$;

revoke all on function
  public.gr_amara_conversation_context(uuid, integer)
  from public, anon;

grant execute on function
  public.gr_amara_conversation_context(uuid, integer)
  to authenticated;

commit;
