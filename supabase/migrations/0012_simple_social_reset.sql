-- XOÁ DỮ LIỆU THỬ (chủ dự án đã đồng ý); giữ lại tài khoản quản trị vtdungit
delete from public.devices;
delete from public.conversations;
delete from public.friends;
delete from public.audit;
delete from auth.users where id not in (select id from public.profiles where super);

-- BỎ MÔ HÌNH GIA ĐÌNH
drop function public.admin_member(uuid,text), public.admin_rename_member(uuid,text), public.admin_invite(boolean), public.admin_overview(),
  public.admin_groups(), public.admin_rename_group(bigint,text), public.admin_delete_group(bigint), public.super_families(), public.super_code(text),
  public.super_revoke(bigint), public.my_context(), public.svc_family_of(text), public.svc_code_ok(text), public.svc_new_family(text,uuid,text,text,text);
drop policy fc_rt_read on realtime.messages;
drop policy fc_rt_write on realtime.messages;
alter table public.profiles drop column role, drop column family_id, add column last_seen timestamptz;
alter table public.profiles alter column status set default 'ACTIVE';
alter table public.conversations drop column family_id,
  add column owner_id uuid references auth.users on delete set null,
  add column helper_id uuid references auth.users on delete set null,
  add column join_code text unique;
alter table public.audit drop column family_id;
drop table public.families;
drop table private.family_codes;
alter table public.devices add column group_id bigint references public.conversations on delete set null,
  add column pin_tries int not null default 0, add column pin_try_at timestamptz;

create or replace function private.log(a text, t text) returns void language sql security definer set search_path='' as
$$ insert into public.audit(actor,action,target) values(auth.uid(),a,t) $$;
create or replace function private.can_see(u uuid) returns boolean language sql stable security definer set search_path='' as $$
  select private.active() and (
    exists(select 1 from public.friends where a=least(u,auth.uid()) and b=greatest(u,auth.uid()))
    or exists(select 1 from public.members x join public.members y using(conversation_id) where x.user_id=auth.uid() and y.user_id=u)) $$;
create or replace function private.can_post(c bigint) returns boolean language sql stable security definer set search_path='' as $$
  select private.in_conv(c) and not exists(select 1 from public.conversations v join public.members m on m.conversation_id=v.id
    where v.id=c and v.type='DIRECT' and m.user_id<>auth.uid() and not private.is_friend(m.user_id)) $$;
create policy fc_rt_read on realtime.messages for select to authenticated using
  (case when realtime.topic() ~ '^conv:[0-9]{1,15}$' then private.in_conv(split_part(realtime.topic(),':',2)::bigint) else false end);
create policy fc_rt_write on realtime.messages for insert to authenticated with check
  (case when realtime.topic() ~ '^conv:[0-9]{1,15}$' then private.can_post(split_part(realtime.topic(),':',2)::bigint) else false end);
grant execute on function private.in_conv(bigint), private.can_post(bigint) to authenticated;

create function public.ping() returns void language sql security definer set search_path='' as
$$ update public.profiles set last_seen=now() where id=auth.uid() and status='ACTIVE' $$;

-- KẾT BẠN
create or replace function public.friend_find(username text) returns json language plpgsql stable security definer set search_path='' as $$
declare p public.profiles; f public.friends;
begin
  if not private.active() then raise exception 'Không hợp lệ'; end if;
  select * into p from public.profiles x where x.username=lower(trim(leading '@' from trim(friend_find.username))) and x.status='ACTIVE';
  if not found or p.id=auth.uid() then return null; end if;
  select * into f from public.friends x where x.a=least(p.id,auth.uid()) and x.b=greatest(p.id,auth.uid());
  return json_build_object('id',p.id,'name',p.display_name,'username',p.username,'avatar',p.avatar,'state',
    case when f.accepted then 'friend' when f.requested_by=auth.uid() then 'sent' when f.a is not null then 'received' else 'none' end);
end $$;
create or replace function public.friend_request(target uuid) returns void language plpgsql security definer set search_path='' as $$
begin
  if not private.active() or target=auth.uid() or not exists(select 1 from public.profiles where id=target and status='ACTIVE')
    then raise exception 'Không kết bạn được'; end if;
  if (select count(*) from public.friends where requested_by=auth.uid() and not accepted)>=20 then raise exception 'Bạn đang có quá nhiều lời mời chờ trả lời'; end if;
  insert into public.friends(a,b,requested_by) values(least(target,auth.uid()),greatest(target,auth.uid()),auth.uid()) on conflict do nothing;
end $$;

-- NHÓM
create function private.join_code() returns text language sql set search_path='' as
$$ select upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)) $$;
create function private.say(c bigint, t text) returns void language sql security definer set search_path='' as
$$ insert into public.messages(conversation_id,sender_id,body,system) values(c,auth.uid(),t,true) $$;
create function private.owns_group(c bigint) returns boolean language sql stable security definer set search_path='' as
$$ select private.in_conv(c) and exists(select 1 from public.conversations where id=c and type='GROUP' and owner_id=auth.uid()) $$;
create function private.check_friends(ids uuid[]) returns void language plpgsql stable security definer set search_path='' as $$
begin
  if cardinality(ids)>50 or exists(select 1 from unnest(ids) x where not private.is_friend(x)
      or not exists(select 1 from public.profiles p where p.id=x and p.status='ACTIVE'))
    then raise exception 'Chỉ thêm được người đã là bạn bè'; end if;
end $$;
create or replace function public.create_conversation(kind text, title text, member_ids uuid[]) returns bigint language plpgsql security definer set search_path='' as $$
declare ids uuid[]; c bigint;
begin
  if not private.active() then raise exception 'Không hợp lệ'; end if;
  select coalesce(array_agg(distinct x),'{}') into ids from unnest(member_ids) x where x<>auth.uid();
  perform private.check_friends(ids);
  if kind='DIRECT' and cardinality(ids)=1 then
    insert into public.conversations(type,direct_key) values('DIRECT', least(auth.uid(),ids[1])::text||':'||greatest(auth.uid(),ids[1])::text)
      on conflict(direct_key) do update set direct_key=excluded.direct_key returning id into c;
  elsif kind='GROUP' and coalesce(length(trim(title)),0) between 1 and 60 then
    insert into public.conversations(type,title,owner_id,join_code) values('GROUP',trim(title),auth.uid(),private.join_code()) returning id into c;
  else raise exception 'Hãy đặt tên nhóm';
  end if;
  insert into public.members(conversation_id,user_id) select c,x from unnest(ids||auth.uid()) x on conflict do nothing;
  if kind='GROUP' then perform private.say(c,'Đã tạo nhóm'); end if;
  return c;
end $$;
create function public.group_add(conv bigint, member_ids uuid[]) returns void language plpgsql security definer set search_path='' as $$
declare names text;
begin
  if not private.in_conv(conv) or not exists(select 1 from public.conversations where id=conv and type='GROUP') then raise exception 'Không hợp lệ'; end if;
  perform private.check_friends(member_ids);
  if (select count(*) from public.members where conversation_id=conv)+cardinality(member_ids)>100 then raise exception 'Nhóm tối đa 100 người'; end if;
  select string_agg(p.display_name,', ') into names from public.profiles p where p.id=any(member_ids)
    and not exists(select 1 from public.members m where m.conversation_id=conv and m.user_id=p.id);
  insert into public.members(conversation_id,user_id) select conv,x from unnest(member_ids) x on conflict do nothing;
  if names is not null then perform private.say(conv,'Đã thêm '||names||' vào nhóm'); end if;
end $$;
create function public.group_join(code text) returns bigint language plpgsql security definer set search_path='' as $$
declare c bigint;
begin
  if not private.active() then raise exception 'Không hợp lệ'; end if;
  select id into c from public.conversations where type='GROUP' and join_code=upper(trim(code));
  if c is null then raise exception 'Mã nhóm không đúng hoặc đã bị tắt'; end if;
  if (select count(*) from public.members where conversation_id=c)>=100 then raise exception 'Nhóm đã đủ 100 người'; end if;
  insert into public.members(conversation_id,user_id) values(c,auth.uid()) on conflict do nothing;
  if found then perform private.say(c,'Đã vào nhóm bằng mã'); end if;
  return c;
end $$;
create function public.group_code(conv bigint, active boolean) returns void language plpgsql security definer set search_path='' as $$
begin
  if not private.owns_group(conv) then raise exception 'Chỉ chủ nhóm làm được'; end if;
  update public.conversations set join_code=case when active then private.join_code() end where id=conv;
end $$;
create function public.group_remove(conv bigint, target uuid) returns void language plpgsql security definer set search_path='' as $$
declare n text;
begin
  if not private.owns_group(conv) or target=auth.uid() then raise exception 'Chỉ chủ nhóm làm được'; end if;
  delete from public.members where conversation_id=conv and user_id=target;
  if found then
    select display_name into n from public.profiles where id=target;
    perform private.say(conv,'Đã mời '||n||' ra khỏi nhóm');
  end if;
end $$;
create function public.group_role(conv bigint, target uuid, role text) returns void language plpgsql security definer set search_path='' as $$
declare n text;
begin
  if not private.owns_group(conv) then raise exception 'Chỉ chủ nhóm làm được'; end if;
  if target is not null and not exists(select 1 from public.members where conversation_id=conv and user_id=target) then raise exception 'Người này không ở trong nhóm'; end if;
  select display_name into n from public.profiles where id=target;
  if role='helper' then
    update public.conversations set helper_id=nullif(target,auth.uid()) where id=conv;
    perform private.say(conv, case when target is null then 'Đã gỡ người phụ quản lý máy tính' else 'Đã cho '||n||' cùng quyền quản lý máy tính' end);
  elsif role='owner' and target is not null then
    update public.conversations set owner_id=target, helper_id=nullif(helper_id,target) where id=conv;
    perform private.say(conv,'Đã chuyển quyền chủ nhóm cho '||n);
  else raise exception 'Thao tác không hợp lệ'; end if;
end $$;
create function public.group_rename(conv bigint, title text) returns void language plpgsql security definer set search_path='' as $$
declare t text := trim(group_rename.title);
begin
  if not private.owns_group(conv) then raise exception 'Chỉ chủ nhóm làm được'; end if;
  if coalesce(length(t),0) not between 1 and 60 then raise exception 'Tên nhóm dài từ 1 đến 60 ký tự'; end if;
  update public.conversations c set title=t where c.id=conv;
  perform private.say(conv,'Đã đổi tên nhóm thành "'||t||'"');
end $$;
create function public.group_delete(conv bigint) returns void language plpgsql security definer set search_path='' as $$
begin
  if not private.owns_group(conv) then raise exception 'Chỉ chủ nhóm làm được'; end if;
  delete from public.conversations where id=conv;
end $$;
create or replace function public.leave_group(conv bigint) returns void language plpgsql security definer set search_path='' as $$
declare n text;
begin
  if not private.in_conv(conv) or not exists(select 1 from public.conversations where id=conv and type='GROUP') then raise exception 'Chỉ rời được nhóm'; end if;
  if exists(select 1 from public.devices d where d.group_id=conv and d.owner_id=auth.uid() and d.pin_hash is not null)
    then raise exception 'Máy của bạn đang được nhóm này quản lý. Vào mục Máy tính thu hồi quyền (cần mã) rồi mới rời nhóm.'; end if;
  select display_name into n from public.profiles where id=auth.uid();
  perform private.say(conv,n||' đã rời nhóm');
  delete from public.members where conversation_id=conv and user_id=auth.uid();
end $$;

create function private.member_gone() returns trigger language plpgsql security definer set search_path='' as $$
declare heir uuid;
begin
  update public.devices set group_id=null where group_id=old.conversation_id and owner_id=old.user_id;
  if not exists(select 1 from public.members where conversation_id=old.conversation_id) then
    delete from public.conversations where id=old.conversation_id;
    return old;
  end if;
  update public.conversations set helper_id=null where id=old.conversation_id and helper_id=old.user_id;
  select m.user_id into heir from public.members m join public.conversations c on c.id=m.conversation_id
    where m.conversation_id=old.conversation_id order by (m.user_id=c.helper_id) desc nulls last, m.user_id limit 1;
  update public.conversations set owner_id=heir, helper_id=nullif(helper_id,heir)
    where id=old.conversation_id and type='GROUP' and (owner_id is null or owner_id=old.user_id);
  return old;
end $$;
create trigger member_gone after delete on public.members for each row execute function private.member_gone();
create function private.device_regroup() returns trigger language plpgsql set search_path='' as $$
begin
  if old.group_id is not null and new.group_id is distinct from old.group_id then
    new.locked:=false; new.grant_until:=null; new.off_at:=null; new.allow_from:=null; new.allow_to:=null; new.daily_limit:=null; new.pin_hash:=null;
    new.pin_tries:=0;
  end if;
  return new;
end $$;
create trigger device_regroup before update of group_id on public.devices for each row execute function private.device_regroup();

-- MÁY TÍNH
create function private.manages(d uuid) returns boolean language sql stable security definer set search_path='' as $$
  select private.active() and exists(select 1 from public.devices x join public.conversations c on c.id=x.group_id
    where x.id=d and auth.uid() in (c.owner_id,c.helper_id)) $$;
create function private.can_control(d uuid) returns boolean language sql stable security definer set search_path='' as $$
  select private.manages(d) or (private.active() and exists(select 1 from public.devices x where x.id=d and x.owner_id=auth.uid() and x.group_id is null)) $$;
create function public.device_share(device uuid, conv bigint, pin text default null) returns text language plpgsql security definer set search_path='' as $$
declare d public.devices; who text;
begin
  select * into d from public.devices x where x.id=device and x.owner_id=auth.uid() for update;
  if not found or not private.active() then raise exception 'Đây không phải máy của bạn'; end if;
  if conv is not null and (not private.in_conv(conv) or not exists(select 1 from public.conversations where id=conv and type='GROUP'))
    then raise exception 'Hãy chọn một nhóm bạn đang tham gia'; end if;
  if d.group_id is not distinct from conv then return 'ok'; end if;
  if d.group_id is not null and d.pin_hash is not null and not private.manages(device) then
    if d.pin_tries>=5 and d.pin_try_at>now()-interval '10 minutes' then return 'wait'; end if;
    if private.hash(d.id::text||coalesce(pin,''))<>d.pin_hash then
      update public.devices x set pin_tries=case when x.pin_try_at>now()-interval '10 minutes' then x.pin_tries+1 else 1 end, pin_try_at=now() where x.id=device;
      return 'pin';
    end if;
  end if;
  select display_name into who from public.profiles where id=auth.uid();
  if d.group_id is not null then perform private.say(d.group_id, who||' đã thu hồi quyền quản lý máy "'||d.name||'"'); end if;
  update public.devices x set group_id=conv where x.id=device;
  if conv is not null then perform private.say(conv, who||' đã cấp quyền quản lý máy "'||d.name||'" cho chủ nhóm'); end if;
  perform private.log('device.share', d.name);
  return 'ok';
end $$;
create or replace function public.device_list() returns json language plpgsql stable security definer set search_path='' as $$
begin
  if not private.active() then raise exception 'Không hợp lệ'; end if;
  return (select coalesce(json_agg(json_build_object('id',d.id,'name',d.name,'owner',p.display_name,'mine',d.owner_id=auth.uid(),
      'group_id',d.group_id,'group',(select c.title from public.conversations c where c.id=d.group_id),'control',private.can_control(d.id),
      'locked',d.locked,'grant_until',d.grant_until,'off_at',d.off_at,'allow_from',d.allow_from,'allow_to',d.allow_to,'daily_limit',d.daily_limit,
      'has_pin',d.pin_hash is not null,'state',d.state,'online',coalesce(d.last_seen>now()-interval '45 seconds' and d.state not like 'off%',false),'last_seen',d.last_seen,
      'alerts',(select coalesce(json_agg(a),'[]') from (select x.body,x.created_at from public.device_alerts x
          where x.device_id=d.id and x.created_at>now()-interval '7 days' order by x.id desc limit 3) a),
      'usage',(select coalesce(json_agg(u order by u.day desc, u.seconds desc),'[]') from
        (select day,app,seconds from public.device_usage x where x.device_id=d.id and x.day>(now() at time zone 'Asia/Ho_Chi_Minh')::date-7) u)
    ) order by d.created_at),'[]')
    from public.devices d join public.profiles p on p.id=d.owner_id where d.owner_id=auth.uid() or private.manages(d.id));
end $$;
create or replace function public.device_control(device uuid, action text, arg text default null) returns void language plpgsql security definer set search_path='' as $$
declare d public.devices; m int;
begin
  select * into d from public.devices x where x.id=device for update;
  if not found or not (private.can_control(device)
      or (action='remove' and d.owner_id=auth.uid() and private.active() and d.pin_hash is null))
    then raise exception 'Bạn không được điều khiển máy này'; end if;
  if action='lock' then update public.devices x set locked=true, grant_until=null where x.id=device;
  elsif action='unlock' then
    m := coalesce(arg::int,0);
    if m not between 0 and 1440 then raise exception 'Số phút không hợp lệ'; end if;
    update public.devices x set locked=false, grant_until=case when m>0 then now()+make_interval(mins=>m) end where x.id=device;
  elsif action in('shutdown','restart','cancel','message') then
    if action in('shutdown','restart') and coalesce(arg::int,-1) not between 0 and 1440 then raise exception 'Số phút không hợp lệ'; end if;
    if action='message' and coalesce(length(trim(arg)),0) not between 1 and 200 then raise exception 'Lời nhắn dài 1 đến 200 ký tự'; end if;
    insert into public.device_commands(device_id,kind,arg) values(device,action,arg);
  elsif action='rename' then update public.devices x set name=left(trim(arg),40) where x.id=device and length(trim(arg))>0;
  elsif action='remove' then delete from public.devices x where x.id=device;
  else raise exception 'Thao tác không hợp lệ'; end if;
  perform private.log('device.'||action, d.name);
end $$;
create or replace function public.device_policy(device uuid, off_at text, allow_from text, allow_to text, daily_limit int, pin text) returns void
language plpgsql security definer set search_path='' as $$
declare t constant text := '^([01][0-9]|2[0-3]):[0-5][0-9]$';
begin
  if not private.can_control(device) then raise exception 'Bạn không được đặt lịch cho máy này'; end if;
  if coalesce(off_at,'00:00')!~t or coalesce(allow_from,'00:00')!~t or coalesce(allow_to,'00:00')!~t
    or (allow_from is null)<>(allow_to is null) or coalesce(daily_limit,1) not between 1 and 1440
    or (coalesce(pin,'')<>'' and pin!~'^[0-9]{6,10}$') then raise exception 'Giá trị không hợp lệ'; end if;
  update public.devices d set off_at=device_policy.off_at, allow_from=device_policy.allow_from, allow_to=device_policy.allow_to,
    daily_limit=device_policy.daily_limit,
    pin_hash=case when pin is null then d.pin_hash when pin='' then null else private.hash(d.id::text||pin) end
    where d.id=device;
  perform private.log('device.policy', (select d.name from public.devices d where d.id=device));
end $$;
drop function private.my_device(uuid), private.is_admin(), private.is_head(), private.my_family(), private.same_family(uuid);

create or replace function public.list_conversations() returns json language sql stable security definer set search_path='' as $$
  select coalesce(json_agg(x order by (x.type='CLOUD') desc, x.last_id desc, x.id desc),'[]') from (
    select c.id,c.type,c.title,c.avatar,c.owner_id,c.helper_id,c.join_code,
      (select json_agg(json_build_object('id',o.user_id,'name',p.display_name,'read',o.read_id,'delivered',o.delivered_id))
         from public.members o join public.profiles p on p.id=o.user_id where o.conversation_id=c.id and p.status='ACTIVE') members,
      (select count(*) from public.messages g where g.conversation_id=c.id and g.id>m.read_id and g.sender_id<>auth.uid()
         and g.deleted_at is null and not exists(select 1 from public.hidden h where h.message_id=g.id and h.user_id=auth.uid())) unread,
      coalesce(l.id,0) last_id, l.created_at last_at,
      case when l.id is null then null else
        case when c.type='CLOUD' then '' when l.sender_id=auth.uid() then 'Bạn: ' when c.type<>'DIRECT' then (select display_name from public.profiles where id=l.sender_id)||': ' else '' end ||
        case when l.deleted_at is not null then 'Tin nhắn đã thu hồi' when l.body is null then '📎 Tệp đính kèm' else left(l.body,80) end end preview
    from public.conversations c join public.members m on m.conversation_id=c.id and m.user_id=auth.uid()
    left join lateral (select * from public.messages g where g.conversation_id=c.id
      and not exists(select 1 from public.hidden h where h.message_id=g.id and h.user_id=auth.uid())
      order by g.id desc limit 1) l on true
    where private.active()) x $$;
create or replace function public.my_cloud() returns bigint language plpgsql security definer set search_path='' as $$
declare c bigint;
begin
  if not private.active() then raise exception 'Không hợp lệ'; end if;
  insert into public.conversations(type,direct_key) values('CLOUD','cloud:'||auth.uid())
    on conflict(direct_key) do update set direct_key=excluded.direct_key returning id into c;
  insert into public.members(conversation_id,user_id) values(c,auth.uid()) on conflict do nothing;
  return c;
end $$;
create or replace function public.set_group_avatar(conv bigint, avatar text) returns void language plpgsql security definer set search_path='' as $$
begin
  if not private.in_conv(conv) or not exists(select 1 from public.conversations c where c.id=conv and c.type='GROUP') then raise exception 'Không hợp lệ'; end if;
  perform private.check_avatar(avatar);
  update public.conversations c set avatar=set_group_avatar.avatar where c.id=conv;
  perform private.say(conv,'Đã đổi ảnh nhóm');
end $$;
do $$ begin
  execute replace(pg_get_functiondef('public.attach_file(bigint,text,text)'::regprocedure),
    'select c.type=''CLOUD'' into cloud',
    'if (select coalesce(sum(f.size),0) from public.files f join public.messages m on m.id=f.message_id where m.sender_id=auth.uid() and f.deleted_at is null and f.expires_at>now() and f.expires_at<''9000-01-01'')+sz > 200*1048576 then raise exception ''Bạn đã gửi quá 200 MB tệp. Hãy thu hồi bớt tệp cũ.''; end if;
  select c.type=''CLOUD'' into cloud');
end $$;

create or replace function public.svc_push_targets(kind text, id bigint) returns json language plpgsql stable security definer set search_path='' as $$
declare conv bigint; sender uuid; target uuid; title text; body text; tag text; name text; d public.devices; m record; s record;
begin
  if kind='alert' then
    select x.* into d from public.device_alerts a join public.devices x on x.id=a.device_id where a.id=svc_push_targets.id;
    if not found then return null; end if;
    select a.body into body from public.device_alerts a where a.id=svc_push_targets.id;
    return json_build_object('payload', json_build_object('title','⚠️ '||d.name,'body',body,'tag','dev'||d.id,'call',false),
      'subs', (select coalesce(json_agg(p.sub),'[]') from public.push_subs p join public.profiles u on u.id=p.user_id
        where u.status='ACTIVE' and (case when d.group_id is null then u.id=d.owner_id
          else exists(select 1 from public.conversations c where c.id=d.group_id and u.id in(c.owner_id,c.helper_id)) end)));
  end if;
  if kind='message' then
    select * into m from public.messages x where x.id=svc_push_targets.id;
    if not found or (m.system and m.body !~ 'nhỡ$|quyền quản lý máy') then return null; end if;
    conv := m.conversation_id; sender := m.sender_id; tag := 'c'||conv;
    select p.display_name into name from public.profiles p where p.id=sender;
    title := name;
    body := case when m.system and m.body ~ 'nhỡ$' then 'Cuộc gọi nhỡ' when m.system then m.body else 'Đã gửi cho bạn một tin nhắn mới' end;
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

create function public.super_users() returns json language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_super() then raise exception 'Không đủ quyền'; end if;
  return (select coalesce(json_agg(u order by u.created_at),'[]') from
    (select id,username,display_name,status,super,created_at,last_seen from public.profiles) u);
end $$;
create function public.super_lock(target uuid, locked boolean) returns void language plpgsql security definer set search_path='' as $$
begin
  if not private.is_super() or target=auth.uid() then raise exception 'Không đủ quyền'; end if;
  update public.profiles set status=case when locked then 'SUSPENDED' else 'ACTIVE' end where id=target;
  perform private.log(case when locked then 'suspend' else 'approve' end, (select username from public.profiles where id=target));
end $$;

revoke execute on function private.join_code(), private.say(bigint,text), private.owns_group(bigint), private.check_friends(uuid[]),
  private.manages(uuid), private.can_control(uuid), private.member_gone(), private.device_regroup(),
  public.ping(), public.group_add(bigint,uuid[]), public.group_join(text), public.group_code(bigint,boolean), public.group_remove(bigint,uuid),
  public.group_role(bigint,uuid,text), public.group_rename(bigint,text), public.group_delete(bigint), public.device_share(uuid,bigint,text),
  public.super_users(), public.super_lock(uuid,boolean) from public, anon, authenticated;
grant execute on function public.ping(), public.group_add(bigint,uuid[]), public.group_join(text), public.group_code(bigint,boolean),
  public.group_remove(bigint,uuid), public.group_role(bigint,uuid,text), public.group_rename(bigint,text), public.group_delete(bigint),
  public.device_share(uuid,bigint,text), public.super_users(), public.super_lock(uuid,boolean) to authenticated;
notify pgrst, 'reload schema';
