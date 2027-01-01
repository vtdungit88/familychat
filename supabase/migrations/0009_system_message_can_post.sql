create or replace function public.system_message(conv bigint, body text) returns void language plpgsql security definer set search_path='' as $$
begin
  if not private.can_post(conv) or body !~ '^Cuộc gọi (video|thoại)( · [0-9]+:[0-9]{2}| nhỡ| bị từ chối)$' then raise exception 'Không hợp lệ'; end if;
  insert into public.messages(conversation_id,sender_id,body,system) values(conv,auth.uid(),system_message.body,true);
end $$;
