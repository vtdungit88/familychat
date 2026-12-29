-- thêm nội dung và giờ của tin cuối cho danh sách trò chuyện
create or replace function public.list_conversations() returns json language sql stable security definer set search_path='' as $$
  select coalesce(json_agg(x order by (x.type='FAMILY') desc, x.last_id desc, x.id),'[]') from (
    select c.id,c.type,c.title,
      (select json_agg(json_build_object('id',o.user_id,'name',p.display_name,'read',o.read_id,'delivered',o.delivered_id))
         from public.members o join public.profiles p on p.id=o.user_id where o.conversation_id=c.id and p.status='ACTIVE') members,
      (select count(*) from public.messages g where g.conversation_id=c.id and g.id>m.read_id and g.sender_id<>auth.uid()) unread,
      coalesce(l.id,0) last_id, l.created_at last_at,
      case when l.id is null then null else
        case when l.sender_id=auth.uid() then 'Bạn: ' when c.type<>'DIRECT' then (select display_name from public.profiles where id=l.sender_id)||': ' else '' end ||
        case when l.deleted_at is not null then 'Tin nhắn đã xoá' when l.body is null then '📎 Tệp đính kèm' else left(l.body,80) end end preview
    from public.conversations c join public.members m on m.conversation_id=c.id and m.user_id=auth.uid()
    left join lateral (select * from public.messages g where g.conversation_id=c.id order by g.id desc limit 1) l on true
    where private.active()) x $$;
