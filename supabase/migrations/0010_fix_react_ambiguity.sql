create or replace function public.react(message_id bigint, emoji text) returns void language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare c bigint;
begin
  select m.conversation_id into c from public.messages m where m.id=react.message_id and m.deleted_at is null;
  if c is null or not private.can_post(c) or react.emoji not in('👍','❤️','😂','😮','😢','😡') then raise exception 'Không hợp lệ'; end if;
  delete from public.reactions r where r.message_id=react.message_id and r.user_id=auth.uid() and r.emoji=react.emoji;
  if not found then
    insert into public.reactions(message_id,user_id,emoji) values(react.message_id,auth.uid(),react.emoji)
      on conflict on constraint reactions_pkey do update set emoji=excluded.emoji;
  end if;
  update public.messages m set edited_at=m.edited_at where m.id=react.message_id;
end $$;
