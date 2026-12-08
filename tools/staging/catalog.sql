-- Portable public schema contract, excluding ownership/OIDs/timestamps.
select 'column' as kind, c.relname || '.' || a.attname as name,
  jsonb_build_object('type',format_type(a.atttypid,a.atttypmod),'not_null',a.attnotnull,
    'default',pg_get_expr(d.adbin,d.adrelid))::text as definition
from pg_class c join pg_attribute a on a.attrelid=c.oid
left join pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum
where c.relnamespace='public'::regnamespace and c.relkind='r' and a.attnum>0 and not a.attisdropped
union all
select 'constraint', c.relname || '.' || k.conname, pg_get_constraintdef(k.oid)
from pg_constraint k join pg_class c on c.oid=k.conrelid where c.relnamespace='public'::regnamespace
  -- PG18 catalogs NOT NULL separately; PG17 uses attnotnull. Checked above.
  and k.contype <> 'n'
union all
select 'index', indexname,indexdef from pg_indexes where schemaname='public'
union all
select 'policy',tablename || '.' || policyname,
  jsonb_build_object('permissive',permissive,'roles',roles,'cmd',cmd,'qual',qual,'check',with_check)::text
from pg_policies where schemaname='public'
union all
select 'function',p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',pg_get_functiondef(p.oid)
from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind='f'
  and not exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e')
union all
select 'trigger', c.relname || '.' || t.tgname, pg_get_triggerdef(t.oid)
from pg_trigger t join pg_class c on c.oid=t.tgrelid
where c.relnamespace='public'::regnamespace and not t.tgisinternal
union all
select 'rls',relname,jsonb_build_object('enabled',relrowsecurity,'forced',relforcerowsecurity)::text
from pg_class where relnamespace='public'::regnamespace and relkind='r'
union all
select 'table_acl',c.relname || '.' || r.role || '.' || p.privilege,
  has_table_privilege(r.role,c.oid,p.privilege)::text
from pg_class c cross join (values ('anon'),('authenticated'),('service_role')) r(role)
  cross join (values ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'),('REFERENCES'),('TRIGGER')) p(privilege)
where c.relnamespace='public'::regnamespace and c.relkind='r'
union all
select 'column_acl',c.relname || '.' || a.attname || '.' || r.role || '.' || p.privilege,
  has_column_privilege(r.role,c.oid,a.attnum,p.privilege)::text
from pg_class c join pg_attribute a on a.attrelid=c.oid
  cross join (values ('anon'),('authenticated'),('service_role')) r(role)
  cross join (values ('SELECT'),('INSERT'),('UPDATE'),('REFERENCES')) p(privilege)
where c.relnamespace='public'::regnamespace and c.relkind='r' and a.attnum>0 and not a.attisdropped
union all
select 'function_acl',p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ').' || r.role,
  has_function_privilege(r.role,p.oid,'EXECUTE')::text
from pg_proc p cross join (values ('anon'),('authenticated'),('service_role')) r(role)
where p.pronamespace='public'::regnamespace and p.prokind='f'
  and not exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e')
union all
select 'source',source,sha256 from constellia_staging.manifest
order by kind,name;
