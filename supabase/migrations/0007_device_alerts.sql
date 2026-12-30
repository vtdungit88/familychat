alter table public.device_commands drop constraint device_commands_kind_check;
alter table public.device_commands add constraint device_commands_kind_check check(kind in('shutdown','restart','cancel','message'));
alter table public.devices add column alerted boolean not null default false;
create table public.device_alerts(
  id bigserial primary key, device_id uuid not null references public.devices on delete cascade,
  body text not null, created_at timestamptz not null default now());
alter table public.device_alerts enable row level security;
revoke all on public.device_alerts from anon, authenticated;

create function private.notify_alert() returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform net.http_post(url:='https://zfeltssmgfqdctuskwgj.supabase.co/functions/v1/push',
    body:=jsonb_build_object('kind','alert','id',new.id),
    headers:=jsonb_build_object('Content-Type','application/json','x-push-secret',(select value from private.config where key='push_secret')));
  return new;
exception when others then return new;
end $$;
create trigger push_alert after insert on public.device_alerts for each row execute function private.notify_alert();
revoke execute on function private.notify_alert() from public, anon, authenticated;

create or replace function public.svc_push_targets(kind text, id bigint) returns json language plpgsql stable security definer set search_path='' as $$
declare conv bigint; sender uuid; target uuid; title text; body text; tag text; name text; m record; s record;
begin
  if kind='alert' then
    select a.body, d.name, d.id into body, name, target from public.device_alerts a join public.devices d on d.id=a.device_id where a.id=svc_push_targets.id;
    if not found then return null; end if;
    return json_build_object('payload', json_build_object('title','⚠️ '||name,'body',body,'tag','dev'||target,'call',false),
      'subs', (select coalesce(json_agg(p.sub),'[]') from public.push_subs p join public.profiles u on u.id=p.user_id
        where u.status='ACTIVE' and u.role<>'MEMBER'));
  end if;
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

create or replace function public.device_control(device uuid, action text, arg text default null) returns void language plpgsql security definer set search_path='' as $$
declare n text; m int;
begin
  if not private.is_admin() then raise exception 'Chỉ quản trị viên được điều khiển máy'; end if;
  select d.name into n from public.devices d where d.id=device for update;
  if not found then raise exception 'Không tìm thấy máy'; end if;
  if action='lock' then update public.devices d set locked=true, grant_until=null where d.id=device;
  elsif action='unlock' then
    m := coalesce(arg::int,0);
    if m not between 0 and 1440 then raise exception 'Số phút không hợp lệ'; end if;
    update public.devices d set locked=false, grant_until=case when m>0 then now()+make_interval(mins=>m) end where d.id=device;
  elsif action in('shutdown','restart','cancel','message') then
    if action in('shutdown','restart') and coalesce(arg::int,-1) not between 0 and 1440 then raise exception 'Số phút không hợp lệ'; end if;
    if action='message' and coalesce(length(trim(arg)),0) not between 1 and 200 then raise exception 'Lời nhắn dài 1 đến 200 ký tự'; end if;
    insert into public.device_commands(device_id,kind,arg) values(device,action,arg);
  elsif action='rename' then update public.devices d set name=left(trim(arg),40) where d.id=device and length(trim(arg))>0;
  elsif action='remove' then delete from public.devices d where d.id=device;
  else raise exception 'Thao tác không hợp lệ'; end if;
  perform private.log('device.'||action, n);
end $$;

create or replace function public.device_sync(device uuid, secret text, state text, usage jsonb, done bigint[]) returns json
language plpgsql security definer set search_path='' as $$
declare d public.devices; today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  select * into d from public.devices x where x.id=device and x.secret_hash=private.hash(secret) for update;
  if not found then return json_build_object('removed',true); end if;
  if state='uninstall' and d.state is distinct from 'uninstall' then
    insert into public.device_alerts(device_id,body) values(device,'Ứng dụng quản lý đang bị gỡ khỏi máy.');
  elsif d.state like '%+p' and state in('active','locked') then
    insert into public.device_alerts(device_id,body) values(device,'Chế độ chống gỡ trên máy đã bị tắt.');
  end if;
  -- tắt máy giữ nguyên dấu "+p" để lần bật sau không bị báo nhầm
  update public.devices x set last_seen=now(), alerted=(device_sync.state='uninstall'),
    state=case when device_sync.state='off' and d.state like '%+p' then 'off+p' else left(device_sync.state,20) end where x.id=device;
  update public.device_commands c set done_at=now() where c.device_id=device and c.id=any(done);
  if jsonb_typeof(usage)='array' and jsonb_array_length(usage)<=200 then
    insert into public.device_usage as u(device_id,day,app,seconds)
      select device, (e->>'day')::date, left(e->>'app',80), max(least((e->>'seconds')::int,86400))
      from jsonb_array_elements(usage) e
      where (e->>'day')::date between today-2 and today+1 and (e->>'seconds')::int>0 and length(e->>'app')>0
      group by 2,3
    on conflict(device_id,day,app) do update set seconds=greatest(u.seconds,excluded.seconds);
  end if;
  return json_build_object('locked',d.locked,
    'grant_seconds',greatest(0,coalesce(extract(epoch from d.grant_until-now()),0))::int,
    'off_at',d.off_at,'allow_from',d.allow_from,'allow_to',d.allow_to,'daily_limit',d.daily_limit,'pin_hash',d.pin_hash,
    'commands',(select coalesce(json_agg(json_build_object('id',c.id,'kind',c.kind,'arg',c.arg) order by c.id),'[]')
      from public.device_commands c where c.device_id=device and c.done_at is null and c.created_at>now()-interval '10 minutes'
        and not c.id=any(done)));
end $$;

create function private.check_devices() returns void language sql security definer set search_path='' as $$
  with gone as (
    update public.devices d set alerted=true
     where not d.alerted and d.last_seen<now()-interval '3 minutes' and coalesce(d.state,'') not like 'off%'
       -- không báo khi chính cha mẹ hẹn tắt, hoặc đến giờ tự tắt
       and not exists(select 1 from public.device_commands c where c.device_id=d.id and c.kind in('shutdown','restart')
             and c.created_at + make_interval(mins=>coalesce(c.arg::int,0)+5) > d.last_seen)
       and (d.off_at is null or mod((extract(epoch from (d.last_seen at time zone 'Asia/Ho_Chi_Minh')::time - d.off_at::time)::int+86400),86400)>900)
    returning d.id)
  insert into public.device_alerts(device_id,body)
    select id,'Mất kết nối bất thường: máy bị tắt ngang, mất mạng, hoặc ứng dụng quản lý bị tắt.' from gone $$;
revoke execute on function private.check_devices() from public, anon, authenticated;
select cron.schedule('familychat-devices','* * * * *','select private.check_devices()');

create or replace function public.device_list() returns json language plpgsql stable security definer set search_path='' as $$
begin
  if not private.active() then raise exception 'Không hợp lệ'; end if;
  return (select coalesce(json_agg(json_build_object('id',d.id,'name',d.name,'owner',p.display_name,'locked',d.locked,
      'grant_until',d.grant_until,'off_at',d.off_at,'allow_from',d.allow_from,'allow_to',d.allow_to,'daily_limit',d.daily_limit,
      'has_pin',d.pin_hash is not null,'state',d.state,'online',coalesce(d.last_seen>now()-interval '45 seconds' and d.state not like 'off%',false),'last_seen',d.last_seen,
      'alerts',(select coalesce(json_agg(a),'[]') from (select x.body,x.created_at from public.device_alerts x
          where x.device_id=d.id and x.created_at>now()-interval '7 days' order by x.id desc limit 3) a),
      'usage',(select coalesce(json_agg(u order by u.day desc, u.seconds desc),'[]') from
        (select day,app,seconds from public.device_usage x where x.device_id=d.id and x.day>(now() at time zone 'Asia/Ho_Chi_Minh')::date-7) u)
    ) order by d.created_at),'[]')
    from public.devices d join public.profiles p on p.id=d.owner_id where private.is_admin() or d.owner_id=auth.uid());
end $$;
