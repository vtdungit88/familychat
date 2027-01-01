-- NHIỀU GIA ĐÌNH
create table public.families(id bigserial primary key, name text not null, invite_hash text, created_at timestamptz not null default now());
alter table public.families enable row level security;
revoke all on public.families from anon, authenticated;
insert into public.families(name,invite_hash)
  select coalesce((select value from private.config where key='family_name'),'Gia đình'), (select value from private.config where key='invite_hash');
alter table public.profiles add column family_id bigint references public.families, add column super boolean not null default false,
  add column avatar text check(length(avatar)<=40000);
alter table public.conversations add column family_id bigint references public.families on delete cascade, add column avatar text check(length(avatar)<=40000);
alter table public.audit add column family_id bigint;
update public.profiles set family_id=(select min(id) from public.families);
update public.conversations set family_id=(select min(id) from public.families);
update public.audit set family_id=(select min(id) from public.families);
alter table public.profiles alter column family_id set not null;
update public.profiles set super=true where username='vtdungit';
create unique index one_super on public.profiles(super) where super;
create unique index one_owner on public.profiles(family_id) where role='OWNER';
create table private.family_codes(id bigserial primary key, hash text not null unique, note text not null default '',
  created_at timestamptz not null default now(), used_at timestamptz, family_id bigint);
alter table private.family_codes enable row level security;

-- BẠN BÈ (khác gia đình), a<b
create table public.friends(a uuid not null references auth.users on delete cascade, b uuid not null references auth.users on delete cascade,
  requested_by uuid not null, accepted boolean not null default false, created_at timestamptz not null default now(), primary key(a,b), check(a<b));
alter table public.friends enable row level security;
revoke all on public.friends from anon, authenticated;
grant select on public.friends to authenticated;
create policy p on public.friends for select to authenticated using (auth.uid() in(a,b));

-- TRẢ LỜI, CẢM XÚC
alter table public.messages add column reply_to bigint references public.messages on delete set null;
create table public.reactions(message_id bigint not null references public.messages on delete cascade,
  user_id uuid not null references auth.users on delete cascade, emoji text not null, primary key(message_id,user_id));
alter table public.reactions enable row level security;
revoke all on public.reactions from anon, authenticated;
grant select on public.reactions to authenticated;

-- QUYỀN
create or replace function private.active() returns boolean language sql stable security definer set search_path='' as
$$ select exists(select 1 from public.profiles where id=auth.uid() and status='ACTIVE') $$;
create function private.my_family() returns bigint language sql stable security definer set search_path='' as
$$ select family_id from public.profiles where id=auth.uid() and status='ACTIVE' $$;
create function private.is_head() returns boolean language sql stable security definer set search_path='' as
$$ select exists(select 1 from public.profiles where id=auth.uid() and status='ACTIVE' and role='OWNER') $$;
create function private.is_super() returns boolean language sql stable security definer set search_path='' as
$$ select exists(select 1 from public.profiles where id=auth.uid() and status='ACTIVE' and super) $$;
create function private.same_family(u uuid) returns boolean language sql stable security definer set search_path='' as
$$ select exists(select 1 from public.profiles where id=u and family_id=private.my_family()) $$;
create function private.is_friend(u uuid) returns boolean language sql stable security definer set search_path='' as
$$ select exists(select 1 from public.friends where accepted and a=least(u,auth.uid()) and b=greatest(u,auth.uid())) $$;
create function private.can_see(u uuid) returns boolean language sql stable security definer set search_path='' as $$
  select private.active() and (private.same_family(u)
    or exists(select 1 from public.friends where a=least(u,auth.uid()) and b=greatest(u,auth.uid()))
    or exists(select 1 from public.members x join public.members y using(conversation_id) where x.user_id=auth.uid() and y.user_id=u)) $$;
-- được gửi: thành viên, và nếu nhắn riêng khác gia đình thì phải còn là bạn
create function private.can_post(c bigint) returns boolean language sql stable security definer set search_path='' as $$
  select private.in_conv(c) and not exists(select 1 from public.conversations v join public.members m on m.conversation_id=v.id
    where v.id=c and v.type='DIRECT' and m.user_id<>auth.uid() and not private.same_family(m.user_id) and not private.is_friend(m.user_id)) $$;
create or replace function private.log(a text, t text) returns void language sql security definer set search_path='' as
$$ insert into public.audit(actor,action,target,family_id) values(auth.uid(),a,t,private.my_family()) $$;

drop policy p on public.profiles;
create policy p on public.profiles for select to authenticated using (id=auth.uid() or private.can_see(id));
create policy p on public.reactions for select to authenticated using (exists(select 1 from public.messages m where m.id=message_id));
drop policy sig_send on public.signals;
create policy sig_send on public.signals for insert to authenticated with check (
  from_id=auth.uid() and private.can_post(conversation_id)
  and exists(select 1 from public.conversations c where c.id=conversation_id and c.type='DIRECT')
  and exists(select 1 from public.members m where m.conversation_id=signals.conversation_id and m.user_id=to_id));
drop policy fc_upload on storage.objects;
create policy fc_upload on storage.objects for insert to authenticated with check (
  bucket_id='files' and case when name ~ '^[0-9]{1,15}/[0-9a-f]{32}$' then private.can_post(split_part(name,'/',1)::bigint) else false end);
drop policy fc_rt_read on realtime.messages;
drop policy fc_rt_write on realtime.messages;
create policy fc_rt_read on realtime.messages for select to authenticated using (realtime.topic()='family:'||private.my_family());
create policy fc_rt_write on realtime.messages for insert to authenticated with check (realtime.topic()='family:'||private.my_family());
alter publication supabase_realtime add table public.friends, public.reactions;

-- TIN NHẮN
drop function public.send_message(bigint,text,text);
create function public.send_message(conv bigint, body text, client_id text, reply_to bigint default null) returns bigint language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare i bigint;
begin
  if not private.can_post(conv) then raise exception 'Bạn không gửi được vào cuộc trò chuyện này'; end if;
  if length(trim(body)) not between 1 and 4000 then raise exception 'Tin nhắn không hợp lệ'; end if;
  insert into public.messages(conversation_id,sender_id,body,client_id,reply_to)
    values(conv,auth.uid(),trim(body),client_id,(select q.id from public.messages q where q.id=send_message.reply_to and q.conversation_id=conv))
    on conflict(sender_id,client_id) do nothing returning id into i;
  if i is null then select m.id into i from public.messages m where m.sender_id=auth.uid() and m.client_id=send_message.client_id and m.conversation_id=conv; end if;
  update public.members set read_id=greatest(read_id,i), delivered_id=greatest(delivered_id,i) where conversation_id=conv and user_id=auth.uid();
  return i;
end $$;
create or replace function public.attach_file(conv bigint, path text, name text) returns bigint language plpgsql security definer set search_path='' as $$
declare i bigint; o record; sz bigint; mt text; cloud boolean;
begin
  if not private.can_post(conv) then raise exception 'Bạn không gửi được vào cuộc trò chuyện này'; end if;
  select * into o from storage.objects s where s.bucket_id='files' and s.name=attach_file.path and s.owner_id=auth.uid()::text;
  if not found or split_part(path,'/',1)<>conv::text then raise exception 'Tệp tải lên không hợp lệ'; end if;
  sz := coalesce((o.metadata->>'size')::bigint,0); mt := coalesce(o.metadata->>'mimetype','application/octet-stream');
  if (select coalesce(sum(f.size),0) from public.files f where f.deleted_at is null)+sz > 900*1048576 then raise exception 'Máy chủ sắp hết dung lượng'; end if;
  select c.type='CLOUD' into cloud from public.conversations c where c.id=conv;
  if cloud and (select coalesce(sum(f.size),0) from public.files f join public.messages m on m.id=f.message_id
      where m.conversation_id=conv and f.deleted_at is null and f.expires_at>now())+sz > 200*1048576
    then raise exception 'My Cloud đã đầy (tối đa 200 MB mỗi người). Hãy xoá bớt tệp.'; end if;
  insert into public.messages(conversation_id,sender_id) values(conv,auth.uid()) returning id into i;
  insert into public.files(path,message_id,name,mime,size,expires_at)
    values(path,i,left(name,180),mt,sz, case when cloud then timestamptz '9999-01-01' else now()+interval '30 days' end);
  update public.members set read_id=i, delivered_id=i where conversation_id=conv and user_id=auth.uid();
  return i;
end $$;
create function public.react(message_id bigint, emoji text) returns void language plpgsql security definer set search_path='' as $$
declare c bigint;
begin
  select m.conversation_id into c from public.messages m where m.id=react.message_id and m.deleted_at is null;
  if c is null or not private.can_post(c) or emoji not in('👍','❤️','😂','😮','😢','😡') then raise exception 'Không hợp lệ'; end if;
  delete from public.reactions r where r.message_id=react.message_id and r.user_id=auth.uid() and r.emoji=react.emoji;
  if not found then
    insert into public.reactions values(react.message_id,auth.uid(),react.emoji)
      on conflict(message_id,user_id) do update set emoji=excluded.emoji;
  end if;
  update public.messages m set edited_at=m.edited_at where m.id=react.message_id; -- để mọi người cập nhật ngay
end $$;

create or replace function public.list_conversations() returns json language sql stable security definer set search_path='' as $$
  select coalesce(json_agg(x order by (x.type='FAMILY') desc, (x.type='CLOUD') desc, x.last_id desc, x.id),'[]') from (
    select c.id,c.type,c.title,c.avatar,
      (select json_agg(json_build_object('id',o.user_id,'name',p.display_name,'avatar',p.avatar,'read',o.read_id,'delivered',o.delivered_id))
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

create or replace function public.create_conversation(kind text, title text, member_ids uuid[]) returns bigint language plpgsql security definer set search_path='' as $$
declare ids uuid[]; c bigint; k text; fam bigint := private.my_family();
begin
  if fam is null then raise exception 'Không hợp lệ'; end if;
  select array_agg(distinct x) into ids from unnest(member_ids) x where x<>auth.uid();
  if ids is null or cardinality(ids)>50 or (select count(*) from public.profiles where id=any(ids) and status='ACTIVE')<>cardinality(ids)
    then raise exception 'Danh sách thành viên không hợp lệ'; end if;
  if kind='DIRECT' and cardinality(ids)=1 then
    if not private.same_family(ids[1]) then
      if not private.is_friend(ids[1]) then raise exception 'Hai bạn chưa là bạn bè'; end if;
      fam := null;
    end if;
    k := least(auth.uid(),ids[1])::text||':'||greatest(auth.uid(),ids[1])::text;
  elsif kind<>'GROUP' or coalesce(length(trim(title)),0) not between 1 and 60 then raise exception 'Hãy đặt tên nhóm';
  elsif exists(select 1 from unnest(ids) x where not private.same_family(x)) then raise exception 'Nhóm chỉ gồm người trong gia đình';
  end if;
  insert into public.conversations(type,title,direct_key,family_id) values(kind, case when kind='GROUP' then trim(title) end, k, fam)
    on conflict(direct_key) do update set direct_key=excluded.direct_key returning id into c;
  insert into public.members(conversation_id,user_id) select c,x from unnest(ids||auth.uid()) x on conflict do nothing;
  return c;
end $$;
create or replace function public.my_cloud() returns bigint language plpgsql security definer set search_path='' as $$
declare c bigint;
begin
  if not private.active() then raise exception 'Không hợp lệ'; end if;
  insert into public.conversations(type,direct_key,family_id) values('CLOUD','cloud:'||auth.uid(),private.my_family())
    on conflict(direct_key) do update set direct_key=excluded.direct_key returning id into c;
  insert into public.members(conversation_id,user_id) values(c,auth.uid()) on conflict do nothing;
  return c;
end $$;

-- HỒ SƠ, ẢNH ĐẠI DIỆN
create function private.check_avatar(a text) returns void language plpgsql set search_path='' as $$
begin
  if a is not null and (length(a)>40000 or a !~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$') then raise exception 'Ảnh không hợp lệ'; end if;
end $$;
create function public.set_profile(name text default null, avatar text default null) returns void language plpgsql security definer set search_path='' as $$
begin
  if not private.active() then raise exception 'Không hợp lệ'; end if;
  perform private.check_avatar(avatar);
  if name is not null and length(trim(name)) not between 1 and 50 then raise exception 'Tên hiển thị dài 1 đến 50 ký tự'; end if;
  update public.profiles p set display_name=coalesce(trim(set_profile.name),p.display_name), avatar=coalesce(set_profile.avatar,p.avatar) where p.id=auth.uid();
end $$;
create function public.set_group_avatar(conv bigint, avatar text) returns void language plpgsql security definer set search_path='' as $$
begin
  if not private.in_conv(conv) or not exists(select 1 from public.conversations c where c.id=conv and c.type in('FAMILY','GROUP')) then raise exception 'Không hợp lệ'; end if;
  perform private.check_avatar(avatar);
  update public.conversations c set avatar=set_group_avatar.avatar where c.id=conv;
  insert into public.messages(conversation_id,sender_id,body,system) values(conv,auth.uid(),'Đã đổi ảnh nhóm',true);
end $$;
create function public.my_context() returns json language sql stable security definer set search_path='' as
$$ select json_build_object('family',f.name,'family_id',f.id) from public.families f where f.id=private.my_family() $$;

-- KẾT BẠN
create function public.friend_find(username text) returns json language plpgsql stable security definer set search_path='' as $$
declare p public.profiles; f public.friends;
begin
  if not private.active() then raise exception 'Không hợp lệ'; end if;
  select * into p from public.profiles x where x.username=lower(trim(leading '@' from trim(friend_find.username))) and x.status='ACTIVE';
  if not found or p.id=auth.uid() then return null; end if;
  select * into f from public.friends x where x.a=least(p.id,auth.uid()) and x.b=greatest(p.id,auth.uid());
  return json_build_object('id',p.id,'name',p.display_name,'username',p.username,'avatar',p.avatar,'state',
    case when private.same_family(p.id) then 'family' when f.accepted then 'friend' when f.requested_by=auth.uid() then 'sent' when f.a is not null then 'received' else 'none' end);
end $$;
create function public.friend_request(target uuid) returns void language plpgsql security definer set search_path='' as $$
begin
  if not private.active() or target=auth.uid() or private.same_family(target)
    or not exists(select 1 from public.profiles where id=target and status='ACTIVE') then raise exception 'Không kết bạn được'; end if;
  if (select count(*) from public.friends where requested_by=auth.uid() and not accepted)>=20 then raise exception 'Bạn đang có quá nhiều lời mời chờ trả lời'; end if;
  insert into public.friends(a,b,requested_by) values(least(target,auth.uid()),greatest(target,auth.uid()),auth.uid()) on conflict do nothing;
end $$;
create function public.friend_answer(target uuid, accept boolean) returns void language plpgsql security definer set search_path='' as $$
begin
  if not private.active() then raise exception 'Không hợp lệ'; end if;
  if accept then
    update public.friends set accepted=true where a=least(target,auth.uid()) and b=greatest(target,auth.uid()) and requested_by=target;
  else -- từ chối, thu hồi lời mời hoặc huỷ kết bạn
    delete from public.friends where a=least(target,auth.uid()) and b=greatest(target,auth.uid());
  end if;
end $$;
create function public.friend_list() returns json language sql stable security definer set search_path='' as $$
  select coalesce(json_agg(json_build_object('id',p.id,'name',p.display_name,'username',p.username,'avatar',p.avatar,
    'state',case when f.accepted then 'friend' when f.requested_by=auth.uid() then 'sent' else 'received' end) order by p.display_name),'[]')
  from public.friends f join public.profiles p on p.id=case when f.a=auth.uid() then f.b else f.a end
  where private.active() and auth.uid() in(f.a,f.b) and p.status='ACTIVE' $$;

-- CHỦ GIA ĐÌNH (chỉ trong gia đình mình)
create or replace function public.admin_member(target uuid, action text) returns void language plpgsql security definer set search_path='' as $$
declare t public.profiles;
begin
  select * into t from public.profiles where id=target;
  if not private.is_head() or t.id is null or t.id=auth.uid() or t.role='OWNER' or t.family_id<>private.my_family()
    then raise exception 'Bạn không đủ quyền'; end if;
  if action='approve' then
    update public.profiles set status='ACTIVE' where id=target;
    insert into public.members(conversation_id,user_id) select id,target from public.conversations where type='FAMILY' and family_id=t.family_id on conflict do nothing;
  elsif action='suspend' then update public.profiles set status='SUSPENDED' where id=target;
  elsif action in('ADMIN','MEMBER') then update public.profiles set role=action where id=target;
  else raise exception 'Thao tác không hợp lệ'; end if;
  perform private.log(action, t.username);
end $$;
create function public.admin_rename_member(target uuid, name text) returns void language plpgsql security definer set search_path='' as $$
begin
  if not private.is_head() or not private.same_family(target) or coalesce(length(trim(name)),0) not between 1 and 50 then raise exception 'Không hợp lệ'; end if;
  update public.profiles p set display_name=trim(admin_rename_member.name) where p.id=target;
  perform private.log('member.rename', trim(name));
end $$;
create or replace function public.admin_invite(active boolean) returns text language plpgsql security definer set search_path='' as $$
declare code text := private.new_code();
begin
  if not private.is_head() then raise exception 'Chỉ chủ gia đình được đổi mã'; end if;
  update public.families set invite_hash=case when active then private.code_hash(code) end where id=private.my_family();
  perform private.log(case when active then 'invite.rotate' else 'invite.revoke' end,'');
  return case when active then code end;
end $$;
create or replace function public.admin_overview() returns json language plpgsql stable security definer set search_path='' as $$
declare fam bigint := private.my_family();
begin
  if not private.is_head() then raise exception 'Chỉ chủ gia đình được xem'; end if;
  return json_build_object(
    'users',(select json_agg(p order by p.status, p.created_at) from (select id,username,display_name,role,status,created_at from public.profiles where family_id=fam) p),
    'storage',(select json_build_object('files',count(*),'bytes',coalesce(sum(f.size),0),'limitBytes',900*1048576,
        'overdue',count(*) filter(where f.expires_at<now()-interval '1 hour')) from public.files f
        join public.messages m on m.id=f.message_id join public.members mm on mm.conversation_id=m.conversation_id and mm.user_id=m.sender_id
        join public.profiles u on u.id=m.sender_id where f.deleted_at is null and u.family_id=fam),
    'retentionDays',30,
    'log',(select coalesce(json_agg(l),'[]') from (select a.action,a.target,a.created_at,p.display_name actor from public.audit a
        left join public.profiles p on p.id=a.actor where a.family_id=fam order by a.id desc limit 50) l));
end $$;
create or replace function public.admin_groups() returns json language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_head() then raise exception 'Chỉ chủ gia đình được xem'; end if;
  return (select coalesce(json_agg(json_build_object('id',c.id,'type',c.type,'title',c.title,
      'members',(select count(*) from public.members m where m.conversation_id=c.id)) order by (c.type='FAMILY') desc, c.title),'[]')
    from public.conversations c where c.type in('FAMILY','GROUP') and c.family_id=private.my_family());
end $$;
create or replace function public.admin_rename_group(conv bigint, title text) returns void language plpgsql security definer set search_path='' as $$
declare old text; new text := trim(admin_rename_group.title);
begin
  if not private.is_head() then raise exception 'Chỉ chủ gia đình được đổi tên nhóm'; end if;
  if coalesce(length(new),0) not between 1 and 60 then raise exception 'Tên nhóm dài từ 1 đến 60 ký tự'; end if;
  select c.title into old from public.conversations c where c.id=conv and c.type in('FAMILY','GROUP') and c.family_id=private.my_family() for update;
  if not found then raise exception 'Không tìm thấy nhóm'; end if;
  if old=new then return; end if;
  update public.conversations c set title=new where c.id=conv;
  insert into public.messages(conversation_id,sender_id,body,system) values(conv,auth.uid(),'Đã đổi tên nhóm thành "'||new||'"',true);
  perform private.log('group.rename', old||' → '||new);
end $$;
create or replace function public.admin_delete_group(conv bigint) returns void language plpgsql security definer set search_path='' as $$
declare old text;
begin
  if not private.is_head() then raise exception 'Chỉ chủ gia đình được xoá nhóm'; end if;
  delete from public.conversations c where c.id=conv and c.type='GROUP' and c.family_id=private.my_family() returning c.title into old;
  if not found then raise exception 'Chỉ xoá được nhóm tự tạo'; end if;
  perform private.log('group.delete', old);
end $$;

-- QUẢN TRỊ HỆ THỐNG: chỉ xem danh sách gia đình và cấp mã tạo gia đình
create function public.super_families() returns json language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_super() then raise exception 'Không đủ quyền'; end if;
  return json_build_object(
    'families',(select coalesce(json_agg(json_build_object('id',f.id,'name',f.name,'created_at',f.created_at,
        'head',(select p.display_name||' (@'||p.username||')' from public.profiles p where p.family_id=f.id and p.role='OWNER'),
        'members',(select count(*) from public.profiles p where p.family_id=f.id and p.status='ACTIVE'),
        'last_active',(select max(x.created_at) from public.messages x join public.profiles p on p.id=x.sender_id where p.family_id=f.id)) order by f.id),'[]') from public.families f),
    'codes',(select coalesce(json_agg(json_build_object('id',c.id,'note',c.note,'created_at',c.created_at) order by c.id desc),'[]')
        from private.family_codes c where c.used_at is null));
end $$;
create function public.super_code(note text default '') returns text language plpgsql security definer set search_path='' as $$
declare code text := private.new_code();
begin
  if not private.is_super() then raise exception 'Không đủ quyền'; end if;
  insert into private.family_codes(hash,note) values(private.code_hash(code), left(coalesce(note,''),60));
  perform private.log('family.code', left(coalesce(note,''),60));
  return code;
end $$;
create function public.super_revoke(code_id bigint) returns void language plpgsql security definer set search_path='' as $$
begin
  if not private.is_super() then raise exception 'Không đủ quyền'; end if;
  delete from private.family_codes where id=code_id and used_at is null;
  perform private.log('family.code_revoke','');
end $$;

-- MÁY TÍNH: chỉ trong gia đình
create function private.my_device(d uuid) returns boolean language sql stable security definer set search_path='' as
$$ select exists(select 1 from public.devices x where x.id=d and private.same_family(x.owner_id)) $$;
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
    from public.devices d join public.profiles p on p.id=d.owner_id
    where p.family_id=private.my_family() and (private.is_admin() or d.owner_id=auth.uid()));
end $$;
create or replace function public.device_control(device uuid, action text, arg text default null) returns void language plpgsql security definer set search_path='' as $$
declare n text; m int;
begin
  if not private.is_admin() or not private.my_device(device) then raise exception 'Bạn không được điều khiển máy này'; end if;
  select d.name into n from public.devices d where d.id=device for update;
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
create or replace function public.device_policy(device uuid, off_at text, allow_from text, allow_to text, daily_limit int, pin text) returns void
language plpgsql security definer set search_path='' as $$
declare t constant text := '^([01][0-9]|2[0-3]):[0-5][0-9]$';
begin
  if not private.is_admin() or not private.my_device(device) then raise exception 'Bạn không được đặt lịch cho máy này'; end if;
  if coalesce(off_at,'00:00')!~t or coalesce(allow_from,'00:00')!~t or coalesce(allow_to,'00:00')!~t
    or (allow_from is null)<>(allow_to is null) or coalesce(daily_limit,1) not between 1 and 1440
    or (coalesce(pin,'')<>'' and pin!~'^[0-9]{6,10}$') then raise exception 'Giá trị không hợp lệ'; end if;
  update public.devices d set off_at=device_policy.off_at, allow_from=device_policy.allow_from, allow_to=device_policy.allow_to,
    daily_limit=device_policy.daily_limit,
    pin_hash=case when pin is null then d.pin_hash when pin='' then null else private.hash(d.id::text||pin) end
    where d.id=device;
  perform private.log('device.policy', (select d.name from public.devices d where d.id=device));
end $$;
create or replace function public.svc_push_targets(kind text, id bigint) returns json language plpgsql stable security definer set search_path='' as $$
declare conv bigint; sender uuid; target uuid; title text; body text; tag text; name text; fam bigint; m record; s record;
begin
  if kind='alert' then
    select a.body, d.name, d.id, p.family_id into body, name, target, fam from public.device_alerts a
      join public.devices d on d.id=a.device_id join public.profiles p on p.id=d.owner_id where a.id=svc_push_targets.id;
    if not found then return null; end if;
    return json_build_object('payload', json_build_object('title','⚠️ '||name,'body',body,'tag','dev'||target,'call',false),
      'subs', (select coalesce(json_agg(p.sub),'[]') from public.push_subs p join public.profiles u on u.id=p.user_id
        where u.status='ACTIVE' and u.role<>'MEMBER' and u.family_id=fam));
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

-- ĐĂNG KÝ (chỉ Edge Function)
drop function public.svc_check(text,text);
drop function public.svc_setup(uuid,text,text,text);
create function public.svc_family_of(secret text) returns bigint language sql stable security definer set search_path='' as
$$ select id from public.families where invite_hash=private.code_hash(secret) $$;
create function public.svc_code_ok(secret text) returns boolean language sql stable security definer set search_path='' as
$$ select exists(select 1 from private.family_codes where hash=private.code_hash(secret) and used_at is null) $$;
create function public.svc_new_family(secret text, uid uuid, family text, username text, display_name text) returns text
language plpgsql security definer set search_path='' as $$
declare code text := private.new_code(); f bigint; c bigint; k bigint;
begin
  select id into k from private.family_codes where hash=private.code_hash(secret) and used_at is null for update;
  if k is null then raise exception 'Mã tạo gia đình không đúng hoặc đã dùng'; end if;
  insert into public.families(name,invite_hash) values(family,private.code_hash(code)) returning id into f;
  insert into public.profiles(id,username,display_name,role,status,family_id) values(uid,username,display_name,'OWNER','ACTIVE',f);
  insert into public.conversations(type,title,family_id) values('FAMILY','Cả nhà',f) returning id into c;
  insert into public.members(conversation_id,user_id) values(c,uid);
  update private.family_codes set used_at=now(), family_id=f where id=k;
  return code;
end $$;
create or replace function public.app_status() returns json language sql stable security definer set search_path='' as
$$ select json_build_object('initialized', exists(select 1 from public.families), 'familyName', null) $$;
delete from private.config where key in('invite_hash','family_name','setup_hash');

revoke execute on function private.my_family(), private.is_head(), private.is_super(), private.same_family(uuid), private.is_friend(uuid),
  private.can_see(uuid), private.can_post(bigint), private.check_avatar(text), private.my_device(uuid),
  public.send_message(bigint,text,text,bigint), public.react(bigint,text), public.set_profile(text,text), public.set_group_avatar(bigint,text),
  public.my_context(), public.friend_find(text), public.friend_request(uuid), public.friend_answer(uuid,boolean), public.friend_list(),
  public.admin_rename_member(uuid,text), public.super_families(), public.super_code(text), public.super_revoke(bigint),
  public.svc_family_of(text), public.svc_code_ok(text), public.svc_new_family(text,uuid,text,text,text) from public, anon, authenticated;
grant execute on function private.my_family(), private.can_see(uuid), private.can_post(bigint) to authenticated;
grant execute on function public.send_message(bigint,text,text,bigint), public.react(bigint,text), public.set_profile(text,text),
  public.set_group_avatar(bigint,text), public.my_context(), public.friend_find(text), public.friend_request(uuid),
  public.friend_answer(uuid,boolean), public.friend_list(), public.admin_rename_member(uuid,text), public.super_families(),
  public.super_code(text), public.super_revoke(bigint) to authenticated;
grant execute on function public.svc_family_of(text), public.svc_code_ok(text), public.svc_new_family(text,uuid,text,text,text) to service_role;
notify pgrst, 'reload schema';
