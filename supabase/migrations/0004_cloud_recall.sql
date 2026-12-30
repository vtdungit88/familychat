alter table public.conversations drop constraint conversations_type_check;
alter table public.conversations add constraint conversations_type_check check(type in('FAMILY','DIRECT','GROUP','CLOUD'));

create table public.hidden(
  message_id bigint not null references public.messages on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  primary key(message_id,user_id));
alter table public.hidden enable row level security;
revoke all on public.hidden from anon, authenticated;
grant select on public.hidden to authenticated;
create policy p on public.hidden for select to authenticated using (user_id=auth.uid());

drop policy p on public.messages;
create policy p on public.messages for select to authenticated using
  (private.in_conv(conversation_id) and not exists(select 1 from public.hidden h where h.message_id=id and h.user_id=auth.uid()));

create function public.hide_message(message_id bigint) returns void language plpgsql security definer set search_path='' as $$
begin
  insert into public.hidden(message_id,user_id)
    select m.id, auth.uid() from public.messages m where m.id=hide_message.message_id and private.in_conv(m.conversation_id)
    on conflict do nothing;
end $$;

create function public.my_cloud() returns bigint language plpgsql security definer set search_path='' as $$
declare c bigint;
begin
  if not private.active() then raise exception 'Không hợp lệ'; end if;
  insert into public.conversations(type,direct_key) values('CLOUD','cloud:'||auth.uid())
    on conflict(direct_key) do update set direct_key=excluded.direct_key returning id into c;
  insert into public.members(conversation_id,user_id) values(c,auth.uid()) on conflict do nothing;
  return c;
end $$;

create or replace function public.attach_file(conv bigint, path text, name text) returns bigint language plpgsql security definer set search_path='' as $$
declare i bigint; o record; sz bigint; mt text; cloud boolean;
begin
  if not private.in_conv(conv) then raise exception 'Bạn không thuộc cuộc trò chuyện này'; end if;
  select * into o from storage.objects s where s.bucket_id='files' and s.name=attach_file.path and s.owner_id=auth.uid()::text;
  if not found or split_part(path,'/',1)<>conv::text then raise exception 'Tệp tải lên không hợp lệ'; end if;
  sz := coalesce((o.metadata->>'size')::bigint,0); mt := coalesce(o.metadata->>'mimetype','application/octet-stream');
  if (select coalesce(sum(f.size),0) from public.files f where f.deleted_at is null)+sz > 900*1048576 then raise exception 'Máy chủ sắp hết dung lượng'; end if;
  select c.type='CLOUD' into cloud from public.conversations c where c.id=conv;
  -- My Cloud giữ tệp lâu dài nên giới hạn riêng mỗi người
  if cloud and (select coalesce(sum(f.size),0) from public.files f join public.messages m on m.id=f.message_id
      where m.conversation_id=conv and f.deleted_at is null and f.expires_at>now())+sz > 200*1048576
    then raise exception 'My Cloud đã đầy (tối đa 200 MB mỗi người). Hãy xoá bớt tệp.'; end if;
  insert into public.messages(conversation_id,sender_id) values(conv,auth.uid()) returning id into i;
  insert into public.files(path,message_id,name,mime,size,expires_at)
    values(path,i,left(name,180),mt,sz, case when cloud then timestamptz '9999-01-01' else now()+interval '30 days' end);
  update public.members set read_id=i, delivered_id=i where conversation_id=conv and user_id=auth.uid();
  return i;
end $$;

create or replace function public.list_conversations() returns json language sql stable security definer set search_path='' as $$
  select coalesce(json_agg(x order by (x.type='FAMILY') desc, (x.type='CLOUD') desc, x.last_id desc, x.id),'[]') from (
    select c.id,c.type,c.title,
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

revoke execute on function public.hide_message(bigint), public.my_cloud() from public, anon, authenticated;
grant execute on function public.hide_message(bigint), public.my_cloud() to authenticated;
