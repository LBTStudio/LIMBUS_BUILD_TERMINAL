-- Per-recovery-key history pruning for the optional LBT account vault.
-- The function only touches the single vault_id provided by the trusted Edge Function.
-- Do not run a project-wide cleanup here: existing user recovery history must not be
-- removed merely because this migration is deployed.

create or replace function public.lbt_prune_account_vault_history(
  p_vault_id uuid,
  p_max_bytes bigint default 1572864
)
returns integer
language plpgsql
security invoker
set search_path = pg_catalog, public
as $function$
declare
  v_deleted integer := 0;
begin
  if p_vault_id is null
     or p_max_bytes is null
     or p_max_bytes < 65536
     or p_max_bytes > 4194304 then
    raise exception 'Invalid per-vault history budget';
  end if;

  with hourly_bucket_rows as (
    select
      id,
      saved_at,
      revision,
      row_number() over (
        partition by date_trunc('hour', saved_at at time zone 'UTC')
        order by saved_at desc, revision desc
      ) as bucket_position
    from public.lbt_account_vault_versions
    where vault_id = p_vault_id
      and saved_at >= now() - interval '48 hours'
  ),
  hourly_candidates as (
    select id, saved_at, revision
    from hourly_bucket_rows
    where bucket_position = 1
  ),
  hourly_ranked as (
    select
      id,
      saved_at,
      revision,
      row_number() over (order by saved_at desc, revision desc) as position
    from hourly_candidates
  ),
  hourly_keep as (
    select id from hourly_ranked where position <= 48
  ),
  daily_bucket_rows as (
    select
      id,
      saved_at,
      revision,
      row_number() over (
        partition by (saved_at at time zone 'UTC')::date
        order by saved_at desc, revision desc
      ) as bucket_position
    from public.lbt_account_vault_versions
    where vault_id = p_vault_id
      and saved_at < now() - interval '48 hours'
      and saved_at >= now() - interval '16 days'
  ),
  daily_candidates as (
    select id, saved_at, revision
    from daily_bucket_rows
    where bucket_position = 1
  ),
  daily_ranked as (
    select
      id,
      saved_at,
      revision,
      row_number() over (order by saved_at desc, revision desc) as position
    from daily_candidates
  ),
  retained_candidates as (
    select id from hourly_keep
    union
    select id from daily_ranked where position <= 14
  ),
  budget_ranked as (
    select
      versions.id,
      row_number() over (order by versions.saved_at desc, versions.revision desc) as generation_position,
      sum(pg_column_size(versions.payload)) over (
        order by versions.saved_at desc, versions.revision desc
        rows between unbounded preceding and current row
      ) as cumulative_bytes
    from public.lbt_account_vault_versions as versions
    inner join retained_candidates using (id)
    where versions.vault_id = p_vault_id
  ),
  deleted as (
    delete from public.lbt_account_vault_versions as versions
    where versions.vault_id = p_vault_id
      and versions.id not in (
        select id
        from budget_ranked
        where generation_position <= 62
          and cumulative_bytes <= p_max_bytes
      )
    returning 1
  )
  select count(*)::integer into v_deleted from deleted;

  return v_deleted;
end;
$function$;

revoke all on function public.lbt_prune_account_vault_history(uuid, bigint)
  from public, anon, authenticated;
grant execute on function public.lbt_prune_account_vault_history(uuid, bigint)
  to service_role;

comment on function public.lbt_prune_account_vault_history(uuid, bigint) is
  'Retains hourly/daily recovery points within one vault_id and a per-vault byte budget; never prunes another recovery key.';
