do $$ begin
  execute replace(pg_get_functiondef('public.list_conversations()'::regprocedure), '''avatar'',p.avatar,', '');
end $$;
