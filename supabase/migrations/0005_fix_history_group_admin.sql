-- khoá ngoại tới profiles khiến PostgREST thấy hai quan hệ messages-profiles
alter table public.hidden drop constraint hidden_user_id_fkey;
alter table public.hidden add constraint hidden_user_id_fkey foreign key(user_id) references auth.users on delete cascade;

create function public.admin_groups() returns json language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_admin() then raise exception 'Chỉ quản trị viên được xem'; end if;
  return (select coalesce(json_agg(json_build_object('id',c.id,'type',c.type,'title',c.title,
      'members',(select count(*) from public.members m where m.conversation_id=c.id)) order by (c.type='FAMILY') desc, c.title),'[]')
    from public.conversations c where c.type in('FAMILY','GROUP'));
end $$;

create function public.admin_rename_group(conv bigint, title text) returns void language plpgsql security definer set search_path='' as $$
declare old text; new text := trim(admin_rename_group.title);
begin
  if not private.is_admin() then raise exception 'Chỉ quản trị viên được đổi tên nhóm'; end if;
  if coalesce(length(new),0) not between 1 and 60 then raise exception 'Tên nhóm dài từ 1 đến 60 ký tự'; end if;
  select c.title into old from public.conversations c where c.id=conv and c.type in('FAMILY','GROUP') for update;
  if not found then raise exception 'Không tìm thấy nhóm'; end if;
  if old=new then return; end if;
  update public.conversations c set title=new where c.id=conv;
  -- tin hệ thống để mọi người thấy và cập nhật ngay
  insert into public.messages(conversation_id,sender_id,body,system) values(conv,auth.uid(),'Đã đổi tên nhóm thành "'||new||'"',true);
  perform private.log('group.rename', old||' → '||new);
end $$;

create function public.admin_delete_group(conv bigint) returns void language plpgsql security definer set search_path='' as $$
declare old text;
begin
  if not private.is_admin() then raise exception 'Chỉ quản trị viên được xoá nhóm'; end if;
  delete from public.conversations c where c.id=conv and c.type='GROUP' returning c.title into old;
  if not found then raise exception 'Chỉ xoá được nhóm tự tạo'; end if;
  perform private.log('group.delete', old);
end $$;

revoke execute on function public.admin_groups(), public.admin_rename_group(bigint,text), public.admin_delete_group(bigint) from public, anon, authenticated;
grant execute on function public.admin_groups(), public.admin_rename_group(bigint,text), public.admin_delete_group(bigint) to authenticated;
notify pgrst, 'reload schema';
