-- Checks the database rules on a local PostgreSQL (not on the live database!).
--   createdb kpt_test && psql -d kpt_test -f tests/schema-test.sql
\set ON_ERROR_STOP on
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; create role authenticated nologin; end if;
end $$;
create schema if not exists extensions;
grant usage on schema extensions, public to anon, authenticated;
\i supabase/schema.sql
select public.set_passcode('test-passcode');

set role anon;
select set_config('request.headers', '{}', false);
do $$ begin
  assert (select count(*) from public.solvents) = 0, 'data visible without passcode';
  assert not public.check_passcode(), 'passcode accepted when missing';
end $$;

select set_config('request.headers', '{"x-lab-passcode":"test-passcode"}', false);
do $$
declare p1 public.polymers; p2 public.polymers; d public.depositions;
begin
  assert public.check_passcode(), 'correct passcode rejected';
  p1 := public.save_polymer('{"short_code":"p3ht","name":"P3HT","date_delivered":"2026-03-14"}');
  p2 := public.save_polymer('{"short_code":"P3HT","name":"P3HT b","date_delivered":"2026-03-20"}');
  assert p1.sample_id = 'P3HT-0326' and p2.sample_id = 'P3HT-0326-2', 'sample ids';
  d := public.save_deposition(jsonb_build_object('polymer_id', p1.id, 'deposited_on', '2026-04-01', 'machine', 'Oxford AFM'));
  assert d.deposition_code = 'P3HT-0326-D1', 'deposition code';
  delete from public.depositions where id = d.id;
  d := public.save_deposition(jsonb_build_object('polymer_id', p1.id, 'deposited_on', '2026-04-01', 'machine', 'Oxford AFM'));
  assert d.deposition_code = 'P3HT-0326-D2', 'deposition numbers must not be reused';
  p1 := public.save_polymer(jsonb_build_object('id', p1.id, 'short_code', 'XX', 'name', 'P3HT', 'date_delivered', '2026-03-14'));
  assert p1.sample_id = 'P3HT-0326', 'sample id must be frozen once depositions exist';
end $$;
reset role;
\echo 'Schema tests passed'
