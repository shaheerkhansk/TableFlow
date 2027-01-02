set local search_path = tableflow, public;

-- New QR codes are the platform owner's job now.
revoke update (qr_token) on dining_tables from tableflow_staff;

-- The restaurant's own panel wears its theme.
create or replace function my_account() returns jsonb
language sql stable security definer set search_path = tableflow as $$
  select jsonb_build_object('platformAdmin', is_platform_admin(), 'restaurant', (
    select jsonb_build_object('name', r.name, 'theme', r.theme, 'brandColor', r.brand_color, 'role', u.role, 'access', restaurant_access(r.id),
      'paidUntil', s.current_period_end, 'holdReason', s.hold_reason, 'monthlyFeeMinor', s.monthly_fee_minor)
    from users u join restaurants r on r.id = u.restaurant_id join subscriptions s on s.restaurant_id = r.id
    where u.id = nullif(current_setting('tableflow.user_id', true),'')::uuid))
$$;

