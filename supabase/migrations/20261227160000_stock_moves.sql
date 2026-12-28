-- Stock counts that several phones can change at once.
--
-- Counts live inside products.variants. Each phone used to send the whole product with its own
-- counts, so the last phone to save erased what the others had sold. Now a phone sends what it
-- moved ("2 fewer on the road") and the server adds it up, one phone at a time.
--
-- Only adds a table and three functions: the version of MerchPad before this one keeps working.

-- One row per move already counted, so that a move sent twice (answer lost on a bad network)
-- counts once. MerchPad's cleanup deletes the expired ones.
create table public.stock_moves (
  user_id    text not null,
  id         text not null,
  project_id text not null,
  product_id text not null,
  moves      jsonb not null, -- [{ "variantId", "place": "road" | "warehouse", "delta" }]
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '365 days',
  primary key (user_id, id)
);
alter table public.stock_moves enable row level security;

-- The variants as they come from a phone, with the counts the server already has. A variant the
-- server does not know starts at 0: its first count arrives as a move.
create function public.keep_stock_counts(known jsonb, sent jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(
    s.variant || jsonb_build_object(
      'currentStock',   coalesce(k.variant->'roadStock', k.variant->'currentStock', '0'),
      'roadStock',      coalesce(k.variant->'roadStock', k.variant->'currentStock', '0'),
      'warehouseStock', coalesce(k.variant->'warehouseStock', '0')
    ) order by s.position), '[]')
  from jsonb_array_elements(sent) with ordinality as s(variant, position)
  left join jsonb_array_elements(known) as k(variant) on k.variant->>'id' = s.variant->>'id';
$$;

-- Saves everything about a product except its counts. False if it belongs to another account.
create function public.save_product(p_user text, p_product jsonb) returns boolean
language plpgsql set search_path = '' as $$
declare
  p public.products := jsonb_populate_record(null::public.products, p_product);
begin
  insert into public.products as mine
    (id, user_id, project_id, name, description, category, status, variants, created_at, updated_at)
  values
    (p.id, p_user, p.project_id, p.name, p.description, p.category, p.status,
     public.keep_stock_counts('[]', p.variants), coalesce(p.created_at, now()), coalesce(p.updated_at, now()))
  on conflict (id) do update set
    project_id = excluded.project_id, name = excluded.name, description = excluded.description,
    category = excluded.category, status = excluded.status, updated_at = excluded.updated_at,
    variants = public.keep_stock_counts(mine.variants, p.variants)
  where mine.user_id = p_user;
  return found;
end $$;

-- Adds a move to the counts, once, and never below 0. A product or variant that is gone is ignored.
create function public.move_stock(p_user text, p_id text, p_project text, p_product text, p_moves jsonb) returns void
language plpgsql set search_path = '' as $$
begin
  insert into public.stock_moves (user_id, id, project_id, product_id, moves)
  values (p_user, p_id, p_project, p_product, p_moves)
  on conflict do nothing;
  if not found then return; end if;

  update public.products set variants = (
    select coalesce(jsonb_agg(
      v.variant || jsonb_build_object('currentStock', n.road, 'roadStock', n.road, 'warehouseStock', n.warehouse)
      order by v.position), '[]')
    from jsonb_array_elements(variants) with ordinality as v(variant, position)
    cross join lateral (
      select
        greatest(0, coalesce((v.variant->>'roadStock')::int, (v.variant->>'currentStock')::int, 0)
          + coalesce(sum((m->>'delta')::int) filter (where m->>'place' = 'road'), 0)) as road,
        greatest(0, coalesce((v.variant->>'warehouseStock')::int, 0)
          + coalesce(sum((m->>'delta')::int) filter (where m->>'place' = 'warehouse'), 0)) as warehouse
      from jsonb_array_elements(p_moves) as m
      where m->>'variantId' = v.variant->>'id'
    ) as n
  )
  where id = p_product and user_id = p_user;
end $$;

-- Only MerchPad's server may call them.
revoke all on table public.stock_moves from anon, authenticated;
revoke all on function public.keep_stock_counts(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.save_product(text, jsonb) from public, anon, authenticated;
revoke all on function public.move_stock(text, text, text, text, jsonb) from public, anon, authenticated;
grant all on table public.stock_moves to service_role;
grant execute on function public.keep_stock_counts(jsonb, jsonb) to service_role;
grant execute on function public.save_product(text, jsonb) to service_role;
grant execute on function public.move_stock(text, text, text, text, jsonb) to service_role;
