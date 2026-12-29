create table public.push_subs(
  endpoint text primary key, user_id uuid not null references public.profiles on delete cascade,
  sub jsonb not null, created_at timestamptz not null default now());
alter table public.push_subs enable row level security;
revoke all on public.push_subs from anon, authenticated;
insert into private.config values('push_secret', replace(gen_random_uuid()::text,'-','')) on conflict do nothing;

create function public.save_push(sub jsonb) returns void language plpgsql security definer set search_path='' as $$
declare e text := sub->>'endpoint';
begin
  if not private.active() then raise exception 'Không hợp lệ'; end if;
  if e is null or length(e)>1000 or pg_column_size(sub)>3000 or e !~ '^https://([a-z0-9-]+\.)*(fcm\.googleapis\.com|push\.services\.mozilla\.com|web\.push\.apple\.com|notify\.windows\.com)/'
    then raise exception 'Dịch vụ thông báo không được hỗ trợ'; end if;
  insert into public.push_subs(endpoint,user_id,sub) values(e,auth.uid(),sub)
    on conflict(endpoint) do update set user_id=excluded.user_id, sub=excluded.sub, created_at=now();
  delete from public.push_subs where user_id=auth.uid() and endpoint not in
    (select p.endpoint from public.push_subs p where p.user_id=auth.uid() order by p.created_at desc limit 10);
end $$;
create function public.delete_push(endpoint text) returns void language sql security definer set search_path='' as
$$ delete from public.push_subs p where p.endpoint=delete_push.endpoint and p.user_id=auth.uid() $$;
create function public.push_key() returns text language sql stable security definer set search_path='' as
$$ select value from private.config where key='vapid_public' and private.active() $$;
create function public.svc_push_secret_ok(secret text) returns boolean language sql stable security definer set search_path='' as
$$ select exists(select 1 from private.config where key='push_secret' and value=secret) $$;
create function public.svc_vapid(pub text, priv text) returns json language plpgsql security definer set search_path='' as $$
begin
  if pub is not null then
    insert into private.config values('vapid_public',pub),('vapid_private',priv) on conflict do nothing;
  end if;
  return json_build_object('publicKey',(select value from private.config where key='vapid_public'),
    'privateKey',(select value from private.config where key='vapid_private'));
end $$;
create function public.svc_push_targets(kind text, id bigint) returns json language plpgsql stable security definer set search_path='' as $$
declare conv bigint; sender uuid; target uuid; title text; body text; tag text; name text; m record; s record;
begin
  if kind='message' then
    select * into m from public.messages x where x.id=svc_push_targets.id;
    if not found or (m.system and m.body !~ 'nhỡ$') then return null; end if;
    conv := m.conversation_id; sender := m.sender_id; tag := 'c'||conv;
    select p.display_name into name from public.profiles p where p.id=sender;
    title := name;
    body := case when m.system then 'Cuộc gọi nhỡ' else 'Đã gửi cho bạn một tin nhắn mới' end;
  else
    select * into s from public.signals x where x.id=svc_push_targets.id and x.data->>'t'='ring';
    if not found then return null; end if;
    sender := s.from_id; target := s.to_id; tag := 'call';
    select p.display_name into name from public.profiles p where p.id=sender;
    title := name;
    body := case when (s.data->>'video')::boolean then '🎥 Đang gọi video cho bạn' else '📞 Đang gọi thoại cho bạn' end;
  end if;
  return json_build_object('payload', json_build_object('title',title,'body',body,'tag',tag,'call',kind='signal'),
    'subs', (select coalesce(json_agg(p.sub),'[]') from public.push_subs p join public.profiles u on u.id=p.user_id
      where u.status='ACTIVE' and p.user_id<>sender
        and case when kind='signal' then p.user_id=target
                 else exists(select 1 from public.members mm where mm.conversation_id=conv and mm.user_id=p.user_id) end));
end $$;
create function public.svc_push_gone(endpoints text[]) returns void language sql security definer set search_path='' as
$$ delete from public.push_subs where endpoint=any(endpoints) $$;
create function private.notify_push() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name='signals' then
    if new.data->>'t' is distinct from 'ring' then return new; end if;
  end if;
  perform net.http_post(url:='https://zfeltssmgfqdctuskwgj.supabase.co/functions/v1/push',
    body:=jsonb_build_object('kind', case when tg_table_name='signals' then 'signal' else 'message' end, 'id', new.id),
    headers:=jsonb_build_object('Content-Type','application/json','x-push-secret',(select value from private.config where key='push_secret')));
  return new;
exception when others then return new;
end $$;
create trigger push_message after insert on public.messages for each row execute function private.notify_push();
create trigger push_call after insert on public.signals for each row execute function private.notify_push();
revoke execute on function public.save_push(jsonb), public.delete_push(text), public.push_key(), public.svc_push_secret_ok(text),
  public.svc_vapid(text,text), public.svc_push_targets(text,bigint), public.svc_push_gone(text[]), private.notify_push() from public, anon, authenticated;
grant execute on function public.save_push(jsonb), public.delete_push(text), public.push_key() to authenticated;
grant execute on function public.svc_push_secret_ok(text), public.svc_vapid(text,text), public.svc_push_targets(text,bigint), public.svc_push_gone(text[]) to service_role;
