create extension if not exists pg_cron;
create extension if not exists pg_net;
-- 19:00 UTC = 10 p.m. in Addis. Replace both PASTE values.
select cron.schedule('nightly', '0 19 * * *', $$
  select net.http_post(url := 'PASTE_PROJECT_URL/functions/v1/tg',
    headers := '{"x-cron":"PASTE_CRON_SECRET"}'::jsonb, timeout_milliseconds := 30000)
$$);
