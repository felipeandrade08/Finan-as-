-- Registros do FinControl: cada linha é um item de uma coleção do usuário
-- (lançamento, orçamento, meta, investimento, compra no cartão, conta, fixo, categoria ou perfil).
create table public.user_documents (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  collection text not null check (collection in (
    'profile', 'transactions', 'budgets', 'goals', 'investments',
    'creditCards', 'monthlyBills', 'categories', 'recurring')),
  id         text not null check (char_length(id) between 1 and 128),
  data       jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, collection, id)
);

comment on table public.user_documents is 'Dados do FinControl Pro, um registro por item. Só o dono (user_id) lê e grava.';

alter table public.user_documents enable row level security;

create policy "Dono lê os próprios registros" on public.user_documents
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Dono cria os próprios registros" on public.user_documents
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Dono altera os próprios registros" on public.user_documents
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Dono apaga os próprios registros" on public.user_documents
  for delete to authenticated using ((select auth.uid()) = user_id);

create or replace function public.touch_user_documents()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger user_documents_touch before update on public.user_documents
  for each row execute function public.touch_user_documents();

-- Atualiza só os campos enviados (como o update() do Firestore), numa operação só.
create or replace function public.patch_user_document(p_collection text, p_id text, p_patch jsonb)
returns void language sql security invoker set search_path = '' as $$
  update public.user_documents
     set data = data || coalesce(p_patch, '{}'::jsonb)
   where user_id = (select auth.uid()) and collection = p_collection and id = p_id;
$$;

revoke all on function public.patch_user_document(text, text, jsonb) from public, anon;
grant execute on function public.patch_user_document(text, text, jsonb) to authenticated;
revoke all on table public.user_documents from anon;
grant select, insert, update, delete on table public.user_documents to authenticated;
