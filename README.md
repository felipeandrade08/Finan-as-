# FinControl Pro

Aplicação web de controle financeiro pessoal, desenvolvida em HTML, CSS e JavaScript, com login (e-mail ou Google) e armazenamento em nuvem pelo Supabase.

O projeto reúne em um só lugar o acompanhamento de receitas, despesas, orçamentos, metas, investimentos, cartões e contas. A interface é responsiva e pode ser instalada como aplicativo em dispositivos compatíveis (PWA).

## Funcionalidades

- **Início:** quanto sobrou no período (mês, semana, ano ou tudo), para onde foi o dinheiro, últimos lançamentos e metas.
- **Lançamentos:** registro, edição e exclusão de receitas e despesas, com busca e filtros por tipo, categoria e mês.
- **Lançamentos fixos:** salário, aluguel e assinaturas criados automaticamente todo mês; cada mês pode ser editado ou excluído sem afetar os outros.
- **Relatórios:** saldo acumulado, gastos por categoria e resultado de cada mês.
- **Orçamentos:** limite mensal por categoria, contando só os gastos do mês (inclusive parcelas do cartão), com navegação pelos meses anteriores e comparação com a média dos 3 meses antes.
- **Metas:** progresso de cada objetivo, com depósitos e retiradas registrados por data. O que é guardado em metas aparece no Início separado dos gastos ("R$ X livres depois de guardar R$ Y nas metas") e não conta como despesa.
- **Investimentos:** organização e visualização da carteira.
- **Cartões:** compras parceladas; cada parcela entra nos gastos do mês em que vence.
- **Contas:** contas recorrentes com alertas de vencimento; ao marcar como paga, a despesa é lançada automaticamente (e pode ser desfeita).
- **Exportação:** geração de relatórios em PDF e planilhas Excel.
- **Backup:** exportação e restauração dos dados em JSON.
- **Personalização:** tema claro, escuro e automático.
- **Celular:** barra de abas com atalho para novo lançamento e formulários recolhíveis.
- **PWA:** instalação no dispositivo e abertura offline da interface (os dados financeiros exigem conexão).

## Tecnologias

- HTML5, CSS3 e JavaScript (sem framework de interface).
- Supabase Auth para login com e-mail/senha e com Google.
- Supabase (Postgres) para persistência dos dados, com RLS por usuário.
- Chart.js para gráficos.
- Fonte Instrument Sans (licença SIL OFL), servida pelo próprio app em `fonts/`.
- jsPDF para relatórios PDF.
- SheetJS para exportação Excel.
- Service Worker e Web App Manifest para recursos PWA.

## Estrutura do projeto

| Arquivo | Responsabilidade |
| --- | --- |
| `index.html` | Estrutura da aplicação, configuração e carregamento dos módulos |
| `styles-modern.css` | Design system (cores, tipografia), componentes, temas claro/escuro e responsividade |
| `supabase-store.js` | Conexão com o Supabase: login (e-mail, Google, nova senha) e leitura/gravação dos dados do usuário |
| `app.js` | Autenticação, dados e funcionalidades principais |
| `app-charts.js` | Gráficos e indicadores |
| `app-notifications.js` | Notificações e avisos |
| `app-export.js` | Exportação PDF e Excel |
| `manifest.json` | Metadados e configuração de instalação PWA |
| `sw.js` | Cache dos recursos e estratégia offline |
| `icon.svg`, `icon-*.png`, `favicon-48.png`, `apple-touch-icon.png` | Ícone do app (símbolo "F") em todos os tamanhos, incluindo maskable |
| `logo-fincontrol-pro.svg`, `logo-fincontrol-pro-dark.svg` | Logo completa para fundo claro e escuro |
| `fonts/` | Fonte Instrument Sans e sua licença |
| `supabase/migrations/` | Tabela `user_documents` e regras de acesso (RLS) do banco |

## Executar localmente

É necessário servir os arquivos por HTTP(S). Abrir o `index.html` diretamente pelo explorador de arquivos não é recomendado, pois o login com Google e o Service Worker dependem de uma origem válida.

Com Python instalado:

```bash
python -m http.server 8080
```

Depois, acesse:

```
http://localhost:8080
```

Também é possível publicar em GitHub Pages, Netlify ou Vercel.

## Configuração do Supabase

Projeto: `https://nnhrpvwyawjzzgnwbxpy.supabase.co`. A URL e a chave publicável ficam em `SUPABASE_CONFIG`, no `index.html`. A chave publicável pode ficar no navegador; quem protege os dados são as regras (RLS) do banco.

### Banco de dados

A migração em `supabase/migrations/` cria a tabela `public.user_documents`, onde cada linha é um item do usuário (lançamento, orçamento, meta, investimento, compra no cartão, conta, fixo, categoria ou perfil), com os campos do item em `data` (jsonb). As políticas de RLS só deixam cada usuário ler, criar, alterar e apagar as próprias linhas; visitantes sem login não têm acesso. A função `patch_user_document` atualiza só os campos enviados.

### Login com Google

1. No [Google Cloud Console](https://console.cloud.google.com/apis/credentials), crie um **ID do cliente OAuth** do tipo **Aplicativo da Web**.
2. Em **URIs de redirecionamento autorizados**, adicione `https://nnhrpvwyawjzzgnwbxpy.supabase.co/auth/v1/callback`.
3. No Supabase, em **Authentication → Sign In / Providers → Google**, ative o provedor e cole o Client ID e o Client Secret.
4. Em **Authentication → URL Configuration**, coloque o endereço do app publicado em **Site URL** e adicione em **Redirect URLs** todos os endereços onde o app abre (ex.: `https://seu-dominio/`, `http://localhost:8080/`).

### E-mail e senha

Com **Confirm email** ligado (padrão), o cadastro manda um link de confirmação antes do primeiro acesso. "Esqueci a senha" envia um link; ao abri-lo, o app pede a nova senha. As categorias padrão são criadas no primeiro acesso de cada conta.

### Trazer dados do Firebase

Quem usava a versão com Firebase pode levar os dados assim: na versão antiga, **Configurações → Fazer backup** (gera um JSON); na nova, entre com a conta e use **Restaurar backup** com esse arquivo.

## Publicação e atualização

- Publique a pasta do projeto mantendo os caminhos relativos dos arquivos.
- Cadastre o endereço publicado em Site URL e Redirect URLs no Supabase (Authentication → URL Configuration).
- Após modificar recursos do aplicativo, atualize o identificador `VERSION` no início de `sw.js` para invalidar o cache antigo do PWA.
- Teste login, cadastro, login com Google, gravação no Supabase, exportações e instalação no dispositivo após cada publicação.

## Segurança e privacidade

Os dados financeiros são informações sensíveis. Utilize as regras de RLS do Supabase, mantenha as dependências atualizadas e teste as permissões com contas diferentes. Não use dados financeiros reais em ambientes de demonstração ou testes compartilhados.

## Autor

**Felipe Andrade**  
Desenvolvimento: **FELIPE ANDRADE DEV**

---

Este repositório contém o código-fonte do FinControl Pro. A disponibilidade do serviço depende da configuração do Supabase e da plataforma de hospedagem utilizada.
