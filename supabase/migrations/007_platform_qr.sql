set local search_path = tableflow, public;

create function platform_tables(p_restaurant uuid) returns jsonb
language plpgsql stable security definer set search_path = tableflow as $$
begin
  perform require_platform_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'label', label, 'active', active, 'token', qr_token) order by length(label), label)
    from dining_tables where restaurant_id = p_restaurant and not removed), '[]'::jsonb);
end $$;

-- A new QR code for one table. The printed one stops working.
create function platform_new_code(p_restaurant uuid, p_table uuid) returns void
language plpgsql security definer set search_path = tableflow as $$
begin
  perform require_platform_admin();
  update dining_tables set qr_token = replace(gen_random_uuid()::text,'-','') where id = p_table and restaurant_id = p_restaurant and not removed;
  if not found then raise exception 'TF_TABLE_MISSING'; end if;
end $$;

revoke all on function platform_tables(uuid), platform_new_code(uuid,uuid) from public;
grant execute on function platform_tables(uuid), platform_new_code(uuid,uuid) to tableflow_staff;
