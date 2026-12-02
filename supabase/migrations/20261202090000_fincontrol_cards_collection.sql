-- Configuração de cada cartão de crédito (dia de fechamento, vencimento e limite).
alter table public.user_documents drop constraint user_documents_collection_check;
alter table public.user_documents add constraint user_documents_collection_check check (collection in (
  'profile', 'transactions', 'budgets', 'goals', 'investments',
  'creditCards', 'monthlyBills', 'categories', 'recurring', 'cards'));
