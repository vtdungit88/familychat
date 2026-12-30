-- Quản lý máy tính trong gia đình. Bảng không cấp quyền trực tiếp, mọi truy cập qua RPC.
create table public.devices(
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users on delete cascade,
  name text not null, secret_hash text not null,
  locked boolean not null default false, grant_until timestamptz,
  off_at text, allow_from text, allow_to text, daily_limit int, pin_hash text,
  state text, last_seen timestamptz, created_at timestamptz not null default now());
create table public.device_commands(
  id bigserial primary key, device_id uuid not null references public.devices on delete cascade,
  kind text not null check(kind in('shutdown','cancel','message')), arg text,
  created_at timestamptz not null default now(), done_at timestamptz);
create table public.device_usage(
  device_id uuid not null references public.devices on delete cascade, day date not null,
  app text not null, seconds int not null, primary key(device_id,day,app));
alter table public.devices enable row level security;
alter table public.device_commands enable row level security;
alter table public.device_usage enable row level security;
revoke all on public.devices, public.device_commands, public.device_usage from anon, authenticated;

create function private.hash(t text) returns text language sql immutable set search_path='' as
$$ select encode(sha256(convert_to(t,'UTF8')),'hex') $$;

-- người đang đăng nhập trên máy đó tự đưa máy vào quản lý
create function public.device_enroll(name text) returns json language plpgsql security definer set search_path='' as $$
declare i uuid; s text := replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
begin
  if not private.active() then raise exception 'Không hợp lệ'; end if;
  if (select count(*) from public.devices d where d.owner_id=auth.uid())>=5 then raise exception 'Mỗi người tối đa 5 máy'; end if;
  insert into public.devices(owner_id,name,secret_hash)
    values(auth.uid(), coalesce(nullif(left(trim(device_enroll.name),40),''),'Máy tính'), private.hash(s)) returning id into i;
  perform private.log('device.add', device_enroll.name);
  return json_build_object('id',i,'secret',s);
end $$;

-- quản trị viên xem mọi máy, thành viên chỉ xem máy của mình
create function public.device_list() returns json language plpgsql stable security definer set search_path='' as $$
begin
  if not private.active() then raise exception 'Không hợp lệ'; end if;
  return (select coalesce(json_agg(json_build_object('id',d.id,'name',d.name,'owner',p.display_name,'locked',d.locked,
      'grant_until',d.grant_until,'off_at',d.off_at,'allow_from',d.allow_from,'allow_to',d.allow_to,'daily_limit',d.daily_limit,
      'has_pin',d.pin_hash is not null,'state',d.state,'online',coalesce(d.last_seen>now()-interval '45 seconds',false),'last_seen',d.last_seen,
      'usage',(select coalesce(json_agg(u order by u.day desc, u.seconds desc),'[]') from
        (select day,app,seconds from public.device_usage x where x.device_id=d.id and x.day>(now() at time zone 'Asia/Ho_Chi_Minh')::date-7) u)
    ) order by d.created_at),'[]')
    from public.devices d join public.profiles p on p.id=d.owner_id where private.is_admin() or d.owner_id=auth.uid());
end $$;

create function public.device_control(device uuid, action text, arg text default null) returns void language plpgsql security definer set search_path='' as $$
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
  elsif action in('shutdown','cancel','message') then
    if action='shutdown' and coalesce(arg::int,-1) not between 0 and 1440 then raise exception 'Số phút không hợp lệ'; end if;
    if action='message' and coalesce(length(trim(arg)),0) not between 1 and 200 then raise exception 'Lời nhắn dài 1 đến 200 ký tự'; end if;
    insert into public.device_commands(device_id,kind,arg) values(device,action,arg);
  elsif action='rename' then update public.devices d set name=left(trim(arg),40) where d.id=device and length(trim(arg))>0;
  elsif action='remove' then delete from public.devices d where d.id=device;
  else raise exception 'Thao tác không hợp lệ'; end if;
  perform private.log('device.'||action, n);
end $$;

create function public.device_policy(device uuid, off_at text, allow_from text, allow_to text, daily_limit int, pin text) returns void
language plpgsql security definer set search_path='' as $$
declare t constant text := '^([01][0-9]|2[0-3]):[0-5][0-9]$';
begin
  if not private.is_admin() then raise exception 'Chỉ quản trị viên được đặt lịch'; end if;
  if coalesce(off_at,'00:00')!~t or coalesce(allow_from,'00:00')!~t or coalesce(allow_to,'00:00')!~t
    or (allow_from is null)<>(allow_to is null) or coalesce(daily_limit,1) not between 1 and 1440
    or coalesce(pin,'000000')!~'^[0-9]{6,10}$' and pin<>'' then raise exception 'Giá trị không hợp lệ'; end if;
  -- pin: null = giữ nguyên, rỗng = bỏ
  update public.devices d set off_at=device_policy.off_at, allow_from=device_policy.allow_from, allow_to=device_policy.allow_to,
    daily_limit=device_policy.daily_limit,
    pin_hash=case when pin is null then d.pin_hash when pin='' then null else private.hash(d.id::text||pin) end
    where d.id=device;
  perform private.log('device.policy', (select d.name from public.devices d where d.id=device));
end $$;

-- ứng dụng trên máy gọi bằng khoá riêng của máy
create function public.device_sync(device uuid, secret text, state text, usage jsonb, done bigint[]) returns json
language plpgsql security definer set search_path='' as $$
declare d public.devices; today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  select * into d from public.devices x where x.id=device and x.secret_hash=private.hash(secret);
  if not found then return json_build_object('removed',true); end if;
  update public.devices x set last_seen=now(), state=left(device_sync.state,20) where x.id=device;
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

revoke execute on function public.device_enroll(text), public.device_list(), public.device_control(uuid,text,text),
  public.device_policy(uuid,text,text,text,int,text), public.device_sync(uuid,text,text,jsonb,bigint[]), private.hash(text) from public, anon, authenticated;
grant execute on function public.device_enroll(text), public.device_list(), public.device_control(uuid,text,text),
  public.device_policy(uuid,text,text,text,int,text) to authenticated;
grant execute on function public.device_sync(uuid,text,text,jsonb,bigint[]) to anon, authenticated;
select cron.schedule('familychat-usage','30 3 * * *', $$
  delete from public.device_usage where day<current_date-90;
  delete from public.device_commands where created_at<now()-interval '7 days' $$);
