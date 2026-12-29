create extension if not exists pg_cron;
create extension if not exists pg_net;
create schema if not exists private;
create table private.config(key text primary key, value text not null);
create table private.attempts(ip text not null, at timestamptz not null default now());
alter table private.config enable row level security;
alter table private.attempts enable row level security;

create table public.profiles(
  id uuid primary key references auth.users on delete cascade, username text not null unique,
  display_name text not null check(length(display_name) between 1 and 50),
  role text not null default 'MEMBER' check(role in('OWNER','ADMIN','MEMBER')),
  status text not null default 'PENDING' check(status in('PENDING','ACTIVE','SUSPENDED')),
  created_at timestamptz not null default now());
create table public.conversations(
  id bigserial primary key, type text not null check(type in('FAMILY','DIRECT','GROUP')),
  title text, direct_key text unique);
create table public.members(
  conversation_id bigint not null references public.conversations on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  read_id bigint not null default 0, delivered_id bigint not null default 0,
  primary key(conversation_id,user_id));
create table public.messages(
  id bigserial primary key, conversation_id bigint not null references public.conversations on delete cascade,
  sender_id uuid not null references public.profiles on delete cascade, client_id text, body text check(length(body)<=4000),
  system boolean not null default false, created_at timestamptz not null default now(),
  edited_at timestamptz, deleted_at timestamptz, unique(sender_id,client_id));
create index on public.messages(conversation_id,id desc);
create table public.files(
  path text primary key, message_id bigint not null references public.messages on delete cascade,
  name text not null, mime text not null, size bigint not null,
  expires_at timestamptz not null default now()+interval '30 days', deleted_at timestamptz);
create index on public.files(message_id);
create table public.signals(
  id bigserial primary key, conversation_id bigint not null references public.conversations on delete cascade,
  call_id text not null check(length(call_id)<=64), from_id uuid not null default auth.uid() references public.profiles on delete cascade,
  to_id uuid not null references public.profiles on delete cascade, data jsonb not null check(pg_column_size(data)<20000),
  created_at timestamptz not null default now());
create table public.audit(id bigserial primary key, actor uuid, action text not null, target text not null default '',
  created_at timestamptz not null default now());

create function private.active() returns boolean language sql stable security definer set search_path='' as
$$ select exists(select 1 from public.profiles where id=auth.uid() and status='ACTIVE') $$;
create function private.is_admin() returns boolean language sql stable security definer set search_path='' as
$$ select exists(select 1 from public.profiles where id=auth.uid() and status='ACTIVE' and role<>'MEMBER') $$;
create function private.in_conv(c bigint) returns boolean language sql stable security definer set search_path='' as
$$ select private.active() and exists(select 1 from public.members where conversation_id=c and user_id=auth.uid()) $$;
create function private.can_read_file(p text) returns boolean language sql stable security definer set search_path='' as
$$ select exists(select 1 from public.files f join public.messages m on m.id=f.message_id
   where f.path=p and f.deleted_at is null and f.expires_at>now() and private.in_conv(m.conversation_id)) $$;
create function private.log(a text, t text) returns void language sql security definer set search_path='' as
$$ insert into public.audit(actor,action,target) values(auth.uid(),a,t) $$;
create function private.new_code() returns text language plpgsql volatile set search_path='' as $$
declare r text;
begin
  r := upper(replace(gen_random_uuid()::text,'-','')); -- 122 bit ngẫu nhiên
  return 'FC-'||substr(r,1,8)||'-'||substr(r,9,8)||'-'||substr(r,17,8)||'-'||substr(r,25,8);
end $$;
create function private.code_hash(c text) returns text language sql immutable set search_path='' as
$$ select encode(sha256(convert_to(regexp_replace(upper(c),'[^A-Z0-9]','','g'),'UTF8')),'hex') $$;

alter table public.profiles enable row level security;
alter table public.conversations enable row level security;
alter table public.members enable row level security;
alter table public.messages enable row level security;
alter table public.files enable row level security;
alter table public.signals enable row level security;
alter table public.audit enable row level security;
revoke all on all tables in schema public from anon, authenticated;
grant select on public.profiles, public.conversations, public.members, public.messages, public.files, public.signals to authenticated;
grant insert(conversation_id,call_id,to_id,data) on public.signals to authenticated;
grant usage on sequence public.signals_id_seq to authenticated;
grant usage on schema private to authenticated;

create policy p on public.profiles for select to authenticated using (id=auth.uid() or private.active());
create policy p on public.conversations for select to authenticated using (private.in_conv(id));
create policy p on public.members for select to authenticated using (private.in_conv(conversation_id));
create policy p on public.messages for select to authenticated using (private.in_conv(conversation_id));
create policy p on public.files for select to authenticated using
  (exists(select 1 from public.messages m where m.id=message_id and private.in_conv(m.conversation_id)));
create policy sig_read on public.signals for select to authenticated using (private.active() and (to_id=auth.uid() or from_id=auth.uid()));
create policy sig_send on public.signals for insert to authenticated with check (
  from_id=auth.uid() and private.in_conv(conversation_id)
  and exists(select 1 from public.conversations c where c.id=conversation_id and c.type='DIRECT')
  and exists(select 1 from public.members m where m.conversation_id=signals.conversation_id and m.user_id=to_id));

create function public.app_status() returns json language sql stable security definer set search_path='' as
$$ select json_build_object('initialized', v is not null, 'familyName', v) from (select (select value from private.config where key='family_name') v) x $$;

create function public.list_conversations() returns json language sql stable security definer set search_path='' as $$
  select coalesce(json_agg(x order by (x.type='FAMILY') desc, x.last_id desc, x.id),'[]') from (
    select c.id,c.type,c.title,
      (select json_agg(json_build_object('id',o.user_id,'name',p.display_name,'read',o.read_id,'delivered',o.delivered_id))
         from public.members o join public.profiles p on p.id=o.user_id where o.conversation_id=c.id and p.status='ACTIVE') members,
      (select count(*) from public.messages g where g.conversation_id=c.id and g.id>m.read_id and g.sender_id<>auth.uid()) unread,
      (select coalesce(max(id),0) from public.messages g where g.conversation_id=c.id) last_id
    from public.conversations c join public.members m on m.conversation_id=c.id and m.user_id=auth.uid()
    where private.active()) x $$;

create function public.send_message(conv bigint, body text, client_id text) returns bigint language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare i bigint;
begin
  if not private.in_conv(conv) then raise exception 'Bạn không thuộc cuộc trò chuyện này'; end if;
  if length(trim(body)) not between 1 and 4000 then raise exception 'Tin nhắn không hợp lệ'; end if;
  insert into public.messages(conversation_id,sender_id,body,client_id) values(conv,auth.uid(),trim(body),client_id)
    on conflict(sender_id,client_id) do nothing returning id into i;
  if i is null then select m.id into i from public.messages m where m.sender_id=auth.uid() and m.client_id=send_message.client_id and m.conversation_id=conv; end if;
  update public.members set read_id=greatest(read_id,i), delivered_id=greatest(delivered_id,i) where conversation_id=conv and user_id=auth.uid();
  return i;
end $$;

create function public.attach_file(conv bigint, path text, name text) returns bigint language plpgsql security definer set search_path='' as $$
declare i bigint; o record; sz bigint; mt text;
begin
  if not private.in_conv(conv) then raise exception 'Bạn không thuộc cuộc trò chuyện này'; end if;
  select * into o from storage.objects s where s.bucket_id='files' and s.name=attach_file.path and s.owner_id=auth.uid()::text;
  if not found or split_part(path,'/',1)<>conv::text then raise exception 'Tệp tải lên không hợp lệ'; end if;
  sz := coalesce((o.metadata->>'size')::bigint,0); mt := coalesce(o.metadata->>'mimetype','application/octet-stream');
  if (select coalesce(sum(size),0) from public.files where deleted_at is null)+sz > 900*1048576 then raise exception 'Máy chủ sắp hết dung lượng'; end if;
  insert into public.messages(conversation_id,sender_id) values(conv,auth.uid()) returning id into i;
  insert into public.files(path,message_id,name,mime,size) values(path,i,left(name,180),mt,sz);
  update public.members set read_id=i, delivered_id=i where conversation_id=conv and user_id=auth.uid();
  return i;
end $$;

create function public.system_message(conv bigint, body text) returns void language plpgsql security definer set search_path='' as $$
begin
  if not private.in_conv(conv) or body !~ '^Cuộc gọi (video|thoại)( · [0-9]+:[0-9]{2}| nhỡ| bị từ chối)$' then raise exception 'Không hợp lệ'; end if;
  insert into public.messages(conversation_id,sender_id,body,system) values(conv,auth.uid(),body,true);
end $$;

create function public.mark_receipt(conv bigint, message_id bigint, is_read boolean) returns void language plpgsql security definer set search_path='' as $$
declare top bigint;
begin
  if not private.in_conv(conv) then raise exception 'Không hợp lệ'; end if;
  select least(message_id, coalesce(max(id),0)) into top from public.messages where conversation_id=conv;
  update public.members set delivered_id=greatest(delivered_id,top), read_id=case when is_read then greatest(read_id,top) else read_id end
   where conversation_id=conv and user_id=auth.uid() and (delivered_id<top or (is_read and read_id<top));
end $$;

create function public.edit_message(message_id bigint, body text) returns void language plpgsql security definer set search_path='' as $$
begin
  update public.messages m set body=trim(edit_message.body), edited_at=now()
   where m.id=message_id and m.sender_id=auth.uid() and not m.system and m.deleted_at is null and m.body is not null
     and private.in_conv(m.conversation_id) and length(trim(edit_message.body)) between 1 and 4000;
  if not found then raise exception 'Không sửa được tin nhắn này'; end if;
end $$;
create function public.delete_message(message_id bigint) returns void language plpgsql security definer set search_path='' as $$
begin
  update public.messages m set body=null, deleted_at=now()
   where m.id=message_id and m.sender_id=auth.uid() and not m.system and private.in_conv(m.conversation_id);
  if not found then raise exception 'Không xoá được tin nhắn này'; end if;
  update public.files f set expires_at=now() where f.message_id=delete_message.message_id and f.expires_at>now();
end $$;

create function public.create_conversation(kind text, title text, member_ids uuid[]) returns bigint language plpgsql security definer set search_path='' as $$
declare ids uuid[]; c bigint; k text;
begin
  if not private.active() then raise exception 'Không hợp lệ'; end if;
  select array_agg(distinct x) into ids from unnest(member_ids) x where x<>auth.uid();
  if ids is null or cardinality(ids)>50 or (select count(*) from public.profiles where id=any(ids) and status='ACTIVE')<>cardinality(ids)
    then raise exception 'Danh sách thành viên không hợp lệ'; end if;
  if kind='DIRECT' and cardinality(ids)=1 then k := least(auth.uid(),ids[1])::text||':'||greatest(auth.uid(),ids[1])::text;
  elsif kind<>'GROUP' or coalesce(length(trim(title)),0) not between 1 and 60 then raise exception 'Hãy đặt tên nhóm'; end if;
  insert into public.conversations(type,title,direct_key) values(kind, case when kind='GROUP' then trim(title) end, k)
    on conflict(direct_key) do update set direct_key=excluded.direct_key returning id into c;
  insert into public.members(conversation_id,user_id) select c,x from unnest(ids||auth.uid()) x on conflict do nothing;
  return c;
end $$;
create function public.leave_group(conv bigint) returns void language plpgsql security definer set search_path='' as $$
begin
  if not private.in_conv(conv) or not exists(select 1 from public.conversations where id=conv and type='GROUP') then raise exception 'Chỉ rời được nhóm tự tạo'; end if;
  delete from public.members where conversation_id=conv and user_id=auth.uid();
end $$;

create function public.admin_member(target uuid, action text) returns void language plpgsql security definer set search_path='' as $$
declare t public.profiles; my text;
begin
  select role into my from public.profiles where id=auth.uid() and status='ACTIVE';
  select * into t from public.profiles where id=target;
  if my is null or my='MEMBER' or t.id is null or t.id=auth.uid() or t.role='OWNER' or (my='ADMIN' and t.role<>'MEMBER')
    then raise exception 'Bạn không đủ quyền'; end if;
  if action='approve' then
    update public.profiles set status='ACTIVE' where id=target;
    insert into public.members(conversation_id,user_id) select id,target from public.conversations where type='FAMILY' on conflict do nothing;
  elsif action='suspend' then update public.profiles set status='SUSPENDED' where id=target;
  elsif action in('ADMIN','MEMBER') and my='OWNER' then update public.profiles set role=action where id=target;
  else raise exception 'Thao tác không hợp lệ'; end if;
  perform private.log(action, t.username);
end $$;
create function public.admin_invite(active boolean) returns text language plpgsql security definer set search_path='' as $$
declare code text := private.new_code();
begin
  if not exists(select 1 from public.profiles where id=auth.uid() and role='OWNER' and status='ACTIVE') then raise exception 'Chỉ chủ gia đình được đổi mã'; end if;
  insert into private.config values('invite_hash', case when active then private.code_hash(code) else 'revoked' end)
    on conflict(key) do update set value=excluded.value;
  perform private.log(case when active then 'invite.rotate' else 'invite.revoke' end,'');
  return case when active then code end;
end $$;
create function public.admin_overview() returns json language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_admin() then raise exception 'Chỉ quản trị viên được xem'; end if;
  return json_build_object(
    'users',(select json_agg(p order by p.status, p.created_at) from public.profiles p),
    'storage',(select json_build_object('files',count(*),'bytes',coalesce(sum(size),0),'limitBytes',900*1048576,
        'overdue',count(*) filter(where expires_at<now()-interval '1 hour')) from public.files where deleted_at is null),
    'retentionDays',30,
    'log',(select coalesce(json_agg(l),'[]') from (select a.action,a.target,a.created_at,p.display_name actor from public.audit a
        left join public.profiles p on p.id=a.actor order by a.id desc limit 50) l));
end $$;

-- chỉ Edge Function (service_role) được gọi
create function public.svc_hit(ip text) returns boolean language plpgsql security definer set search_path='' as $$
begin
  delete from private.attempts where at<now()-interval '10 minutes';
  insert into private.attempts(ip) values(svc_hit.ip);
  return (select count(*) from private.attempts a where a.ip=svc_hit.ip)<=10 and (select count(*) from private.attempts)<=200;
end $$;
create function public.svc_check(kind text, secret text) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from private.config where key=case when kind='setup' then 'setup_hash' else 'invite_hash' end
    and value=private.code_hash(secret)) $$;
create function public.svc_setup(uid uuid, family text, username text, display_name text) returns text language plpgsql security definer set search_path='' as $$
declare code text := private.new_code(); c bigint;
begin
  lock table private.config in exclusive mode;
  if exists(select 1 from private.config where key='family_name') then raise exception 'Máy chủ đã được cài đặt'; end if;
  insert into private.config values('family_name',family);
  insert into private.config values('invite_hash',private.code_hash(code)) on conflict(key) do update set value=excluded.value;
  delete from private.config where key='setup_hash';
  insert into public.profiles(id,username,display_name,role,status) values(uid,username,display_name,'OWNER','ACTIVE');
  insert into public.conversations(type,title) values('FAMILY','Cả nhà') returning id into c;
  insert into public.members(conversation_id,user_id) values(c,uid);
  return code;
end $$;
create function public.svc_expired() returns setof text language sql stable security definer set search_path='' as $$
  select path from public.files where deleted_at is null and expires_at<=now()
  union select o.name from storage.objects o where o.bucket_id='files' and o.created_at<now()-interval '1 hour'
    and not exists(select 1 from public.files f where f.path=o.name and f.deleted_at is null)
  limit 500 $$;
create function public.svc_purged(paths text[]) returns void language sql security definer set search_path='' as
$$ update public.files set deleted_at=now() where path=any(paths); delete from public.signals where created_at<now()-interval '1 day'; $$;

revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.active(), private.is_admin(), private.in_conv(bigint), private.can_read_file(text) to authenticated;
grant execute on function public.app_status() to anon, authenticated;
grant execute on function public.list_conversations(), public.send_message(bigint,text,text), public.attach_file(bigint,text,text),
  public.system_message(bigint,text), public.mark_receipt(bigint,bigint,boolean), public.edit_message(bigint,text), public.delete_message(bigint),
  public.create_conversation(text,text,uuid[]), public.leave_group(bigint), public.admin_member(uuid,text), public.admin_invite(boolean),
  public.admin_overview() to authenticated;
grant execute on function public.svc_hit(text), public.svc_check(text,text), public.svc_setup(uuid,text,text,text),
  public.svc_expired(), public.svc_purged(text[]) to service_role;

insert into storage.buckets(id,name,public,file_size_limit) values('files','files',false,52428800);
create policy fc_upload on storage.objects for insert to authenticated with check (
  bucket_id='files' and case when name ~ '^[0-9]{1,15}/[0-9a-f]{32}$' then private.in_conv(split_part(name,'/',1)::bigint) else false end);
create policy fc_read on storage.objects for select to authenticated using (bucket_id='files' and private.can_read_file(name));

-- kênh realtime riêng tư "family": hiện diện + đang nhập
create policy fc_rt_read on realtime.messages for select to authenticated using (realtime.topic()='family' and private.active());
create policy fc_rt_write on realtime.messages for insert to authenticated with check (realtime.topic()='family' and private.active());
alter publication supabase_realtime add table public.messages, public.members, public.profiles, public.signals;

select cron.schedule('familychat-cleanup','*/10 * * * *', $$
  select net.http_post(url:='https://zfeltssmgfqdctuskwgj.supabase.co/functions/v1/cleanup', body:='{}'::jsonb) $$);
