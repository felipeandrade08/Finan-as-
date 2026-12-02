// =============================================
// FINCONTROL PRO v4.0 - COMPLETO COM FIREBASE
// Desenvolvido por: FELIPE ANDRADE DEV
// =============================================

// Base de dados local (cache)
const DB = {
    transactions: [],
    budgets: [],
    goals: [],
    categories: [],
    investments: [],
    creditCards: [],
    cards: [],          // configuração de cada cartão: fechamento, vencimento, limite
    monthlyBills: [],
    recurring: [],
    currentUser: null
};

// Categorias padrão
const DEFAULT_CATEGORIES = [
    { name: 'Salário', type: 'income' },
    { name: 'Freelance', type: 'income' },
    { name: 'Investimentos', type: 'income' },
    { name: 'Alimentação', type: 'expense' },
    { name: 'Transporte', type: 'expense' },
    { name: 'Moradia', type: 'expense' },
    { name: 'Saúde', type: 'expense' },
    { name: 'Educação', type: 'expense' },
    { name: 'Lazer', type: 'expense' },
    { name: 'Compras', type: 'expense' },
    { name: 'Contas', type: 'expense' }
];

let currentFilter = 'month';
let transactionsLimit = 30;
let txMonthOffset = 0;      // mês mostrado em Lançamentos (0 = atual)
let txTab = 'all';
let ccMonthOffset = 0;      // mês das faturas em Cartões          // aba: all, income, expense, card, fixed
let budgetMonthOffset = 0; // 0 = mês atual, -1 = mês passado...
let homeMonthOffset = 0;   // mês mostrado no Início (0 = atual, 1 = próximo...)
const HOME_MONTHS_AHEAD = 12;

const INVESTMENT_TYPES = {
    'acoes': 'Ações', 'fundos': 'Fundos', 'renda-fixa': 'Renda Fixa', 'tesouro': 'Tesouro Direto',
    'cripto': 'Criptomoedas', 'imoveis': 'Imóveis', 'outros': 'Outros'
};

// ========== UTILITÁRIOS ==========
// Escapa texto digitado pelo usuário antes de inseri-lo via innerHTML.
function escapeHTML(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// Converte "AAAA-MM-DD" em data LOCAL. new Date("AAAA-MM-DD") é interpretado
// como meia-noite UTC, o que no Brasil (UTC-3) mostra o dia anterior.
function parseLocalDate(value) {
    if (value instanceof Date) return new Date(value.getTime());
    if (typeof value === 'string') {
        const m = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    }
    return new Date(value);
}

// Data de hoje no formato AAAA-MM-DD, no fuso local (toISOString usa UTC).
function todayISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Ordena por data (mais antiga primeiro); empata pela ordem de cadastro.
function sortByDate(list) {
    return list
        .map((item, index) => ({ item, index }))
        .sort((a, b) => (parseLocalDate(a.item.date) - parseLocalDate(b.item.date)) || (a.index - b.index))
        .map(x => x.item);
}

// Executa operações em lotes de até 500 registros.
async function commitInChunks(refs, operation) {
    for (let i = 0; i < refs.length; i += 500) {
        const batch = window.db.batch();
        refs.slice(i, i + 500).forEach(item => operation(batch, item));
        await batch.commit();
    }
}

// ========== INICIALIZAÇÃO ==========
document.addEventListener('DOMContentLoaded', () => {
    console.log('=== FINCONTROL PRO v4.0 INICIANDO ===');
    
    loadTheme();
    setupEventListeners();
    
    // Sessão do Supabase: entra direto no app se já houver login salvo.
    if (window.auth) {
        if (window.authRedirectError) showAlert('login-error', getAuthErrorMessage({ message: window.authRedirectError }));
        window.auth.onPasswordRecovery(handlePasswordRecovery);
        window.auth.onAuthStateChanged(async (user) => {
            document.getElementById('loading-screen').style.display = 'none';
            
            if (user) {
                console.log('✅ Usuário autenticado:', user.email);
                DB.currentUser = {
                    id: user.uid,
                    name: user.displayName || user.email.split('@')[0],
                    email: user.email
                };
                document.getElementById('login-page').classList.add('hidden');
                document.getElementById('register-page').classList.add('hidden');
                
                await loadUserData(user.uid);
                try {
                    await syncRecurring();
                } catch (error) {
                    console.error('Erro ao gerar lançamentos fixos:', error);
                }
                showMainApp();
            } else {
                console.log('❌ Nenhum usuário autenticado');
                document.getElementById('main-app').classList.add('hidden');
                document.getElementById('register-page').classList.add('hidden');
                document.getElementById('login-page').classList.remove('hidden');
            }
        });
    } else {
        console.error('Supabase não está configurado!');
        document.getElementById('loading-screen').style.display = 'none';
        showAlert('login-error', 'Não foi possível conectar ao servidor. Recarregue a página.');
        document.getElementById('login-page').classList.remove('hidden');
    }
    
    console.log('=== INICIALIZAÇÃO COMPLETA ===');
});

// ========== EVENT LISTENERS ==========
function setupEventListeners() {
    // Auth
    document.getElementById('show-register')?.addEventListener('click', () => {
        document.getElementById('login-page').classList.add('hidden');
        document.getElementById('register-page').classList.remove('hidden');
    });

    document.getElementById('show-login')?.addEventListener('click', () => {
        document.getElementById('register-page').classList.add('hidden');
        document.getElementById('login-page').classList.remove('hidden');
    });

    document.getElementById('login-form')?.addEventListener('submit', handleLogin);
    document.getElementById('google-login')?.addEventListener('click', () => handleGoogleLogin('login-error'));
    document.getElementById('google-register')?.addEventListener('click', () => handleGoogleLogin('register-error'));
    document.getElementById('forgot-password')?.addEventListener('click', handleForgotPassword);
    document.getElementById('register-form')?.addEventListener('submit', handleRegister);

    // Navigation
    document.querySelectorAll('.nav-item:not(.logout-btn)').forEach(item => {
        item.addEventListener('click', (e) => {
            const page = e.currentTarget.dataset.page;
            if (page) navigateTo(page);
        });
    });

    // Barra de abas do celular
    document.querySelectorAll('.tab-item[data-page]').forEach(btn => {
        btn.addEventListener('click', () => navigateTo(btn.dataset.page));
    });
    document.getElementById('tab-add')?.addEventListener('click', openNewTransaction);
    document.getElementById('tab-more')?.addEventListener('click', () => {
        if (typeof openMenu === 'function') openMenu();
    });

    // Botões dentro de listas vazias ("Fazer o primeiro lançamento" etc.)
    document.addEventListener('click', (e) => {
        const target = e.target.closest('[data-goto]');
        if (!target) return;
        if (target.dataset.goto === 'transactions') openNewTransaction();
        else navigateTo(target.dataset.goto);
    });

    document.querySelectorAll('.link-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const page = e.currentTarget.dataset.page;
            if (page) navigateTo(page);
        });
    });

    const logoutBtn = document.querySelector('.logout-btn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', handleLogout);
    }

    // Forms
    document.getElementById('transaction-form')?.addEventListener('submit', handleAddTransaction);
    document.getElementById('budget-form')?.addEventListener('submit', handleAddBudget);
    document.getElementById('goal-form')?.addEventListener('submit', handleAddGoal);
    document.getElementById('investment-form')?.addEventListener('submit', handleAddInvestment);
    document.getElementById('credit-card-form')?.addEventListener('submit', handleAddCreditCard);
    document.getElementById('bill-form')?.addEventListener('submit', handleAddBill);

    // Categories
    document.getElementById('add-category-btn')?.addEventListener('click', handleAddCategory);

    // Export buttons
    document.getElementById('export-pdf-btn')?.addEventListener('click', exportToPDF);
    document.getElementById('export-excel-btn')?.addEventListener('click', exportToExcel);

    // Backup buttons
    document.getElementById('backup-btn')?.addEventListener('click', handleBackup);
    document.getElementById('restore-btn')?.addEventListener('change', handleRestore);
    setupTransactionFilters();
    setupCollapsibleForms();
    document.getElementById('budgets-month-nav')?.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-month]');
        if (!btn || btn.disabled) return;
        budgetMonthOffset = Math.min(0, budgetMonthOffset + (btn.dataset.month === 'next' ? 1 : -1));
        updateBudgetsList();
    });
    document.getElementById('home-month-nav')?.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-month]');
        if (!btn || btn.disabled) return;
        homeMonthOffset = Math.min(HOME_MONTHS_AHEAD, homeMonthOffset + (btn.dataset.month === 'next' ? 1 : -1));
        updateDashboard();
    });
    document.getElementById('pending-strip')?.addEventListener('click', (e) => {
        const cell = e.target.closest('[data-pending]');
        if (!cell) return;
        if (cell.dataset.pending === 'cards') navigateTo('credit-cards');
        else if (cell.dataset.pending === 'receive') navigateTo('transactions');
        else document.getElementById('month-bills-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    document.getElementById('month-bills')?.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-pay-bill]');
        if (!btn) return;
        const ref = homeMonthRef();
        markBillAsPaid(btn.dataset.payBill, ref.getMonth(), ref.getFullYear());
    });
    document.getElementById('card-settings-form')?.addEventListener('submit', handleSaveCardSettings);
    document.getElementById('cs-name')?.addEventListener('change', () => fillCardSettings(document.getElementById('cs-name').value));
    ['card-name', 'card-date', 'card-installments'].forEach(id =>
        document.getElementById(id)?.addEventListener(id === 'card-installments' ? 'change' : 'input', updateCardHint));
    document.getElementById('cc-cards')?.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-card-settings]');
        if (btn) openCardSettings(btn.dataset.cardSettings);
    });
    document.getElementById('cc-month-nav')?.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-month]');
        if (!btn || btn.disabled) return;
        ccMonthOffset = Math.min(HOME_MONTHS_AHEAD, ccMonthOffset + (btn.dataset.month === 'next' ? 1 : -1));
        updateCardInvoices();
    });
    document.getElementById('clear-data-btn')?.addEventListener('click', handleClearData);

    // Theme toggle
    const themeToggleBtn = document.getElementById('theme-toggle');
    if (themeToggleBtn) {
        themeToggleBtn.addEventListener('click', toggleTheme);
    }
    
    document.querySelectorAll('.theme-option').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const theme = e.currentTarget.dataset.theme;
            setTheme(theme);
        });
    });

    // Filters
    document.getElementById('filter-period')?.addEventListener('change', (e) => {
        currentFilter = e.target.value;
        homeMonthOffset = 0;
        updateDashboard();
    });

    document.getElementById('reports-filter')?.addEventListener('change', (e) => {
        currentFilter = e.target.value;
        updateReports();
    });

    // Password strength indicator
    const registerPassword = document.getElementById('register-password');
    if (registerPassword) {
        registerPassword.addEventListener('input', (e) => {
            const password = e.target.value;
            const strengthDiv = document.getElementById('password-strength');
            const strengthFill = document.getElementById('strength-bar-fill');
            const strengthText = document.getElementById('strength-text');
            
            if (!strengthDiv || !strengthFill || !strengthText) return;
            
            if (password.length === 0) {
                strengthDiv.classList.add('hidden');
                return;
            }
            
            strengthDiv.classList.remove('hidden');
            const strength = checkPasswordStrength(password);
            
            strengthFill.className = `strength-bar-fill ${strength.class}`;
            strengthText.className = `strength-text ${strength.class}`;
            strengthText.textContent = strength.text;
        });
    }
}

// No celular, os formulários "Novo..." começam recolhidos para a lista aparecer primeiro.
const mobileQuery = window.matchMedia('(max-width: 900px)');

function setupCollapsibleForms() {
    document.querySelectorAll('.card > form.form-grid').forEach(form => {
        const card = form.parentElement;
        const title = card.querySelector('.card-title');
        if (!title || card.querySelector('.form-toggle')) return;
        card.classList.add('form-card');
        form.id ||= `form-${Math.random().toString(36).slice(2)}`;

        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'form-toggle';
        toggle.setAttribute('aria-controls', form.id);
        toggle.innerHTML = '<span class="form-toggle-text"></span><i class="fas fa-plus" aria-hidden="true"></i>';
        toggle.querySelector('.form-toggle-text').textContent = title.textContent.trim();
        toggle.addEventListener('click', () => setFormExpanded(card, card.classList.contains('is-collapsed')));
        title.after(toggle);
        setFormExpanded(card, !mobileQuery.matches);
    });
    mobileQuery.addEventListener?.('change', () => {
        document.querySelectorAll('.form-card').forEach(card => setFormExpanded(card, !mobileQuery.matches));
    });
}

function setFormExpanded(card, expanded) {
    if (!card?.classList.contains('form-card')) return;
    card.classList.toggle('is-collapsed', !expanded);
    card.querySelector('.form-toggle')?.setAttribute('aria-expanded', String(expanded));
}

// Abre Lançamentos com o formulário pronto para um novo registro.
function openNewTransaction() {
    navigateTo('transactions');
    const form = document.getElementById('transaction-form');
    setFormExpanded(form?.closest('.card'), true);
    form?.closest('.card')?.scrollIntoView({ block: 'start' });
    document.getElementById('transaction-type')?.focus({ preventScroll: true });
    const date = document.getElementById('transaction-date');
    if (date && !date.value) date.value = todayISO();
}

// ========== FIREBASE AUTH ==========
async function handleRegister(e) {
    e.preventDefault();
    
    const name = document.getElementById('register-name').value;
    const email = document.getElementById('register-email').value;
    const password = document.getElementById('register-password').value;
    const confirm = document.getElementById('register-confirm').value;
    const acceptTerms = document.getElementById('accept-terms').checked;

    if (!name || !email || !password) {
        showAlert('register-error', 'Preencha todos os campos');
        return;
    }

    if (!acceptTerms) {
        showAlert('register-error', 'Você precisa aceitar os termos de uso');
        return;
    }

    if (password.length < 8) {
        showAlert('register-error', 'A senha deve ter no mínimo 8 caracteres');
        return;
    }

    if (password !== confirm) {
        showAlert('register-error', 'As senhas não coincidem');
        return;
    }

    const strength = checkPasswordStrength(password);
    if (strength.score < 3) {
        showAlert('register-error', 'Senha muito fraca. Use letras maiúsculas, minúsculas, números e caracteres especiais');
        return;
    }

    const submit = e.submitter || e.target.querySelector('[type="submit"]');
    if (submit) submit.disabled = true;
    try {
        hideAlert('register-error');
        const { needsConfirmation } = await window.auth.signUp(email, password, name);
        console.log('✅ Usuário registrado:', email);
        document.getElementById('register-form').reset();
        if (needsConfirmation) {
            // As categorias padrão são criadas no primeiro acesso, depois da confirmação.
            showAlert('register-success', `Conta criada! Enviamos um link para ${email}. Abra o e-mail para confirmar e depois entre.`);
        } else {
            showAlert('register-success', 'Conta criada com sucesso! Entrando...');
        }
    } catch (error) {
        console.error('Erro ao registrar:', error);
        showAlert('register-error', getAuthErrorMessage(error));
    } finally {
        if (submit) submit.disabled = false;
    }
}

async function handleLogin(e) {
    e.preventDefault();
    
    const email = document.getElementById('login-email').value;
    const password = document.getElementById('login-password').value;

    console.log('Tentando login...');

    try {
        hideAlert('login-error');
        await window.auth.signInWithPassword(email, password);
        console.log('✅ Login bem-sucedido!');
    } catch (error) {
        console.error('Erro ao fazer login:', error);
        showAlert('login-error', getAuthErrorMessage(error));
    }
}

// Login com Google: o navegador vai para o Google e volta para o app já logado.
async function handleGoogleLogin(alertId) {
    try {
        hideAlert(alertId);
        await window.auth.signInWithGoogle();
    } catch (error) {
        console.error('Erro no login com Google:', error);
        showAlert(alertId, getAuthErrorMessage(error));
    }
}

// "Esqueci a senha": manda o link de redefinição para o e-mail digitado.
async function handleForgotPassword() {
    const typed = document.getElementById('login-email').value.trim();
    const email = typed || (prompt('Qual é o e-mail da sua conta?') || '').trim();
    if (!email) return;
    try {
        hideAlert('login-error');
        await window.auth.resetPassword(email);
        showAlert('login-success', `Se houver uma conta com ${email}, enviamos um link para criar uma nova senha.`);
    } catch (error) {
        console.error('Erro ao pedir nova senha:', error);
        showAlert('login-error', getAuthErrorMessage(error));
    }
}

// Abriu o link do e-mail de redefinição: pede a nova senha.
async function handlePasswordRecovery() {
    const password = prompt('Digite sua nova senha (mínimo de 8 caracteres):');
    if (!password) return;
    if (password.length < 8) {
        notify.error('A senha precisa ter pelo menos 8 caracteres. Peça o link de novo.');
        return;
    }
    try {
        await window.auth.updatePassword(password);
        notify.success('Senha alterada!');
    } catch (error) {
        console.error('Erro ao trocar a senha:', error);
        notify.error(getAuthErrorMessage(error));
    }
}

async function handleLogout() {
    if (confirm('Deseja realmente sair?')) {
        try {
            await window.auth.signOut();
            Object.keys(EDITABLE).forEach(cancelEdit);
            DB.currentUser = null;
            DB.transactions = [];
            DB.budgets = [];
            DB.goals = [];
            DB.investments = [];
            DB.creditCards = [];
            DB.monthlyBills = [];
            DB.recurring = [];
            DB.cards = [];
            DB.categories = [];
            
            document.getElementById('main-app').classList.add('hidden');
            document.getElementById('login-page').classList.remove('hidden');
            
            console.log('✅ Logout realizado');
        } catch (error) {
            console.error('Erro ao fazer logout:', error);
        }
    }
}

function getAuthErrorMessage(error) {
    const code = error?.code || '';
    const message = (error?.message || '').toLowerCase();
    const errors = {
        user_already_exists: 'Este e-mail já está cadastrado. Entre com ele ou use "Esqueci a senha".',
        email_exists: 'Este e-mail já está cadastrado. Entre com ele ou use "Esqueci a senha".',
        email_address_invalid: 'E-mail inválido',
        validation_failed: 'Confira o e-mail e a senha.',
        weak_password: 'Senha muito fraca. Use pelo menos 8 caracteres, com letras e números.',
        invalid_credentials: 'E-mail ou senha incorretos. Confira os dados e tente novamente.',
        email_not_confirmed: 'Confirme seu e-mail antes de entrar. O link foi enviado quando você criou a conta.',
        user_banned: 'Esta conta está desativada. Entre em contato com o suporte.',
        signup_disabled: 'Novos cadastros estão desativados no momento.',
        email_provider_disabled: 'O login por e-mail e senha não está habilitado.',
        provider_disabled: 'O login com Google ainda não foi ativado no Supabase.',
        over_request_rate_limit: 'Muitas tentativas. Aguarde um pouco e tente novamente.',
        over_email_send_rate_limit: 'Muitos e-mails enviados. Aguarde alguns minutos e tente novamente.',
        same_password: 'A nova senha precisa ser diferente da atual.',
        unauthenticated: 'Sua sessão expirou. Entre de novo.'
    };
    if (errors[code]) return errors[code];
    if (message.includes('provider is not enabled')) return errors.provider_disabled;
    if (message.includes('invalid login credentials')) return errors.invalid_credentials;
    if (message.includes('email not confirmed')) return errors.email_not_confirmed;
    if (message.includes('access_denied') || message.includes('access denied')) return 'Login com Google cancelado.';
    if (message.includes('failed to fetch') || message.includes('network')) return 'Erro de conexão. Verifique sua internet.';
    return 'Erro desconhecido. Tente novamente';
}

// ========== CARREGAR DADOS DO FIREBASE ==========
async function loadUserData(userId) {
    try {
        console.log('📊 Carregando dados...');
        
        const categoriesSnap = await window.db.collection('users').doc(userId)
            .collection('categories').get();
        
        if (!categoriesSnap.empty) {
            DB.categories = categoriesSnap.docs.map(doc => ({
                id: doc.id,
                ...doc.data()
            }));
        } else {
            // Primeiro acesso (cadastro por e-mail confirmado ou login com Google): cria as categorias padrão.
            try {
                DB.categories = await seedDefaultCategories(userId);
            } catch (error) {
                console.warn('Não foi possível criar as categorias padrão:', error);
                DB.categories = DEFAULT_CATEGORIES.map(c => ({ ...c }));
            }
        }
        
        const transactionsSnap = await window.db.collection('users').doc(userId)
            .collection('transactions').get();
        
        DB.transactions = transactionsSnap.docs.map(doc => ({
            id: doc.id,
            userId: userId,
            ...doc.data()
        }));
        
        const budgetsSnap = await window.db.collection('users').doc(userId)
            .collection('budgets').get();
        
        DB.budgets = budgetsSnap.docs.map(doc => ({
            id: doc.id,
            userId: userId,
            ...doc.data()
        }));
        
        const goalsSnap = await window.db.collection('users').doc(userId)
            .collection('goals').get();
        
        DB.goals = goalsSnap.docs.map(doc => ({
            id: doc.id,
            userId: userId,
            ...doc.data()
        }));
        
        const investmentsSnap = await window.db.collection('users').doc(userId)
            .collection('investments').get();
        
        DB.investments = investmentsSnap.docs.map(doc => ({
            id: doc.id,
            userId: userId,
            ...doc.data()
        }));
        
        const cardsSnap = await window.db.collection('users').doc(userId)
            .collection('creditCards').get();
        
        DB.creditCards = cardsSnap.docs.map(doc => ({
            id: doc.id,
            userId: userId,
            ...doc.data()
        }));
        
        const billsSnap = await window.db.collection('users').doc(userId)
            .collection('monthlyBills').get();
        
        DB.monthlyBills = billsSnap.docs.map(doc => ({
            id: doc.id,
            userId: userId,
            ...doc.data()
        }));
        
        try {
            const cardsSnap = await window.db.collection('users').doc(userId).collection('cards').get();
            DB.cards = cardsSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        } catch (error) {
            DB.cards = [];
            console.warn('Configuração dos cartões indisponível:', error);
        }

        try {
            const recurringSnap = await window.db.collection('users').doc(userId)
                .collection('recurring').get();
            DB.recurring = recurringSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        } catch (error) {
            DB.recurring = [];
            console.warn('Lançamentos fixos indisponíveis (verifique a tabela user_documents no Supabase):', error);
        }

        console.log('✅ Dados carregados:', {
            transactions: DB.transactions.length,
            budgets: DB.budgets.length,
            goals: DB.goals.length,
            investments: DB.investments.length,
            creditCards: DB.creditCards.length,
            monthlyBills: DB.monthlyBills.length
        });
        
    } catch (error) {
        console.error('❌ Erro ao carregar dados:', error);
    }
}

// ========== NAVEGAÇÃO ==========
function showMainApp() {
    document.getElementById('login-page').classList.add('hidden');
    document.getElementById('register-page').classList.add('hidden');
    document.getElementById('main-app').classList.remove('hidden');
    
    if (DB.currentUser) {
        document.getElementById('user-name').textContent = DB.currentUser.name;
    }
    // Atalhos do app instalado: ./?action=transaction abre direto em Lançamentos.
    const action = new URLSearchParams(location.search).get('action');
    const shortcutPages = { transaction: 'transactions', dashboard: 'dashboard' };
    fillDefaultDates();
    navigateTo(shortcutPages[action] || 'dashboard');
    if (action) history.replaceState(null, '', location.pathname);
    if (action === 'transaction') {
        document.getElementById('transaction-form')?.closest('.card')?.scrollIntoView({ block: 'start' });
    }

    if (!navigator.onLine) {
        notify.warning('Você está offline. Seus dados serão carregados quando a conexão voltar.', 0);
    }
}

// Ao recuperar a conexão, recarrega os dados que podem não ter vindo offline.
window.addEventListener('online', async () => {
    if (!DB.currentUser || !window.auth?.currentUser) return;
    await loadUserData(window.auth.currentUser.uid);
    await syncRecurring().catch(error => console.error(error));
    refreshCurrentPage();
    notify.success('Conexão restabelecida. Dados atualizados.');
});

window.addEventListener('offline', () => {
    if (DB.currentUser) notify.warning('Sem conexão. Alterações só poderão ser salvas quando a internet voltar.');
});

function navigateTo(page) {
    document.querySelectorAll('.content-page').forEach(p => p.classList.add('hidden'));
    const pagEl = document.getElementById(`${page}-page`);
    if (pagEl) {
        pagEl.classList.remove('hidden');
    }
    
    document.querySelectorAll('.nav-item, .tab-item').forEach(item => {
        const isActive = item.dataset.page === page;
        item.classList.toggle('active', isActive);
        if (item.dataset.page) {
            if (isActive) item.setAttribute('aria-current', 'page');
            else item.removeAttribute('aria-current');
        }
    });
    if (typeof closeMenu === 'function') closeMenu();
    window.scrollTo({ top: 0 });

    switch(page) {
        case 'dashboard':
            updateDashboard();
            break;
        case 'transactions':
            updateTransactionsList();
            updateRecurringList();
            loadCategories();
            break;
        case 'reports':
            updateReports();
            break;
        case 'budgets':
            budgetMonthOffset = 0;
            updateBudgetsList();
            break;
        case 'goals':
            updateGoalsList();
            break;
        case 'investments':
            updateInvestmentsList();
            break;
        case 'credit-cards':
            updateCreditCardsList();
            break;
        case 'bills':
            updateBillsList();
            break;
        case 'settings':
            updateCategoriesList();
            loadCategories();
            break;
    }
}

// ========== TRANSAÇÕES ==========
async function handleAddTransaction(e) {
    e.preventDefault();

    const type = document.getElementById('transaction-type').value;
    const amount = parseAmount(document.getElementById('transaction-amount').value);
    const category = document.getElementById('transaction-category').value;
    const date = document.getElementById('transaction-date').value;
    const description = document.getElementById('transaction-description').value.trim();

    if (!type || !(amount > 0) || !category || !date) {
        notify.error('Preencha todos os campos obrigatórios');
        return;
    }

    const repeat = document.getElementById('transaction-recurring');
    if (repeat?.checked && !(editing.collection === 'transactions' && editing.id)) {
        try {
            const count = await createRecurring({ type, amount, category, date, description });
            document.getElementById('transaction-form').reset();
            fillDefaultDates();
            const day = parseLocalDate(date).getDate();
            notify.success(count
                ? `Lançamento fixo criado. Ele se repete todo dia ${day}${count > 1 ? ` (${count} meses lançados desde o início)` : ''}.`
                : `Lançamento fixo criado. O primeiro aparece em ${formatDate(date)}.`);
            EDITABLE.transactions.refresh();
            updateRecurringList();
        } catch (error) {
            console.error('Erro ao criar lançamento fixo:', error);
            notify.error(error?.code === 'permission-denied'
                ? 'O servidor recusou os lançamentos fixos. Confira a migração do Supabase (veja o README).'
                : 'Erro ao criar lançamento fixo.');
        }
        return;
    }

    try {
        const { created } = await saveRecord('transactions', { type, amount, category, date, description });
        notify.success(created ? 'Transação adicionada com sucesso!' : 'Transação atualizada!');
        EDITABLE.transactions.refresh();
    } catch (error) {
        console.error('Erro ao salvar transação:', error);
        notify.error('Erro ao salvar transação');
    }
}

function updateTransactionsList() {
    const container = document.getElementById('transactions-list');
    if (!container) return;

    updateFilterCategoryOptions();
    const now = new Date();
    const ref = new Date(now.getFullYear(), now.getMonth() + txMonthOffset, 1);
    const range = getPeriodRangeForMonth(ref.getFullYear(), ref.getMonth());
    const ledger = getLedger(txMonthOffset > 0 ? range.end : undefined);
    const monthList = ledger.filter(t => inPeriod(t.date, range));

    // Cabeçalho: totais do mês e carrossel de meses.
    const income = monthList.filter(t => t.type === 'income').reduce((sum, t) => sum + t.amount, 0);
    const expense = monthList.filter(t => t.type === 'expense').reduce((sum, t) => sum + t.amount, 0);
    const balance = round2(income - expense);
    document.getElementById('tx-income').textContent = formatCurrency(income);
    document.getElementById('tx-expense').textContent = formatCurrency(expense);
    const balanceEl = document.getElementById('tx-balance');
    balanceEl.textContent = `${balance < 0 ? '−' : ''}${formatCurrency(Math.abs(balance))}`;
    balanceEl.classList.toggle('is-negative', balance < 0);
    const monthName = (offset, short = false) => {
        const d = new Date(now.getFullYear(), now.getMonth() + txMonthOffset + offset, 1);
        const name = d.toLocaleDateString('pt-BR', { month: short ? 'short' : 'long' }).replace('.', '');
        return d.getFullYear() === now.getFullYear() ? name : `${name} ${String(d.getFullYear()).slice(2)}`;
    };
    document.getElementById('tx-month-label').textContent = monthName(0);
    document.querySelector('#tx-months .tx-month[data-month="prev"]').textContent = monthName(-1, true);
    document.querySelector('#tx-months .tx-month[data-month="next"]').textContent = monthName(1, true);
    document.querySelectorAll('#tx-months [data-month="next"]').forEach(b => { b.disabled = txMonthOffset >= HOME_MONTHS_AHEAD; });

    // Busca procura em todos os meses; sem busca, mostra só o mês escolhido.
    const searching = !!document.getElementById('filter-search')?.value.trim();
    const scope = document.getElementById('tx-scope');
    const base = searching ? ledger : monthList;
    const filtered = applyTransactionFilters(base);
    if (scope) {
        scope.classList.toggle('hidden', !searching);
        scope.textContent = searching ? `${filtered.length} resultado(s) em todos os meses` : '';
    }
    const filtersActive = searching || !!document.getElementById('filter-category')?.value;
    document.getElementById('filter-clear')?.classList.toggle('hidden', !filtersActive);

    // Abas com a contagem do mês.
    const tabCount = (tab) => applyTransactionFilters(base, tab).length;
    document.querySelectorAll('#tx-tabs [data-tab]').forEach(btn => {
        const tab = btn.dataset.tab;
        btn.setAttribute('aria-selected', String(tab === txTab));
        const label = { all: 'Geral', income: 'Entradas', expense: 'Saídas', card: 'Cartões', fixed: 'Fixos' }[tab];
        const n = tabCount(tab);
        btn.innerHTML = `${label}${n ? ` <span class="tx-tab-count">${n}</span>` : ''}`;
    });

    if (ledger.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-receipt"></i>
                <p>Nenhum lançamento ainda</p>
                <button class="btn btn-primary btn-sm" type="button" data-goto="transactions">Fazer o primeiro lançamento</button>
            </div>`;
        return;
    }
    if (filtered.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-${searching || filtersActive ? 'filter' : 'calendar'}"></i>
                <p>${searching || filtersActive ? 'Nada encontrado com esses filtros.' : `Nenhum lançamento ${txTab === 'all' ? '' : 'desse tipo '}em ${monthName(0)}.`}</p>
            </div>`;
        return;
    }

    // Agrupado por dia, do mais recente para o mais antigo. Mostra 30 por vez.
    const ordered = sortByDate(filtered).reverse();
    const visible = ordered.slice(0, transactionsLimit);
    const groups = [];
    visible.forEach(t => {
        const last = groups[groups.length - 1];
        if (last && last.date === t.date) last.items.push(t);
        else groups.push({ date: t.date, items: [t] });
    });

    const dayTitle = (iso) => {
        const d = parseLocalDate(iso);
        const weekday = d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
        const rest = d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
        return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)}., ${rest}`;
    };

    const kindOf = (t) => {
        if (t.virtual === 'card') return { label: t.instCount > 1 ? `Parcelado ${t.instNumber}/${t.instCount}` : 'À vista', badge: 'credit-card' };
        if (t.seriesId) return { label: 'Fixo', badge: 'rotate' };
        if (t.billId) return { label: 'Conta paga', badge: 'file-invoice' };
        return { label: 'Único', badge: '' };
    };

    const row = (t) => {
        const kind = kindOf(t);
        const badge = kind.badge ? `<span class="cat-badge kind"><i class="fas fa-${kind.badge}"></i></span>` : '';
        const title = t.virtual === 'card' ? t.title : (t.description || t.category);
        const sub = [t.category, t.cardName].filter(Boolean).map(escapeHTML).join(' · ');
        const actions = t.virtual === 'card'
            ? `<div class="item-actions"><button type="button" class="tag-btn" data-goto="credit-cards"><i class="fas fa-credit-card" aria-hidden="true"></i> Ver compra</button></div>`
            : itemActions('transactions', t.id);
        return `
            <li class="tx-row" tabindex="0">
                ${catIcon([t.category, title], { type: t.type, badge, brandText: [title, t.description] })}
                <div class="tx-text">
                    <span class="tx-title">${escapeHTML(title)}</span>
                    <span class="tx-sub">${sub}</span>
                </div>
                <div class="tx-end">
                    <span class="tx-amount ${t.type}">${t.type === 'income' ? '+' : '−'}${formatCurrency(t.amount)}</span>
                    <span class="tx-kind">${kind.label}</span>
                </div>
                <div class="tx-actions">${actions}</div>
            </li>`;
    };

    container.innerHTML = groups.map(g => {
        const total = round2(g.items.reduce((sum, t) => sum + (t.type === 'income' ? t.amount : -t.amount), 0));
        return `
        <section class="tx-day">
            <h4 class="tx-day-title"><span>${dayTitle(g.date)}</span><span class="tx-day-total ${total < 0 ? 'expense' : 'income'}">${total < 0 ? '−' : '+'}${formatCurrency(Math.abs(total))}</span></h4>
            <ul class="tx-list">${g.items.map(row).join('')}</ul>
        </section>`;
    }).join('');

    if (ordered.length > visible.length) {
        container.insertAdjacentHTML('beforeend', `
            <div class="list-more">
                <button type="button" class="btn btn-ghost" id="transactions-more">
                    Mostrar mais (${ordered.length - visible.length} restantes)
                </button>
            </div>`);
        document.getElementById('transactions-more').addEventListener('click', () => {
            transactionsLimit += 30;
            updateTransactionsList();
        });
    }
}

function normalizeText(value) {
    return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function applyTransactionFilters(list, tab = txTab) {
    const search = normalizeText(document.getElementById('filter-search')?.value.trim());
    const category = document.getElementById('filter-category')?.value || '';
    const byTab = {
        all: () => true,
        income: t => t.type === 'income',
        expense: t => t.type === 'expense',
        card: t => t.virtual === 'card',
        fixed: t => !!t.seriesId
    }[tab] || (() => true);

    return list.filter(t =>
        byTab(t) &&
        (!category || t.category === category) &&
        (!search || normalizeText(`${t.description} ${t.category} ${t.cardName || ''}`).includes(search))
    );
}

function updateFilterCategoryOptions() {
    const select = document.getElementById('filter-category');
    if (!select) return;
    const current = select.value;
    const names = [...new Set([...DB.categories.map(c => c.name), ...getLedger().map(t => t.category)])]
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b, 'pt-BR'));
    select.innerHTML = '<option value="">Todas as categorias</option>';
    names.forEach(name => {
        const option = document.createElement('option');
        option.value = name;
        option.textContent = name;
        select.appendChild(option);
    });
    select.value = names.includes(current) ? current : '';
}

function setupTransactionFilters() {
    const refresh = () => { transactionsLimit = 30; updateTransactionsList(); };
    document.getElementById('filter-search')?.addEventListener('input', refresh);
    document.getElementById('filter-category')?.addEventListener('change', refresh);
    document.getElementById('filter-clear')?.addEventListener('click', () => {
        document.getElementById('filter-search').value = '';
        document.getElementById('filter-category').value = '';
        refresh();
    });
    document.getElementById('tx-tabs')?.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-tab]');
        if (!btn) return;
        txTab = btn.dataset.tab;
        refresh();
    });
    document.getElementById('tx-months')?.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-month]');
        if (!btn || btn.disabled) return;
        txMonthOffset = Math.min(HOME_MONTHS_AHEAD, txMonthOffset + (btn.dataset.month === 'next' ? 1 : -1));
        refresh();
    });
    const toggle = document.getElementById('tx-toggle-tools');
    toggle?.addEventListener('click', () => {
        const tools = document.getElementById('tx-tools');
        const open = tools.classList.toggle('hidden') === false;
        toggle.setAttribute('aria-expanded', String(open));
        toggle.classList.toggle('is-active', open);
        if (open) document.getElementById('filter-search')?.focus();
    });
    // No celular, tocar no lançamento mostra editar/excluir.
    document.getElementById('transactions-list')?.addEventListener('click', (e) => {
        if (e.target.closest('button, a')) return;
        const row = e.target.closest('.tx-row');
        if (!row) return;
        const wasOpen = row.classList.contains('is-open');
        document.querySelectorAll('.tx-row.is-open').forEach(r => r.classList.remove('is-open'));
        if (!wasOpen) row.classList.add('is-open');
    });
}


// ========== ÍCONES DE CATEGORIA ==========
// Ícone e cor de cada categoria (e de contas comuns pelo nome), usados nas listas.
const CATEGORY_LOOK = {
    'salário': ['wallet', 1], 'freelance': ['laptop-code', 2], 'investimentos': ['chart-line', 3],
    'alimentação': ['utensils', 4], 'mercado': ['cart-shopping', 4], 'transporte': ['car-side', 5],
    'moradia': ['house', 6], 'saúde': ['heart-pulse', 7], 'educação': ['graduation-cap', 8],
    'lazer': ['champagne-glasses', 9], 'compras': ['bag-shopping', 10], 'contas': ['bolt', 11],
    'aluguel': ['house', 6], 'condomínio': ['building', 6], 'luz': ['lightbulb', 11], 'energia': ['lightbulb', 11],
    'água': ['droplet', 3], 'internet': ['wifi', 2], 'telefone': ['mobile-screen', 2], 'celular': ['mobile-screen', 2],
    'gás': ['fire-flame-simple', 9], 'plano de saúde': ['heart-pulse', 7], 'academia': ['dumbbell', 7],
    'escola': ['graduation-cap', 8], 'faculdade': ['graduation-cap', 8], 'tv/streaming': ['tv', 9], 'streaming': ['tv', 9],
    'cartão': ['credit-card', 10], 'seguro': ['shield-halved', 5], 'pets': ['paw', 9], 'viagem': ['plane', 2]
};

function categoryLook(...names) {
    for (const name of names) {
        const key = String(name || '').trim().toLowerCase();
        if (!key) continue;
        if (CATEGORY_LOOK[key]) return CATEGORY_LOOK[key];
        const partial = Object.keys(CATEGORY_LOOK).find(k => key.startsWith(k) || key.includes(k));
        if (partial) return CATEGORY_LOOK[partial];
    }
    // Categoria criada pelo usuário: cor fixa a partir do nome.
    const seed = String(names.find(Boolean) || '?');
    const hash = [...seed].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
    return ['tag', (hash % 11) + 1];
}

// <span> com o ícone redondo da categoria. type 'income' usa o verde de entrada.
// Se o texto citar uma marca conhecida (Netflix, Uber, Nubank…), mostra a logo dela.
function catIcon(names, { type, size = '', badge = '', brandText } = {}) {
    if (typeof findBrand === 'function') {
        const brand = findBrand(brandText !== undefined ? brandText : [].concat(names).slice(1));
        if (brand) return brandTile(brand, { size, badge });
    }
    const [icon, tone] = categoryLook(...[].concat(names));
    const toneClass = type === 'income' && tone > 3 ? 'tone-income' : `tone-${tone}`;
    return `<span class="cat-icon ${toneClass} ${size}" aria-hidden="true"><i class="fas fa-${icon}"></i>${badge}</span>`;
}

// ========== DASHBOARD ==========
function updateDashboard() {
    const monthMode = currentFilter === 'month';
    if (!monthMode) homeMonthOffset = 0;
    const range = homeRange();
    const totals = calculateTotals(homeTransactions());
    const period = getPeriodInfo(homeMonthOffset);
    // Mês futuro: ainda não há lançamentos, então o destaque mostra a previsão
    // (fixos e contas a vencer + parcelas do cartão).
    const future = monthMode && homeMonthOffset > 0;
    if (future) {
        const pending = getMonthPending();
        totals.income = round2(totals.income + pending.receive);
        totals.expense = round2(totals.expense + pending.pay);
        totals.balance = round2(totals.income - totals.expense);
    }
    const negative = totals.balance < 0;
    updateHomeMonthNav();

    // Destaque: quanto sobrou (ou faltou) no período escolhido.
    const label = document.getElementById('hero-label');
    if (label) label.textContent = future
        ? `${negative ? 'Vai faltar' : 'Vai sobrar'} ${period.phrase}`
        : `${negative ? 'Faltou' : 'Sobrou'} ${period.phrase}`;
    const figures = document.querySelectorAll('.hero-figures dt');
    if (figures.length >= 2) {
        figures[0].textContent = future ? 'Vai entrar' : 'Entrou';
        figures[1].textContent = future ? 'Vai sair' : 'Saiu';
    }

    const amount = document.getElementById('total-balance');
    // "R$" menor que o número, para o valor ser o que se lê primeiro.
    const [symbol, number] = formatCurrency(Math.abs(totals.balance)).split(/\s/);
    amount.innerHTML = `<span class="hero-currency">${symbol}</span>${number}`;
    amount.classList.toggle('is-negative', negative);

    document.getElementById('total-income').textContent = formatCurrency(totals.income);
    document.getElementById('total-expense').textContent = formatCurrency(totals.expense);

    const spentRatio = totals.income > 0 ? totals.expense / totals.income : (totals.expense > 0 ? 1 : 0);
    document.getElementById('expense-percentage').textContent =
        future && totals.income > 0 ? `Previsto: ${Math.round(spentRatio * 100)}% do que entrar vai sair`
        : totals.income > 0 ? `${Math.round(spentRatio * 100)}% do que entrou já saiu`
        : totals.expense > 0 ? 'Nenhuma entrada registrada no período'
        : 'Nenhum lançamento no período';

    // Guardado em metas no período: separado do que sobrou, sem contar como gasto.
    const saved = getSavedInGoals(range);
    const savedFigure = document.getElementById('saved-figure');
    if (savedFigure) {
        savedFigure.classList.toggle('hidden', DB.goals.length === 0);
        savedFigure.querySelector('dt').textContent = saved < 0 ? 'Retirado de metas' : 'Guardado em metas';
        document.getElementById('total-saved').textContent = formatCurrency(Math.abs(saved));
    }
    const free = document.getElementById('hero-free');
    if (free) {
        free.classList.toggle('hidden', saved <= 0 || negative);
        free.textContent = saved <= totals.balance
            ? `${formatCurrency(totals.balance - saved)} livres depois de guardar ${formatCurrency(saved)} nas metas`
            : `Você guardou ${formatCurrency(saved)} nas metas, mais do que sobrou ${period.phrase}`;
    }

    const bar = document.getElementById('hero-bar');
    const spent = document.getElementById('hero-bar-spent');
    const savedBar = document.getElementById('hero-bar-saved');
    if (savedBar) {
        const spentPct = Math.min(spentRatio, 1) * 100;
        const savedPct = totals.income > 0 && saved > 0 ? Math.min((saved / totals.income) * 100, 100 - spentPct) : 0;
        savedBar.style.left = `${spentPct}%`;
        savedBar.style.width = `${savedPct}%`;
    }
    if (bar && spent) {
        spent.style.width = `${Math.min(spentRatio, 1) * 100}%`;
        bar.classList.toggle('is-over', spentRatio > 1);
        bar.classList.toggle('is-empty', totals.income === 0 && totals.expense === 0);
        bar.setAttribute('aria-label', totals.income === 0 && totals.expense === 0
            ? 'Sem lançamentos no período'
            : `Saiu ${formatCurrency(totals.expense)} de ${formatCurrency(totals.income)} que entrou`);
    }

    updateCategoryBreakdown();
    updateHomeChips(totals);
    updatePendingAndBills(totals);
    updateRecentTransactions();
    updateGoalsPreview();

    if (typeof updateAllCharts === 'function') {
        updateAllCharts();
    }

    if (typeof runAllNotificationChecks === 'function') {
        runAllNotificationChecks();
    }

    checkBillsAlerts();
}

// Texto do período atual ("este mês" vira "em novembro", etc.).
function getPeriodInfo(monthOffset = 0) {
    const now = new Date();
    switch (currentFilter) {
        case 'week': return { phrase: 'nos últimos 7 dias' };
        case 'month': {
            const ref = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
            const sameYear = ref.getFullYear() === now.getFullYear();
            return { phrase: `em ${ref.toLocaleDateString('pt-BR', sameYear ? { month: 'long' } : { month: 'long', year: 'numeric' })}` };
        }
        case 'year': return { phrase: `em ${now.getFullYear()}` };
        default: return { phrase: 'desde o início' };
    }
}

// Lista "Para onde foi o dinheiro": categorias de despesa do período, da maior para a menor.
function updateCategoryBreakdown() {
    const container = document.getElementById('category-breakdown');
    if (!container) return;

    const totals = {};
    homeTransactions()
        .filter(t => t.type === 'expense')
        .forEach(t => { totals[t.category] = (totals[t.category] || 0) + t.amount; });

    const rows = Object.entries(totals).sort((a, b) => b[1] - a[1]);
    if (rows.length === 0) {
        container.innerHTML = `
            <div class="empty-state compact">
                <p>Nenhuma despesa neste período.</p>
                <button class="btn btn-ghost btn-sm" type="button" data-goto="transactions">Lançar despesa</button>
            </div>`;
        return;
    }

    const total = rows.reduce((sum, [, v]) => sum + v, 0);
    const top = rows.slice(0, 5);
    const rest = rows.slice(5).reduce((sum, [, v]) => sum + v, 0);
    if (rest > 0) top.push(['Outras', rest]);

    // Rosca em CSS (conic-gradient): cada fatia usa a mesma cor do ponto na lista.
    let acc = 0;
    const slices = top.map(([, value], i) => {
        const from = (acc / total) * 100;
        acc += value;
        return `var(--chart-${i + 1}) ${from.toFixed(2)}% ${((acc / total) * 100).toFixed(2)}%`;
    });
    const [symbol, number] = formatCurrency(total).split(/\s/);

    container.innerHTML = `
        <div class="donut-wrap">
            <div class="donut" style="background: conic-gradient(${slices.join(', ')})" role="img"
                 aria-label="Total gasto ${formatCurrency(total)}, dividido em ${top.length} categorias">
                <div class="donut-hole">
                    <span class="donut-label">Total gasto</span>
                    <span class="donut-value"><small>${symbol}</small> ${number}</span>
                </div>
            </div>
        </div>
        <ul class="breakdown">${top.map(([name, value], i) => {
            const share = (value / total) * 100;
            return `
            <li class="breakdown-row">
                <div class="breakdown-head">
                    <span class="breakdown-name"><span class="breakdown-dot" style="background: var(--chart-${i + 1})" aria-hidden="true"></span>${escapeHTML(name)}</span>
                    <span class="breakdown-value">${formatCurrency(value)}</span>
                </div>
                <div class="breakdown-track"><span style="width:${share}%; background: var(--chart-${i + 1})"></span></div>
                <span class="breakdown-share">${share.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% dos gastos</span>
            </li>`;
        }).join('')}</ul>`;
}

function isDashboardVisible() {
    const page = document.getElementById('dashboard-page');
    return !!page && !page.classList.contains('hidden');
}

// Setas "‹ Dezembro 2026 ›" no topo do Início (só no modo mês).
function updateHomeMonthNav() {
    const nav = document.getElementById('home-month-nav');
    if (!nav) return;
    const monthMode = currentFilter === 'month';
    nav.classList.toggle('hidden', !monthMode);
    if (!monthMode) return;
    const ref = homeMonthRef();
    nav.querySelector('.month-label').textContent =
        `${ref.toLocaleDateString('pt-BR', { month: 'long' })} ${ref.getFullYear()}`;
    nav.querySelector('[data-month="next"]').disabled = homeMonthOffset >= HOME_MONTHS_AHEAD;
    const select = document.getElementById('filter-period');
    const option = select?.querySelector('option[value="month"]');
    if (option) option.textContent = homeMonthOffset === 0 ? 'Este mês' : 'Mês';
}

// Total de despesas de um mês (offset em relação ao atual), incluindo parcelas previstas.
// Com upToDay, soma só até esse dia do mês (para comparar o mês atual, ainda em andamento).
function monthExpenseTotal(monthOffset, upToDay) {
    const now = new Date();
    const range = getPeriodRangeForMonth(now.getFullYear(), now.getMonth() + monthOffset);
    if (upToDay) range.end = new Date(range.start.getFullYear(), range.start.getMonth(), Math.min(upToDay, range.end.getDate()));
    return round2(getLedger(monthOffset > 0 ? range.end : undefined)
        .filter(t => t.type === 'expense' && inPeriod(t.date, range))
        .reduce((sum, t) => sum + t.amount, 0));
}

function getPeriodRangeForMonth(year, month) {
    return { start: new Date(year, month, 1), end: new Date(year, month + 1, 0) };
}

// Etiquetas abaixo do destaque: variação das despesas e previsão de fim de mês.
function updateHomeChips(totals) {
    const box = document.getElementById('hero-chips');
    if (!box) return;
    const chips = [];

    if (currentFilter === 'month') {
        // Mês atual ainda não acabou: compara com o mês anterior até o mesmo dia.
        const partial = homeMonthOffset === 0;
        const previous = monthExpenseTotal(homeMonthOffset - 1, partial ? new Date().getDate() : undefined);
        if (homeMonthOffset <= 0 && previous > 0 && totals.expense > 0) {
            const change = Math.round(((totals.expense - previous) / previous) * 100);
            const up = change > 0;
            const versus = partial ? `até dia ${new Date().getDate()} do mês anterior` : 'mês anterior';
            const text = change === 0
                ? 'Despesas iguais às do mês anterior'
                : `Despesas ${up ? '+' : '−'}${Math.abs(change)}% vs ${versus}`;
            chips.push(`<span class="hero-chip ${change === 0 ? '' : up ? 'is-up' : 'is-down'}">${text}</span>`);
        }

        if (homeMonthOffset === 0) {
            const pending = getMonthPending();
            if (pending.pay > 0 || pending.receive > 0) {
                const forecast = round2(totals.balance + pending.receive - pending.pay);
                chips.push(`<span class="hero-chip is-forecast" title="O que sobrou, mais o que falta receber, menos o que falta pagar">
                    Previsão para o fim do mês: <strong>${forecast < 0 ? '−' : ''}${formatCurrency(Math.abs(forecast))}</strong></span>`);
            }
        }
    }
    box.innerHTML = chips.join('');
    box.classList.toggle('hidden', chips.length === 0);
}

// Itens do mês mostrado: contas mensais e lançamentos fixos, pendentes ou concluídos.
function getMonthItems() {
    const ref = homeMonthRef();
    const year = ref.getFullYear();
    const month = ref.getMonth();
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const isCurrent = homeMonthOffset === 0;
    const items = [];

    DB.monthlyBills.forEach(bill => {
        const due = new Date(year, month, Math.min(bill.dueDay, daysInMonth(year, month)));
        const payment = (bill.payments || []).find(p => p.month === month && p.year === year);
        if (payment) {
            items.push({
                kind: 'bill', id: bill.id, title: bill.type, notes: bill.notes, sub: billCategory(bill), done: true,
                amount: Number(payment.amount) || bill.amount,
                date: payment.paidAt ? new Date(payment.paidAt) : due, dateLabel: 'Pago'
            });
            return;
        }
        if (homeMonthOffset < 0) return; // mês passado sem pagamento registrado: não há como saber.
        const days = Math.round((due - today) / 86400000);
        let status = '';
        if (isCurrent && days < 0) status = 'overdue';
        else if (isCurrent && days <= 3) status = 'soon';
        items.push({
            kind: 'bill', id: bill.id, title: bill.type, notes: bill.notes, sub: billCategory(bill), done: false,
            amount: bill.amount, date: due, status, days, canPay: isCurrent
        });
    });

    DB.recurring.filter(series => series.type === 'expense').forEach(series => {
        const start = parseLocalDate(series.startDate);
        if (isNaN(start)) return;
        const date = occurrenceDate(series, year, month);
        const key = monthKeyOf(date);
        if (key < monthKeyOf(start) || (series.skipped || []).includes(key)) return;
        const tx = DB.transactions.find(t => t.seriesId === series.id && monthKeyOf(parseLocalDate(t.date)) === key);
        if (tx) {
            items.push({ kind: 'fixed', title: tx.description || tx.category, sub: tx.category, done: true,
                amount: tx.amount, date: parseLocalDate(tx.date), dateLabel: 'Lançado' });
        } else if (date > today) {
            items.push({ kind: 'fixed', title: series.description || series.category, sub: `${series.category} · fixo`,
                done: false, amount: series.amount, date, status: '', days: Math.round((date - today) / 86400000) });
        }
    });

    return items;
}

// Quanto falta pagar, receber e quanto vence no cartão no mês mostrado.
function getMonthPending() {
    const ref = homeMonthRef();
    const year = ref.getFullYear();
    const month = ref.getMonth();
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const pay = homeMonthOffset < 0 ? 0 : getMonthItems().filter(i => !i.done).reduce((sum, i) => sum + i.amount, 0);

    let receive = 0;
    if (homeMonthOffset >= 0) {
        DB.recurring.filter(series => series.type === 'income').forEach(series => {
            const start = parseLocalDate(series.startDate);
            if (isNaN(start)) return;
            const date = occurrenceDate(series, year, month);
            const key = monthKeyOf(date);
            if (key < monthKeyOf(start) || (series.skipped || []).includes(key)) return;
            const created = DB.transactions.some(t => t.seriesId === series.id && monthKeyOf(parseLocalDate(t.date)) === key);
            if (!created && date > today) receive += series.amount;
        });
    }

    let cards = 0;
    DB.creditCards.forEach(card => getInstallments(card).forEach(inst => {
        const d = parseLocalDate(inst.date);
        if (d.getFullYear() === year && d.getMonth() === month) cards += inst.amount;
    }));

    return { pay: round2(pay), receive: round2(receive), cards: round2(cards) };
}

const shortDay = (date) => date.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', '');

function updatePendingAndBills() {
    const strip = document.getElementById('pending-strip');
    const card = document.getElementById('month-bills-card');
    const list = document.getElementById('month-bills');
    const monthMode = currentFilter === 'month';

    if (strip) {
        strip.classList.toggle('hidden', !monthMode || homeMonthOffset < 0);
        if (monthMode && homeMonthOffset >= 0) {
            const pending = getMonthPending();
            document.getElementById('pending-pay').textContent = formatCurrency(pending.pay);
            document.getElementById('pending-receive').textContent = formatCurrency(pending.receive);
            document.getElementById('pending-cards').textContent = formatCurrency(pending.cards);
        }
    }

    if (!card || !list) return;
    card.classList.toggle('hidden', !monthMode);
    if (!monthMode) return;

    const items = getMonthItems();
    if (items.length === 0) {
        list.innerHTML = `
            <div class="empty-state compact">
                <p>${homeMonthOffset < 0 ? 'Nenhuma conta paga neste mês.' : 'Cadastre aluguel, luz, internet e outras contas para ver valor e vencimento aqui.'}</p>
                ${homeMonthOffset < 0 ? '' : '<button class="btn btn-ghost btn-sm" type="button" data-goto="bills">Cadastrar conta</button>'}
            </div>`;
        return;
    }

    const pending = items.filter(i => !i.done).sort((a, b) => a.date - b.date);
    const done = items.filter(i => i.done).sort((a, b) => b.date - a.date);
    const totalPending = pending.reduce((s, i) => s + i.amount, 0);
    const totalDone = done.reduce((s, i) => s + i.amount, 0);

    const statusText = (i) => {
        if (i.status === 'overdue') return `<span class="bill-status danger">Atrasada</span>`;
        if (i.status === 'soon') return `<span class="bill-status warning">${i.days === 0 ? 'Vence hoje' : i.days === 1 ? 'Vence amanhã' : `Em ${i.days} dias`}</span>`;
        return '';
    };

    const row = (i) => `
        <li class="due-row ${i.done ? 'is-done' : ''}">
            ${catIcon([i.title, i.sub], { brandText: [i.title, i.notes], badge: `<span class="cat-badge ${i.done ? 'is-done' : i.status === 'overdue' ? 'is-late' : ''}"><i class="fas fa-${i.done ? 'check' : 'clock'}"></i></span>` })}
            <div class="due-text">
                <span class="due-title">${escapeHTML(i.title)}</span>
                <span class="due-sub">${escapeHTML(i.sub)}</span>
            </div>
            <div class="due-end">
                <span class="due-date">${i.done ? `${i.dateLabel} ${shortDay(i.date)}` : `Vence ${shortDay(i.date)}`}</span>
                <span class="due-amount">${formatCurrency(i.amount)}</span>
                ${!i.done ? statusText(i) : ''}
                ${i.canPay ? `<button type="button" class="btn-mark-paid" data-pay-bill="${escapeHTML(i.id)}" aria-label="Pagar ${escapeHTML(i.title)}" title="Marcar como pago"><i class="fas fa-check"></i> Pagar</button>` : ''}
            </div>
        </li>`;

    list.innerHTML = `
        <div class="due-summary">
            <div><span class="due-summary-label">A pagar</span><span class="due-summary-value expense">${formatCurrency(totalPending)}</span></div>
            <div><span class="due-summary-label">Pago</span><span class="due-summary-value">${formatCurrency(totalDone)}</span></div>
            <div><span class="due-summary-label">Contas</span><span class="due-summary-value">${items.length}</span></div>
        </div>
        ${pending.length ? `<ul class="due-list">${pending.map(row).join('')}</ul>` : ''}
        ${done.length ? `<h4 class="due-group">Concluídas</h4><ul class="due-list">${done.map(row).join('')}</ul>` : ''}`;
}

function updateRecentTransactions() {
    const container = document.getElementById('recent-transactions');
    if (!container) return;

    const transactions = sortByDate(getLedger()).slice(-6).reverse();

    if (transactions.length === 0) {
        container.innerHTML = `
            <div class="empty-state compact">
                <p>Nenhum lançamento ainda.</p>
                <button class="btn btn-ghost btn-sm" type="button" data-goto="transactions">Fazer o primeiro lançamento</button>
            </div>`;
        return;
    }

    container.innerHTML = `<ul class="mini-list">${transactions.map(t => `
        <li class="mini-row">
            ${catIcon([t.category, t.description], { type: t.type, size: 'sm', brandText: [t.title || t.description] })}
            <div class="mini-text">
                <span class="mini-title">${escapeHTML(t.description || t.category)}</span>
                <span class="mini-sub">${escapeHTML(t.category)}</span>
            </div>
            <div class="mini-end">
                <span class="mini-amount ${t.type}">${t.type === 'income' ? '+' : '−'} ${formatCurrency(t.amount)}</span>
                <span class="mini-sub">${formatShortDate(t.date)}</span>
            </div>
        </li>`).join('')}</ul>`;
}

function formatShortDate(value) {
    return parseLocalDate(value).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', '');
}

function calculateTotals(filtered = getFilteredTransactions()) {
    const income = filtered.filter(t => t.type === 'income').reduce((sum, t) => sum + t.amount, 0);
    const expense = filtered.filter(t => t.type === 'expense').reduce((sum, t) => sum + t.amount, 0);
    return { income, expense, balance: income - expense };
}

// Intervalo de datas do período escolhido no Início (null = tudo).
function getPeriodRange(monthOffset = 0) {
    const now = new Date();
    switch (currentFilter) {
        case 'week':
            return { start: new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6), end: new Date(now.getFullYear(), now.getMonth(), now.getDate()) };
        case 'month':
            return { start: new Date(now.getFullYear(), now.getMonth() + monthOffset, 1), end: new Date(now.getFullYear(), now.getMonth() + monthOffset + 1, 0) };
        case 'year':
            return { start: new Date(now.getFullYear(), 0, 1), end: new Date(now.getFullYear(), 11, 31) };
        default:
            return null;
    }
}

function inPeriod(dateValue, range = getPeriodRange()) {
    if (!range) return true;
    const d = parseLocalDate(dateValue);
    return d >= range.start && d <= range.end;
}

function getFilteredTransactions(range = getPeriodRange()) {
    return getLedger().filter(t => inPeriod(t.date, range));
}

// Período do Início: no modo "mês" segue o mês escolhido nas setas.
function homeRange() {
    return getPeriodRange(currentFilter === 'month' ? homeMonthOffset : 0);
}

// Primeiro dia do mês mostrado no Início.
function homeMonthRef() {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth() + homeMonthOffset, 1);
}

// Lançamentos do período do Início. Em meses futuros entram as parcelas do cartão já previstas.
function homeTransactions() {
    const range = homeRange();
    const until = range && homeMonthOffset > 0 ? range.end : undefined;
    return getLedger(until).filter(t => inPeriod(t.date, range));
}

// Total guardado em metas no período (depósitos menos retiradas).
// Guardar não é gasto: esse valor não entra em "Saiu", só mostra quanto do que sobrou foi separado.
function getSavedInGoals(range = getPeriodRange()) {
    return round2(DB.goals.reduce((sum, g) =>
        sum + (g.deposits || []).filter(d => inPeriod(d.date, range)).reduce((s2, d) => s2 + (Number(d.amount) || 0), 0), 0));
}

// ========== ORÇAMENTOS ==========
async function handleAddBudget(e) {
    e.preventDefault();

    const category = document.getElementById('budget-category').value.trim();
    const amount = parseAmount(document.getElementById('budget-amount').value);

    if (!category || !(amount > 0)) {
        notify.error('Preencha todos os campos');
        return;
    }

    try {
        const { created } = await saveRecord('budgets', { category, amount });
        notify.success(created ? 'Orçamento adicionado com sucesso!' : 'Orçamento atualizado!');
        EDITABLE.budgets.refresh();
    } catch (error) {
        console.error('Erro ao salvar orçamento:', error);
        notify.error('Erro ao salvar orçamento');
    }
}

function updateBudgetsList() {
    const container = document.getElementById('budgets-list');
    if (!container) return;

    if (DB.budgets.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-wallet"></i>
                <p>Nenhum orçamento definido. Escolha uma categoria e um limite por mês.</p>
            </div>
        `;
        return;
    }

    const now = new Date();
    const ref = new Date(now.getFullYear(), now.getMonth() + budgetMonthOffset, 1);
    const monthLabel = ref.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    const isCurrent = budgetMonthOffset === 0;

    // Navegação entre meses (só até o mês atual).
    const nav = document.getElementById('budgets-month-nav');
    if (nav) {
        nav.querySelector('.month-label').textContent = monthLabel;
        nav.querySelector('[data-month="next"]').disabled = isCurrent;
    }
    const note = document.getElementById('budgets-month-note');
    if (note) note.textContent = isCurrent
        ? 'Gastos deste mês, incluindo as parcelas do cartão que vencem nele.'
        : `Gastos de ${monthLabel}. Os limites são os de hoje.`;

    // Média dos 3 meses anteriores ao mês exibido, para comparar.
    // Considera só meses a partir do primeiro lançamento, para não puxar a média para baixo.
    const ledgerDates = getLedger().map(t => parseLocalDate(t.date)).filter(d => !isNaN(d));
    const firstMonth = ledgerDates.length
        ? new Date(Math.min(...ledgerDates.map(d => new Date(d.getFullYear(), d.getMonth(), 1).getTime())))
        : null;
    const previousAverage = (category) => {
        let sum = 0, months = 0;
        for (let i = 1; i <= 3; i++) {
            const month = new Date(ref.getFullYear(), ref.getMonth() - i, 1);
            if (!firstMonth || month < firstMonth) break;
            sum += getMonthSpending(category, month);
            months++;
        }
        return months ? sum / months : 0;
    };

    container.innerHTML = DB.budgets.map(b => {
        const spent = getMonthSpending(b.category, ref);
        const percentage = b.amount > 0 ? (spent / b.amount) * 100 : 0;
        const status = percentage >= 100 ? 'danger' : percentage >= 80 ? 'warning' : 'success';
        const left = b.amount - spent;
        const average = previousAverage(b.category);
        const diff = average > 0 ? Math.round(((spent - average) / average) * 100) : null;

        return `
            <div class="budget-item">
                <div class="budget-header">
                    <h4 class="budget-name">${escapeHTML(b.category)}</h4>
                    <div class="item-header-right">
                        <span class="budget-percentage ${status}">${Math.round(percentage)}%</span>
                        ${itemActions('budgets', b.id)}
                    </div>
                </div>
                <div class="progress-bar">
                    <div class="progress-fill ${status}" style="width: ${Math.min(percentage, 100)}%"></div>
                </div>
                <div class="budget-info">
                    <span>${formatCurrency(spent)} de ${formatCurrency(b.amount)}</span>
                    <span class="${left < 0 ? 'expense' : ''}">${left >= 0 ? `${isCurrent ? 'Restam' : 'Sobraram'} ${formatCurrency(left)}` : `Passou ${formatCurrency(-left)}`}</span>
                </div>
                ${average > 0 ? `<p class="budget-compare">Média dos meses anteriores: ${formatCurrency(average)}${diff !== null && diff !== 0 ? ` <span class="${diff > 0 ? 'expense' : 'income'}">(${diff > 0 ? '+' : ''}${diff}%)</span>` : ''}</p>` : ''}
            </div>
        `;
    }).join('');
}

// Continua no próximo bloco...

// ========== METAS ==========
async function handleAddGoal(e) {
    e.preventDefault();

    const name = document.getElementById('goal-name').value.trim();
    const targetAmount = parseAmount(document.getElementById('goal-amount').value);
    const currentRaw = document.getElementById('goal-current')?.value ?? '';
    const currentAmount = currentRaw === '' ? 0 : parseAmount(currentRaw);
    const deadline = document.getElementById('goal-deadline').value;

    if (!name || !(targetAmount > 0) || !deadline || !(currentAmount >= 0)) {
        notify.error('Preencha todos os campos');
        return;
    }

    try {
        const { created } = await saveRecord('goals', { name, targetAmount, currentAmount, deadline });
        notify.success(created ? 'Meta criada com sucesso!' : 'Meta atualizada!');
        EDITABLE.goals.refresh();
    } catch (error) {
        console.error('Erro ao salvar meta:', error);
        notify.error('Erro ao salvar meta');
    }
}

function updateGoalsList() {
    const container = document.getElementById('goals-list');
    if (!container) return;
    
    if (DB.goals.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-bullseye"></i>
                <p>Nenhuma meta definida</p>
            </div>
        `;
        return;
    }

    const monthRange = { start: new Date(new Date().getFullYear(), new Date().getMonth(), 1), end: new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0) };
    const note = document.getElementById('goals-month-note');
    if (note) {
        const savedMonth = getSavedInGoals(monthRange);
        note.textContent = savedMonth > 0
            ? `Guardado em ${currentMonthName()}: ${formatCurrency(savedMonth)}. Esse valor não conta como gasto.`
            : `Nada guardado em ${currentMonthName()} ainda. Use o + de uma meta para registrar um depósito.`;
    }

    container.innerHTML = DB.goals.map(g => {
        const percentage = (g.currentAmount / g.targetAmount) * 100;
        const remaining = Math.max(g.targetAmount - g.currentAmount, 0);
        const last = (g.deposits || []).slice(-1)[0];
        
        return `
            <div class="goal-item">
                <div class="goal-header">
                    <h4 class="goal-name">${escapeHTML(g.name)}</h4>
                    ${itemActions('goals', g.id, `
                        <button type="button" class="icon-btn success" data-action="goal-add" data-id="${escapeHTML(g.id)}" title="Adicionar valor guardado" aria-label="Adicionar valor guardado">
                            <i class="fas fa-plus"></i>
                        </button>`)}
                </div>
                <div class="goal-progress">
                    <span>${formatCurrency(g.currentAmount)} de ${formatCurrency(g.targetAmount)}</span>
                    <span class="goal-percentage">${percentage.toFixed(0)}%</span>
                </div>
                <div class="progress-bar">
                    <div class="progress-fill success" style="width: ${Math.min(percentage, 100)}%"></div>
                </div>
                <div class="goal-stats">
                    <div class="goal-stat">
                        <span>Falta</span>
                        <span>${formatCurrency(remaining)}</span>
                    </div>
                    <div class="goal-stat deadline">
                        <span>Prazo</span>
                        <span>${formatDate(g.deadline)}</span>
                    </div>
                </div>
                ${last ? `<p class="goal-last">${last.amount > 0 ? 'Último depósito' : 'Última retirada'}: ${formatCurrency(Math.abs(last.amount))} em ${formatShortDate(last.date)}</p>` : ''}
            </div>
        `;
    }).join('');
}

function updateGoalsPreview() {
    const container = document.getElementById('goals-preview');
    if (!container) return;

    // Metas em andamento primeiro, ordenadas pelo prazo.
    const goals = DB.goals.slice()
        .sort((a, b) => ((a.currentAmount >= a.targetAmount) - (b.currentAmount >= b.targetAmount)) ||
            (parseLocalDate(a.deadline) - parseLocalDate(b.deadline)))
        .slice(0, 3);

    if (goals.length === 0) {
        container.innerHTML = `
            <div class="empty-state compact">
                <p>Nenhuma meta criada.</p>
                <button class="btn btn-ghost btn-sm" type="button" data-goto="goals">Criar uma meta</button>
            </div>`;
        return;
    }

    container.innerHTML = `<ul class="goal-mini-list">${goals.map(g => {
        const pct = Math.min((g.currentAmount / g.targetAmount) * 100, 100) || 0;
        const done = g.currentAmount >= g.targetAmount;
        return `
        <li class="goal-mini">
            <div class="breakdown-head">
                <span class="breakdown-name">${escapeHTML(g.name)}</span>
                <span class="breakdown-value">${done ? 'Concluída' : `${Math.round(pct)}%`}</span>
            </div>
            <div class="progress-bar"><div class="progress-fill ${done ? 'done' : ''}" style="width:${pct}%"></div></div>
            <div class="breakdown-foot">
                <span>${formatCurrency(g.currentAmount)} de ${formatCurrency(g.targetAmount)}</span>
                <span>até ${formatShortDate(g.deadline)}</span>
            </div>
        </li>`;
    }).join('')}</ul>`;
}

// ========== INVESTIMENTOS ==========
async function handleAddInvestment(e) {
    e.preventDefault();

    const name = document.getElementById('investment-name').value.trim();
    const type = document.getElementById('investment-type').value;
    const amount = parseAmount(document.getElementById('investment-amount').value);
    const currentRaw = document.getElementById('investment-current').value;
    const currentValue = currentRaw === '' ? amount : parseAmount(currentRaw);
    const date = document.getElementById('investment-date').value;
    const yieldRate = parseAmount(document.getElementById('investment-yield').value) || 0;

    if (!name || !type || !(amount > 0) || !date || !(currentValue >= 0)) {
        notify.error('Preencha todos os campos obrigatórios');
        return;
    }

    try {
        const { created } = await saveRecord('investments', { name, type, amount, currentValue, date, yieldRate });
        notify.success(created ? 'Investimento adicionado com sucesso!' : 'Investimento atualizado!');
        EDITABLE.investments.refresh();
    } catch (error) {
        console.error('Erro ao salvar investimento:', error);
        notify.error('Erro ao salvar investimento');
    }
}

function updateInvestmentsList() {
    const container = document.getElementById('investments-list');
    if (!container) return;
    
    if (DB.investments.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-chart-line"></i>
                <p>Nenhum investimento registrado</p>
            </div>
        `;
        return;
    }

    const totalInvested = DB.investments.reduce((sum, i) => sum + i.amount, 0);
    const totalCurrent = DB.investments.reduce((sum, i) => sum + i.currentValue, 0);
    const totalProfit = totalCurrent - totalInvested;
    const totalReturn = ((totalProfit / totalInvested) * 100) || 0;

    document.getElementById('total-invested').textContent = `${formatCurrency(totalInvested)}`;
    document.getElementById('total-current').textContent = `${formatCurrency(totalCurrent)}`;
    document.getElementById('total-profit').textContent = `${formatCurrency(totalProfit)}`;
    document.getElementById('total-return').textContent = formatPercent(totalReturn);

    if (typeof updateAllCharts === 'function') updateAllCharts();

    container.innerHTML = DB.investments.map(inv => {
        const profit = inv.currentValue - inv.amount;
        const returnRate = ((profit / inv.amount) * 100) || 0;
        
        return `
            <div class="investment-item">
                <div class="investment-header">
                    <h4 class="investment-name">${escapeHTML(inv.name)}</h4>
                    <div class="item-header-right">
                        <span class="investment-type">${escapeHTML(INVESTMENT_TYPES[inv.type] || inv.type)}</span>
                        ${itemActions('investments', inv.id)}
                    </div>
                </div>
                <div class="investment-details">
                    <div class="investment-detail">
                        <span class="investment-detail-label">Investido</span>
                        <span class="investment-detail-value">${formatCurrency(inv.amount)}</span>
                    </div>
                    <div class="investment-detail">
                        <span class="investment-detail-label">Valor Atual</span>
                        <span class="investment-detail-value">${formatCurrency(inv.currentValue)}</span>
                    </div>
                    <div class="investment-detail">
                        <span class="investment-detail-label">Rendimento</span>
                        <span class="investment-detail-value ${profit >= 0 ? 'income' : 'expense'}">
                            ${formatCurrency(profit)} (${formatPercent(returnRate)})
                        </span>
                    </div>
                    <div class="investment-detail">
                        <span class="investment-detail-label">Data</span>
                        <span class="investment-detail-value">${formatDate(inv.date)}</span>
                    </div>
                </div>
            </div>
        `;
    }).join('');
}

// ========== CARTÕES DE CRÉDITO ==========
async function handleAddCreditCard(e) {
    e.preventDefault();

    const cardName = document.getElementById('card-name').value.trim();
    const description = document.getElementById('card-description').value.trim();
    const totalAmount = parseAmount(document.getElementById('card-amount').value);
    const date = document.getElementById('card-date').value;
    const installments = parseInt(document.getElementById('card-installments').value, 10);
    const category = document.getElementById('card-category').value;

    if (!cardName || !description || !(totalAmount > 0) || !date || !(installments >= 1)) {
        notify.error('Preencha todos os campos obrigatórios');
        return;
    }

    try {
        const { created } = await saveRecord('creditCards', {
            cardName, description, totalAmount,
            installmentAmount: totalAmount / installments,
            date, installments, category
        });
        const configured = !!cardSettings(cardName);
        notify.success(created
            ? (configured ? 'Compra adicionada! As parcelas já estão nas faturas certas.' : 'Compra adicionada! Informe o fechamento e o vencimento do cartão para as parcelas caírem no mês da fatura.')
            : 'Compra atualizada!');
        EDITABLE.creditCards.refresh();
        if (created && !configured) openCardSettings(cardName);
    } catch (error) {
        console.error('Erro ao salvar compra:', error);
        notify.error('Erro ao salvar compra');
    }
}

// ---------- Configuração dos cartões ----------
function knownCardNames() {
    const names = new Map();
    [...DB.cards.map(c => c.name), ...DB.creditCards.map(c => c.cardName)].forEach(n => {
        const name = String(n || '').trim();
        if (name && !names.has(normalizeText(name))) names.set(normalizeText(name), name);
    });
    return [...names.values()].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

function fillCardNameOptions() {
    const list = document.getElementById('card-names');
    if (list) list.innerHTML = knownCardNames().map(n => `<option value="${escapeHTML(n)}"></option>`).join('');
}

function fillCardSettings(name) {
    const s = cardSettings(name);
    document.getElementById('cs-closing').value = s?.closingDay ?? '';
    document.getElementById('cs-due').value = s?.dueDay ?? '';
    document.getElementById('cs-limit').value = s?.limit ?? '';
}

function openCardSettings(name) {
    const card = document.getElementById('card-settings-card');
    document.getElementById('cs-name').value = name || '';
    fillCardSettings(name);
    if (typeof setFormExpanded === 'function') setFormExpanded(card, true);
    card?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    document.getElementById(name ? 'cs-closing' : 'cs-name')?.focus({ preventScroll: true });
}

async function handleSaveCardSettings(e) {
    e.preventDefault();
    const name = document.getElementById('cs-name').value.trim();
    const closingDay = parseInt(document.getElementById('cs-closing').value, 10);
    const dueDay = parseInt(document.getElementById('cs-due').value, 10);
    const limitRaw = document.getElementById('cs-limit').value;
    const limit = limitRaw === '' ? null : parseAmount(limitRaw);
    if (!name || !(closingDay >= 1 && closingDay <= 31) || !(dueDay >= 1 && dueDay <= 31)) {
        notify.error('Informe o cartão e os dias de fechamento e vencimento (1 a 31).');
        return;
    }
    if (limit !== null && !(limit >= 0)) {
        notify.error('Informe um limite válido, por exemplo 5.000,00.');
        return;
    }
    try {
        const existing = cardSettings(name);
        const ref = window.db.collection('users').doc(window.auth.currentUser.uid).collection('cards').doc(existing?.id);
        const data = { name, closingDay, dueDay, limit, updatedAt: serverTimestamp() };
        await ref.set(data);
        if (existing) Object.assign(existing, data);
        else DB.cards.push({ id: ref.id, ...data });
        document.getElementById('card-settings-form').reset();
        notify.success(`${name}: fecha dia ${closingDay} e vence dia ${dueDay}. As parcelas foram reorganizadas pelas faturas.`);
        updateCreditCardsList();
    } catch (error) {
        console.error('Erro ao salvar cartão:', error);
        notify.error('Não foi possível salvar o cartão. Tente de novo.');
    }
}

const dayMonth = (date) => date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

// Aviso no formulário: em qual fatura a compra vai entrar.
function updateCardHint() {
    const hint = document.getElementById('card-hint');
    if (!hint) return;
    const cardName = document.getElementById('card-name').value.trim();
    const date = document.getElementById('card-date').value;
    if (!cardName || !date) { hint.classList.add('hidden'); return; }
    const invoice = firstInvoiceFor({ cardName, date });
    hint.classList.remove('hidden');
    if (!invoice) {
        hint.innerHTML = `<i class="fas fa-circle-info"></i> Para a parcela cair no mês certo, <button type="button" class="link-btn" data-open-settings>informe o fechamento e o vencimento do ${escapeHTML(cardName)}</button>.`;
        hint.querySelector('[data-open-settings]').addEventListener('click', () => openCardSettings(cardName));
        return;
    }
    const n = parseInt(document.getElementById('card-installments').value, 10) || 1;
    hint.innerHTML = `<i class="fas fa-calendar-check"></i> Entra na fatura que fecha em <strong>${dayMonth(invoice.closing)}</strong> e vence em <strong>${dayMonth(invoice.due)}</strong>${n > 1 ? `. As outras ${n - 1} parcelas vencem nos meses seguintes` : ''}.`;
}

// Um cartão escuro por cartão de crédito: fatura do mês, o que ainda vai cair e as categorias que mais pesam.
function updateCardInvoices() {
    const box = document.getElementById('cc-cards');
    if (!box) return;
    const now = new Date();
    const ref = new Date(now.getFullYear(), now.getMonth() + ccMonthOffset, 1);
    const key = ref.getFullYear() * 12 + ref.getMonth();
    const keyOf = (iso) => { const d = parseLocalDate(iso); return d.getFullYear() * 12 + d.getMonth(); };

    const nav = document.getElementById('cc-month-nav');
    if (nav) {
        nav.querySelector('.month-label').textContent = `${ref.toLocaleDateString('pt-BR', { month: 'long' })} ${ref.getFullYear()}`;
        nav.querySelector('[data-month="next"]').disabled = ccMonthOffset >= HOME_MONTHS_AHEAD;
    }
    document.querySelector('.cc-overview')?.classList.toggle('hidden', DB.creditCards.length === 0 && DB.cards.length === 0);
    if (!DB.creditCards.length && !DB.cards.length) { box.innerHTML = ''; return; }

    const groups = {};
    const today = new Date(); today.setHours(0, 0, 0, 0);
    DB.cards.forEach(c => { groups[normalizeText(c.name.trim())] = { name: c.name.trim(), invoice: 0, open: 0, purchases: 0, categories: {}, items: [], pending: 0 }; });
    DB.creditCards.forEach(card => {
        const name = (card.cardName || 'Cartão').trim();
        const g = groups[normalizeText(name)] ||= { name, invoice: 0, open: 0, purchases: 0, categories: {}, items: [], pending: 0 };
        getInstallments(card).forEach(inst => { if (parseLocalDate(inst.date) >= today) g.pending += inst.amount; });
        getInstallments(card).forEach(inst => {
            const k = keyOf(inst.date);
            if (k === key) {
                g.invoice += inst.amount;
                g.purchases += 1;
                const cat = card.category || 'Compras';
                g.categories[cat] = (g.categories[cat] || 0) + inst.amount;
                g.items.push({ title: card.description, inst });
            } else if (k > key) g.open += inst.amount;
        });
    });


    box.innerHTML = Object.values(groups).sort((a, b) => b.invoice - a.invoice).map(g => {
        const brand = typeof findBrand === 'function' ? findBrand([g.name]) : null;
        const logo = brand ? brandTile(brand, { size: 'sm' }) : `<span class="cat-icon sm cc-generic" aria-hidden="true"><i class="fas fa-credit-card"></i></span>`;
        const tint = brand ? brand.c : '#14897A';
        const cats = Object.entries(g.categories).sort((a, b) => b[1] - a[1]).slice(0, 3);
        const cfg = cardSettings(g.name);
        let status = g.invoice > 0 ? 'Prevista' : 'Sem fatura';
        let dates = '';
        if (cfg) {
            // Fatura que vence no mês mostrado: fecha no mesmo mês (se vence depois do fechamento) ou no anterior.
            const dueDay = parseInt(cfg.dueDay, 10), closingDay = parseInt(cfg.closingDay, 10);
            const y = ref.getFullYear(), m = ref.getMonth();
            const due = new Date(y, m, Math.min(dueDay, daysInMonth(y, m)));
            const cm = m - (dueDay > closingDay ? 0 : 1);
            const closing = new Date(y, cm, Math.min(closingDay, daysInMonth(y, cm)));
            if (g.invoice > 0) status = today < closing ? 'Aberta' : today <= due ? 'Fechada' : 'Vencida';
            dates = `<div class="cc-dates"><span>Fecha em <strong>${dayMonth(closing)}</strong></span><span>Vence em <strong>${dayMonth(due)}</strong></span></div>`;
        } else {
            dates = `<button type="button" class="cc-setup" data-card-settings="${escapeHTML(g.name)}"><i class="fas fa-calendar-plus"></i> Informar fechamento e vencimento</button>`;
        }
        const limit = cfg && cfg.limit > 0 ? Number(cfg.limit) : 0;
        const available = round2(limit - g.pending);
        const limitBlock = limit ? `
            <div class="cc-limit">
                <div class="cc-limit-head"><span>Limite disponível</span><strong class="${available < 0 ? 'is-over' : ''}">${formatCurrency(available)}</strong></div>
                <div class="cc-limit-bar"><span style="width:${Math.min(100, Math.max(0, (g.pending / limit) * 100))}%"></span></div>
                <span class="cc-limit-foot">de ${formatCurrency(limit)}</span>
            </div>` : '';
        return `
        <article class="cc-card" style="--tint:${tint}">
            <div class="cc-card-top">
                ${logo}
                <h4 class="cc-card-name">${escapeHTML(g.name)}</h4>
                <span class="cc-status ${g.invoice > 0 ? '' : 'is-empty'} ${status === 'Fechada' ? 'is-closed' : ''}">${status}</span>
                <button type="button" class="cc-gear" data-card-settings="${escapeHTML(g.name)}" aria-label="Configurar ${escapeHTML(g.name)}" title="Fechamento, vencimento e limite"><i class="fas fa-gear"></i></button>
            </div>
            ${dates}
            <dl class="cc-figures">
                <div><dt>Fatura</dt><dd>${formatCurrency(g.invoice)}</dd></div>
                <div><dt>Parcelas</dt><dd>${g.purchases}</dd></div>
                <div><dt>Ainda vai cair</dt><dd class="is-open">${formatCurrency(g.open)}</dd></div>
            </dl>
            ${limitBlock}
            ${cats.length ? `
            <div class="cc-cats">
                <span class="cc-cats-title">Top categorias</span>
                ${cats.map(([name, value]) => `
                    <div class="cc-cat">${catIcon([name], { size: 'xs', brandText: [] })}<span class="cc-cat-name">${escapeHTML(name)}</span><span class="cc-cat-value">${formatCurrency(value)}</span></div>`).join('')}
            </div>` : ''}
        </article>`;
    }).join('');
}

function updateCreditCardsList() {
    fillCardNameOptions();
    updateCardHint();
    updateCardInvoices();
    const container = document.getElementById('credit-cards-list');
    if (!container) return;

    if (DB.creditCards.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-credit-card"></i>
                <p>Nenhuma compra registrada</p>
            </div>
        `;
        return;
    }

    const now = new Date();
    const monthKey = now.getFullYear() * 12 + now.getMonth();
    const keyOf = (iso) => { const d = parseLocalDate(iso); return d.getFullYear() * 12 + d.getMonth(); };

    // Compras em andamento primeiro; quitadas por último.
    const rows = DB.creditCards.map(card => {
        const installments = getInstallments(card);
        const current = installments.find(i => keyOf(i.date) === monthKey);
        const paid = installments.filter(i => keyOf(i.date) <= monthKey);
        const remaining = installments.filter(i => keyOf(i.date) > monthKey).reduce((sum, i) => sum + i.amount, 0);
        const done = paid.length === installments.length && !current;
        let status;
        if (current) status = `Parcela ${current.number} de ${current.count} em ${currentMonthName()}: ${formatCurrency(current.amount)}`;
        else if (done) status = 'Quitada';
        else status = firstInvoiceFor(card)
            ? `1ª parcela na fatura que vence em ${formatDate(installments[0].date)}`
            : `Começa em ${parseLocalDate(installments[0].date).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}`;
        return { card, installments, current, paid, remaining, done, status };
    }).sort((a, b) => (a.done - b.done) || (parseLocalDate(b.card.date) - parseLocalDate(a.card.date)));

    container.innerHTML = rows.map(({ card, installments, paid, remaining, done, status }) => `
        <div class="transaction-item ${done ? 'is-done' : ''}">
            <div class="transaction-info">
                ${catIcon([card.category || 'Compras', card.description], { brandText: [card.description] })}
                <div class="transaction-details">
                    <h4>${escapeHTML(card.description)}</h4>
                    <p>${escapeHTML(card.cardName)}, ${escapeHTML(card.category || 'Compras')}</p>
                    <small>${escapeHTML(status)}</small>
                    ${installments.length > 1 ? `
                    <div class="installment-track" aria-label="${paid.length} de ${installments.length} parcelas">
                        ${installments.map(i => `<span class="${keyOf(i.date) <= monthKey ? 'paid' : ''}"></span>`).join('')}
                    </div>` : ''}
                </div>
            </div>
            <div class="item-end">
                <div class="transaction-amount expense">${formatCurrency(card.totalAmount)}</div>
                <span class="mini-sub">${done ? 'Tudo pago' : `${installments.length}x de ${formatCurrency(installments[0].amount)}`}</span>
                ${remaining > 0 ? `<span class="mini-sub">Faltam ${formatCurrency(remaining)}</span>` : ''}
                ${itemActions('creditCards', card.id)}
            </div>
        </div>
    `).join('');
}

// ========== CONTAS MENSAIS ==========
async function handleAddBill(e) {
    e.preventDefault();

    const type = document.getElementById('bill-type').value;
    const amount = parseAmount(document.getElementById('bill-amount').value);
    const dueDay = parseInt(document.getElementById('bill-due-day').value, 10);
    const notes = document.getElementById('bill-notes').value.trim();

    if (!type || !(amount > 0) || !(dueDay >= 1 && dueDay <= 31)) {
        notify.error('Preencha todos os campos obrigatórios');
        return;
    }

    try {
        // Ao editar, status e histórico de pagamentos são preservados.
        const { created } = await saveRecord('monthlyBills', { type, amount, dueDay, notes },
            { status: 'pending', payments: [] });
        notify.success(created ? 'Conta adicionada com sucesso!' : 'Conta atualizada!');
        EDITABLE.monthlyBills.refresh();
    } catch (error) {
        console.error('Erro ao salvar conta:', error);
        notify.error('Erro ao salvar conta');
    }
}

// Categoria do lançamento gerado ao pagar uma conta.
const BILL_CATEGORY = {
    'Aluguel': 'Moradia', 'Condomínio': 'Moradia', 'Plano de Saúde': 'Saúde',
    'Academia': 'Saúde', 'Escola': 'Educação', 'TV/Streaming': 'Lazer'
};

function billCategory(bill) {
    const exists = (name) => DB.categories.some(c => c.name === name && c.type === 'expense');
    const preferred = BILL_CATEGORY[bill.type];
    if (preferred && exists(preferred)) return preferred;
    if (exists(bill.type)) return bill.type;
    return 'Contas';
}

// Marca a conta do mês como paga e registra a despesa em Lançamentos.
async function markBillAsPaid(billId, month, year) {
    const bill = DB.monthlyBills.find(b => b.id === billId);
    if (!bill) return;

    // O valor cadastrado é uma média: pergunta quanto foi pago de fato.
    const input = prompt(`Quanto você pagou de ${bill.type}?`, String(bill.amount).replace('.', ','));
    if (input === null) return;
    const amount = parseAmount(input);
    if (!(amount > 0)) {
        notify.error('Informe o valor pago, por exemplo 180,50.');
        return;
    }

    try {
        const userId = window.auth.currentUser.uid;
        const userRef = window.db.collection('users').doc(userId);
        const transaction = {
            type: 'expense',
            amount,
            category: billCategory(bill),
            date: todayISO(),
            description: bill.notes ? `${bill.type} (${bill.notes})` : bill.type,
            billId
        };
        const txRef = await userRef.collection('transactions').add({
            ...transaction,
            createdAt: serverTimestamp()
        });
        DB.transactions.push({ id: txRef.id, userId, ...transaction });

        const payment = { month, year, paidAt: new Date().toISOString(), amount, transactionId: txRef.id };
        const payments = [...(bill.payments || []), payment];
        await userRef.collection('monthlyBills').doc(billId).update({ payments });
        bill.payments = payments;

        updateBillsList();
        if (isDashboardVisible()) updateDashboard(); else checkBillsAlerts();
        notify.success(`${bill.type} paga. A despesa de ${formatCurrency(amount)} entrou em Lançamentos.`);
    } catch (error) {
        console.error('Erro ao marcar conta como paga:', error);
        notify.error('Não foi possível registrar o pagamento. Tente de novo.');
    }
}

// Desfaz o pagamento do mês e remove a despesa que ele gerou.
async function undoBillPayment(billId, month, year) {
    const bill = DB.monthlyBills.find(b => b.id === billId);
    if (!bill) return;
    const payment = (bill.payments || []).find(p => p.month === month && p.year === year);
    if (!payment) return;
    if (!confirm(`Desfazer o pagamento de ${bill.type} deste mês? A despesa registrada também será excluída.`)) return;

    try {
        const userRef = window.db.collection('users').doc(window.auth.currentUser.uid);
        const payments = bill.payments.filter(p => p !== payment);
        await userRef.collection('monthlyBills').doc(billId).update({ payments });
        bill.payments = payments;

        if (payment.transactionId) {
            await userRef.collection('transactions').doc(payment.transactionId).delete();
            DB.transactions = DB.transactions.filter(t => t.id !== payment.transactionId);
        }

        updateBillsList();
        if (isDashboardVisible()) updateDashboard(); else checkBillsAlerts();
        notify.success(`Pagamento de ${bill.type} desfeito.`);
    } catch (error) {
        console.error('Erro ao desfazer pagamento:', error);
        notify.error('Não foi possível desfazer o pagamento. Tente de novo.');
    }
}

function getBillStatus(bill) {
    const now = new Date();
    const currentDay = now.getDate();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();
    
    const isPaid = bill.payments?.some(p => 
        p.month === currentMonth && p.year === currentYear
    );
    
    if (isPaid) {
        return { status: 'paid', text: 'Pago', class: 'success' };
    }
    
    if (currentDay > bill.dueDay) {
        return { status: 'overdue', text: 'Atrasado', class: 'danger' };
    }
    
    const daysUntilDue = bill.dueDay - currentDay;
    if (daysUntilDue <= 3) {
        return { status: 'warning', text: 'Vence em breve', class: 'warning' };
    }
    
    return { status: 'pending', text: 'Pendente', class: 'info' };
}

function checkBillsAlerts() {
    const alertsContainer = document.getElementById('alerts-container');
    if (!alertsContainer) return;
    
    const now = new Date();
    const currentDay = now.getDate();
    
    const overdueBills = DB.monthlyBills.filter(bill => {
        const status = getBillStatus(bill);
        return status.status === 'overdue';
    });
    
    const upcomingBills = DB.monthlyBills.filter(bill => {
        const status = getBillStatus(bill);
        return status.status === 'warning';
    });
    
    let alerts = '';
    
    if (overdueBills.length > 0) {
        alerts += `
            <div class="alert alert-error">
                <i class="fas fa-exclamation-triangle"></i>
                <div>
                    <strong>Atenção!</strong> Você tem ${overdueBills.length} conta(s) em atraso.
                    <button class="link-btn alert-link" data-page="bills">
                        Ver contas
                    </button>
                </div>
            </div>
        `;
    }
    
    if (upcomingBills.length > 0) {
        alerts += `
            <div class="alert alert-warning">
                <i class="fas fa-clock"></i>
                <div>
                    <strong>Lembrete:</strong> ${upcomingBills.length} conta(s) vencem nos próximos 3 dias.
                    <button class="link-btn alert-link" data-page="bills">
                        Ver contas
                    </button>
                </div>
            </div>
        `;
    }
    
    alertsContainer.innerHTML = alerts;
    
    // Re-attach event listeners
    document.querySelectorAll('#alerts-container .link-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const page = e.currentTarget.dataset.page;
            if (page) navigateTo(page);
        });
    });
}

function updateBillsList() {
    const container = document.getElementById('bills-list');
    if (!container) return;
    
    if (DB.monthlyBills.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-file-invoice-dollar"></i>
                <p>Nenhuma conta cadastrada</p>
            </div>
        `;
        return;
    }

    const totalBills = DB.monthlyBills.reduce((sum, b) => sum + b.amount, 0);
    document.getElementById('total-bills').textContent = `${formatCurrency(totalBills)}`;
    document.getElementById('bills-count').textContent = DB.monthlyBills.length;

    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();

    container.innerHTML = DB.monthlyBills.map(bill => {
        const status = getBillStatus(bill);
        const isPaid = status.status === 'paid';
        
        return `
            <div class="bill-item">
                <div class="transaction-info">
                    ${catIcon([bill.type, bill.notes, billCategory(bill)], { brandText: [bill.type, bill.notes] })}
                    <div class="transaction-details">
                        <h4>${escapeHTML(bill.type)}</h4>
                        ${bill.notes ? `<p>${escapeHTML(bill.notes)}</p>` : ''}
                        <small>Vencimento: dia ${bill.dueDay}</small>
                    </div>
                </div>
                <div class="item-end">
                    <div class="transaction-amount expense">
                        ${formatCurrency(bill.amount)}
                    </div>
                    <span class="bill-status ${status.class}">
                        <i class="fas fa-${status.status === 'paid' ? 'check-circle' : status.status === 'overdue' ? 'exclamation-circle' : 'clock'}"></i>
                        ${status.text}
                    </span>
                    ${!isPaid ? `
                        <button class="btn-mark-paid" onclick="markBillAsPaid('${escapeHTML(bill.id)}', ${currentMonth}, ${currentYear})">
                            <i class="fas fa-check"></i> Marcar como pago
                        </button>
                    ` : `
                        <button type="button" class="link-btn" onclick="undoBillPayment('${escapeHTML(bill.id)}', ${currentMonth}, ${currentYear})">Desfazer pagamento</button>
                    `}
                    ${itemActions('monthlyBills', bill.id)}
                </div>
            </div>
        `;
    }).join('');
    
    updateBillsCalendar();
}

function updateBillsCalendar() {
    const container = document.getElementById('bills-calendar');
    if (!container) return;
    
    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();
    const monthName = now.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    
    const billsByDay = {};
    
    DB.monthlyBills.forEach(bill => {
        if (!billsByDay[bill.dueDay]) {
            billsByDay[bill.dueDay] = [];
        }
        billsByDay[bill.dueDay].push(bill);
    });
    
    const days = Object.keys(billsByDay).sort((a, b) => a - b);
    
    if (days.length === 0) {
        container.innerHTML = `<p class="muted-text">Nenhum vencimento cadastrado.</p>`;
        return;
    }
    
    container.innerHTML = `
        <h4 class="calendar-month">${monthName}</h4>
        ${days.map(day => {
            const bills = billsByDay[day];
            const total = bills.reduce((sum, b) => sum + b.amount, 0);
            
            return `
                <div class="calendar-day-item">
                    <div class="calendar-day-header">
                        <span class="calendar-day-number">Dia ${day}</span>
                        <span class="calendar-day-total">${formatCurrency(total)}</span>
                    </div>
                    <div class="calendar-day-bills">
                        ${bills.map(bill => {
                            const status = getBillStatus(bill);
                            return `<span class="calendar-bill-tag ${status.class}">${escapeHTML(bill.type)}</span>`;
                        }).join('')}
                    </div>
                </div>
            `;
        }).join('')}
    `;
}

// ========== CATEGORIAS ==========
async function handleAddCategory() {
    const name = document.getElementById('new-category-name').value;
    const type = document.getElementById('new-category-type').value;

    if (!name || !type) {
        notify.error('Preencha todos os campos');
        return;
    }

    try {
        const userId = window.auth.currentUser.uid;
        
        const docRef = await window.db.collection('users').doc(userId)
            .collection('categories').add({
                name,
                type,
                createdAt: serverTimestamp()
            });
        
        DB.categories.push({
            id: docRef.id,
            name,
            type
        });
        
        notify.success('Categoria adicionada com sucesso!');
        document.getElementById('new-category-name').value = '';
        updateCategoriesList();
        loadCategories();
        
    } catch (error) {
        console.error('Erro ao adicionar categoria:', error);
    }
}

function updateCategoriesList() {
    const container = document.getElementById('categories-list');
    if (!container) return;
    
    if (DB.categories.length === 0) {
        container.innerHTML = `<p class="muted-text">Nenhuma categoria cadastrada.</p>`;
        return;
    }

    container.innerHTML = DB.categories.map(cat => `
        <div class="category-item">
            <div class="category-info">
                <span>${escapeHTML(cat.name)}</span>
                <span class="category-badge ${cat.type}">${cat.type === 'income' ? 'Receita' : 'Despesa'}</span>
            </div>
            ${cat.id ? `<button type="button" class="icon-btn danger" data-action="delete-category" data-id="${escapeHTML(cat.id)}" title="Excluir categoria" aria-label="Excluir categoria"><i class="fas fa-trash"></i></button>` : ''}
        </div>
    `).join('');
}

function loadCategories() {
    const select = document.getElementById('transaction-category');
    if (!select) return;
    
    select.innerHTML = '<option value="">Selecione uma categoria</option>';
    
    DB.categories.forEach(cat => {
        const option = document.createElement('option');
        option.value = cat.name;
        option.textContent = cat.name;
        select.appendChild(option);
    });
}

// ========== RELATÓRIOS ==========
function updateReports() {
    const totals = calculateTotals();
    
    document.getElementById('report-income').textContent = `${formatCurrency(totals.income)}`;
    document.getElementById('report-expense').textContent = `${formatCurrency(totals.expense)}`;
    document.getElementById('report-balance').textContent = `${formatCurrency(totals.balance)}`;
    
    // Atualizar gráficos da página de relatórios
    if (typeof updateAllCharts === 'function') {
        updateAllCharts();
    }
}

// ========== BACKUP ==========
function handleBackup() {
    const data = {
        transactions: DB.transactions,
        budgets: DB.budgets,
        goals: DB.goals,
        investments: DB.investments,
        creditCards: DB.creditCards,
        monthlyBills: DB.monthlyBills,
        categories: DB.categories,
        recurring: DB.recurring,
        cards: DB.cards
    };
    
    const dataStr = JSON.stringify(data, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `fincontrol-backup-${todayISO()}.json`;
    link.click();
    
    notify.success('Backup realizado com sucesso!');
}

const USER_COLLECTIONS = ['transactions', 'budgets', 'goals', 'investments', 'creditCards', 'monthlyBills', 'categories', 'recurring', 'cards'];

// Apaga todos os documentos das coleções do usuário no Supabase.
async function deleteAllUserDocs(userId) {
    const refs = [];
    for (const collection of USER_COLLECTIONS) {
        try {
            const snapshot = await window.db.collection('users').doc(userId).collection(collection).get();
            snapshot.docs.forEach(doc => refs.push(doc.ref));
        } catch (error) {
            // Coleção nova ainda não liberada nas regras do banco: segue com as demais.
            if (collection === 'recurring' && error?.code === 'permission-denied') continue;
            throw error;
        }
    }
    await commitInChunks(refs, (batch, ref) => batch.delete(ref));
}

// Grava as categorias padrão no Supabase e devolve a lista com ids.
async function seedDefaultCategories(userId) {
    const colRef = window.db.collection('users').doc(userId).collection('categories');
    const items = DEFAULT_CATEGORIES.map(cat => ({ ref: colRef.doc(), ...cat }));
    await commitInChunks(items, (batch, it) => batch.set(it.ref, {
        name: it.name,
        type: it.type,
        createdAt: serverTimestamp()
    }));
    return items.map(it => ({ id: it.ref.id, name: it.name, type: it.type }));
}

// Re-renderiza a página que está aberta.
function refreshCurrentPage() {
    const active = document.querySelector('.nav-item.active[data-page]');
    navigateTo(active ? active.dataset.page : 'dashboard');
}

function handleRestore(e) {
    const input = e.target;
    const file = input.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
        let data;
        try {
            data = JSON.parse(event.target.result);
            const valid = data && typeof data === 'object' && !Array.isArray(data) &&
                USER_COLLECTIONS.some(c => Array.isArray(data[c])) &&
                USER_COLLECTIONS.every(c => data[c] === undefined || Array.isArray(data[c]));
            if (!valid) throw new Error('Formato inválido');
        } catch (error) {
            notify.error('Erro ao restaurar backup. Arquivo inválido.');
            input.value = '';
            return;
        }

        if (!confirm('Tem certeza que deseja restaurar este backup? Os dados atuais serão substituídos.')) {
            input.value = '';
            return;
        }

        try {
            const userId = window.auth.currentUser.uid;
            notify.info('Restaurando backup, aguarde…');

            await deleteAllUserDocs(userId);

            // Grava cada item no Supabase, mantendo o id original quando existir.
            const writes = [];
            const restored = {};
            for (const collection of USER_COLLECTIONS) {
                restored[collection] = [];
                const items = Array.isArray(data[collection]) ? data[collection] : [];
                const colRef = window.db.collection('users').doc(userId).collection(collection);
                items.forEach(item => {
                    if (!item || typeof item !== 'object') return;
                    const { id, userId: _ignored, createdAt: _created, ...fields } = item;
                    const ref = (typeof id === 'string' && id && !id.includes('/')) ? colRef.doc(id) : colRef.doc();
                    writes.push({ ref, fields });
                    restored[collection].push(collection === 'categories'
                        ? { id: ref.id, ...fields }
                        : { id: ref.id, userId, ...fields });
                });
            }
            await commitInChunks(writes, (batch, w) => batch.set(w.ref, {
                ...w.fields,
                createdAt: serverTimestamp()
            }));

            DB.transactions = restored.transactions;
            DB.budgets = restored.budgets;
            DB.goals = restored.goals;
            DB.investments = restored.investments;
            DB.creditCards = restored.creditCards;
            DB.monthlyBills = restored.monthlyBills;
            DB.recurring = restored.recurring;
            DB.cards = restored.cards || [];
            DB.categories = restored.categories.length ? restored.categories : await seedDefaultCategories(userId);

            notify.success('Backup restaurado com sucesso!');
            refreshCurrentPage();
        } catch (error) {
            console.error('Erro ao restaurar backup:', error);
            notify.error('Erro ao salvar o backup na nuvem. Recarregue a página e tente novamente.');
        } finally {
            input.value = '';
        }
    };
    reader.readAsText(file);
}

async function handleClearData() {
    if (!confirm('⚠️ ATENÇÃO! Esta ação irá apagar TODOS os seus dados permanentemente. Deseja continuar?')) {
        return;
    }

    if (!confirm('Tem CERTEZA ABSOLUTA? Esta ação NÃO pode ser desfeita!')) {
        return;
    }

    try {
        const userId = window.auth.currentUser.uid;

        await deleteAllUserDocs(userId);

        // Limpar dados locais
        DB.transactions = [];
        DB.budgets = [];
        DB.goals = [];
        DB.investments = [];
        DB.creditCards = [];
        DB.monthlyBills = [];
        DB.recurring = [];
        DB.cards = [];
        DB.categories = await seedDefaultCategories(userId);

        notify.success('Todos os dados foram apagados com sucesso!');
        refreshCurrentPage();

    } catch (error) {
        console.error('Erro ao limpar dados:', error);
        notify.error('Erro ao limpar dados');
    }
}

// ========== LIVRO-CAIXA: lançamentos + parcelas do cartão ==========
const round2 = (value) => Math.round(value * 100) / 100;

function daysInMonth(year, month) {
    return new Date(year, month + 1, 0).getDate();
}

function toISODate(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

// Parcelas de uma compra no cartão: a 1ª cai no mês da compra, as demais
// nos meses seguintes, no mesmo dia (ou no último dia, em meses mais curtos).
// Configuração do cartão pelo nome (sem diferenciar maiúsculas e acentos).
function cardSettings(name) {
    const key = normalizeText(String(name || '').trim());
    return DB.cards.find(c => normalizeText(String(c.name || '').trim()) === key) || null;
}

// Fatura em que uma compra entra: compras a partir do dia de fechamento vão para a fatura seguinte.
// Devolve as datas de fechamento e vencimento dessa fatura (ou null se o cartão não tiver configuração).
function firstInvoiceFor(card) {
    const s = cardSettings(card.cardName);
    const start = parseLocalDate(card.date);
    if (!s || isNaN(start)) return null;
    const closingDay = Math.min(Math.max(parseInt(s.closingDay, 10) || 1, 1), 31);
    const dueDay = Math.min(Math.max(parseInt(s.dueDay, 10) || 1, 1), 31);
    const y = start.getFullYear();
    let closeMonth = start.getMonth();
    if (start.getDate() >= Math.min(closingDay, daysInMonth(y, closeMonth))) closeMonth += 1;
    const dueMonth = closeMonth + (dueDay > closingDay ? 0 : 1);
    return {
        closing: new Date(y, closeMonth, Math.min(closingDay, daysInMonth(y, closeMonth))),
        due: new Date(y, dueMonth, Math.min(dueDay, daysInMonth(y, dueMonth))),
        dueMonthIndex: dueMonth, year: y, dueDay
    };
}

// Parcelas de uma compra no cartão. Com fechamento e vencimento configurados, cada parcela
// cai no dia de vencimento da fatura (a 1ª na fatura em que a compra entrou). Sem configuração,
// a 1ª cai no mês da compra, no mesmo dia, e as demais nos meses seguintes.
function getInstallments(card) {
    const total = Number(card.totalAmount) || 0;
    const count = Math.max(1, parseInt(card.installments, 10) || 1);
    const base = round2(total / count);
    const start = parseLocalDate(card.date);
    if (isNaN(start)) return [];
    const invoice = firstInvoiceFor(card);

    return Array.from({ length: count }, (_, i) => {
        let date;
        if (invoice) {
            const month = invoice.dueMonthIndex + i;
            date = new Date(invoice.year, month, Math.min(invoice.dueDay, daysInMonth(invoice.year, month)));
        } else {
            const year = start.getFullYear();
            const month = start.getMonth() + i;
            date = new Date(year, month, Math.min(start.getDate(), daysInMonth(year, month)));
        }
        return {
            number: i + 1,
            count,
            date: toISODate(date),
            amount: i === count - 1 ? round2(total - base * (count - 1)) : base
        };
    });
}

// Lançamentos reais + parcelas do cartão que já venceram até o fim do mês atual.
// As parcelas são somente leitura: são editadas pela compra, em Cartões.
function getLedger(until) {
    const now = new Date();
    const limit = until || new Date(now.getFullYear(), now.getMonth() + 1, 0);
    const installments = [];
    DB.creditCards.forEach(card => {
        getInstallments(card).forEach(inst => {
            if (parseLocalDate(inst.date) > limit) return;
            installments.push({
                id: `card:${card.id}:${inst.number}`,
                virtual: 'card',
                cardId: card.id,
                type: 'expense',
                amount: inst.amount,
                category: card.category || 'Compras',
                date: inst.date,
                description: `${card.description} (${inst.number}/${inst.count})`,
                title: card.description,
                instNumber: inst.number,
                instCount: inst.count,
                cardName: card.cardName
            });
        });
    });
    return DB.transactions.concat(installments);
}

// Quanto foi gasto numa categoria no mês da data informada (padrão: mês atual).
function getMonthSpending(category, reference = new Date()) {
    const y = reference.getFullYear();
    const m = reference.getMonth();
    return round2(getLedger()
        .filter(t => t.type === 'expense' && t.category === category)
        .filter(t => {
            const d = parseLocalDate(t.date);
            return d.getFullYear() === y && d.getMonth() === m;
        })
        .reduce((sum, t) => sum + t.amount, 0));
}

function currentMonthName() {
    return new Date().toLocaleDateString('pt-BR', { month: 'long' });
}

// Datas dos formulários começam preenchidas com hoje.
function fillDefaultDates() {
    ['transaction-date', 'card-date', 'investment-date'].forEach(id => {
        const el = document.getElementById(id);
        if (el && !el.value) el.value = todayISO();
    });
}

// ========== LANÇAMENTOS FIXOS (repetem todo mês) ==========
const monthKeyOf = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

// Data da ocorrência de uma série num mês (dia 31 vira o último dia em meses curtos).
function occurrenceDate(series, year, month) {
    return new Date(year, month, Math.min(series.day, daysInMonth(year, month)));
}

// Cria os lançamentos que faltam de cada série, do mês inicial até hoje.
// O id do documento é fixo por série e mês, então rodar de novo nunca duplica.
async function syncRecurring() {
    if (!DB.recurring.length || !window.auth?.currentUser) return 0;
    const userRef = window.db.collection('users').doc(window.auth.currentUser.uid);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const created = [];

    for (const series of DB.recurring) {
        const start = parseLocalDate(series.startDate);
        if (isNaN(start)) continue;
        const skipped = new Set(series.skipped || []);
        const existing = new Set(DB.transactions
            .filter(t => t.seriesId === series.id)
            .map(t => monthKeyOf(parseLocalDate(t.date))));

        for (let y = start.getFullYear(), m = start.getMonth(); ; m++) {
            const date = occurrenceDate(series, y, m);
            if (date > today) break;
            const key = monthKeyOf(date);
            if (existing.has(key) || skipped.has(key)) continue;

            const transaction = {
                type: series.type,
                amount: series.amount,
                category: series.category,
                description: series.description,
                date: toISODate(date),
                seriesId: series.id
            };
            const ref = userRef.collection('transactions').doc(`${series.id}_${key}`);
            await ref.set({ ...transaction, createdAt: serverTimestamp() });
            created.push({ id: ref.id, ...transaction });
            existing.add(key);
        }
    }

    DB.transactions.push(...created);
    return created.length;
}

async function createRecurring({ type, amount, category, description, date }) {
    const userRef = window.db.collection('users').doc(window.auth.currentUser.uid);
    const series = {
        type, amount, category, description,
        day: parseLocalDate(date).getDate(),
        startDate: date,
        skipped: []
    };
    const ref = await userRef.collection('recurring').add({
        ...series,
        createdAt: serverTimestamp()
    });
    DB.recurring.push({ id: ref.id, ...series });
    return syncRecurring();
}

// Muda o valor das próximas ocorrências (as já criadas não mudam).
async function editRecurringAmount(id) {
    const series = DB.recurring.find(s => s.id === id);
    if (!series) return;
    const input = prompt(`Novo valor de "${series.description || series.category}" a partir do próximo mês:`, String(series.amount).replace('.', ','));
    if (input === null) return;
    const amount = parseAmount(input);
    if (!(amount > 0)) {
        notify.error('Informe um valor válido, por exemplo 7.800,00.');
        return;
    }
    try {
        await window.db.collection('users').doc(window.auth.currentUser.uid)
            .collection('recurring').doc(id).update({ amount });
        series.amount = amount;
        updateRecurringList();
        notify.success(`Valor atualizado para ${formatCurrency(amount)} nos próximos meses.`);
    } catch (error) {
        console.error('Erro ao atualizar lançamento fixo:', error);
        notify.error('Não foi possível atualizar. Tente de novo.');
    }
}

async function stopRecurring(id) {
    const series = DB.recurring.find(s => s.id === id);
    if (!series) return;
    if (!confirm(`Parar de repetir "${series.description || series.category}"? Os lançamentos já criados continuam no histórico.`)) return;
    try {
        await window.db.collection('users').doc(window.auth.currentUser.uid)
            .collection('recurring').doc(id).delete();
        DB.recurring = DB.recurring.filter(s => s.id !== id);
        updateRecurringList();
        notify.success('Lançamento fixo encerrado.');
    } catch (error) {
        console.error('Erro ao encerrar lançamento fixo:', error);
        notify.error('Não foi possível encerrar. Tente de novo.');
    }
}

// Ao excluir um lançamento de uma série, o mês fica marcado para não ser recriado.
async function skipRecurringMonth(transaction) {
    const series = DB.recurring.find(s => s.id === transaction.seriesId);
    if (!series) return;
    const key = monthKeyOf(parseLocalDate(transaction.date));
    series.skipped = [...new Set([...(series.skipped || []), key])];
    await window.db.collection('users').doc(window.auth.currentUser.uid)
        .collection('recurring').doc(series.id).update({ skipped: series.skipped });
}

function updateRecurringList() {
    const card = document.getElementById('recurring-card');
    const container = document.getElementById('recurring-list');
    if (!card || !container) return;
    card.classList.toggle('hidden', DB.recurring.length === 0);
    if (!DB.recurring.length) return;

    const sorted = DB.recurring.slice().sort((a, b) => (a.type === b.type ? a.day - b.day : a.type === 'income' ? -1 : 1));
    container.innerHTML = `<ul class="mini-list">${sorted.map(s => `
        <li class="mini-row">
            ${catIcon([s.category, s.description], { type: s.type, size: 'sm', brandText: [s.description] })}
            <div class="mini-text">
                <span class="mini-title">${escapeHTML(s.description || s.category)}</span>
                <span class="mini-sub">${escapeHTML(s.category)}, todo dia ${s.day}</span>
            </div>
            <div class="mini-end">
                <span class="mini-amount ${s.type}">${s.type === 'income' ? '+' : '−'} ${formatCurrency(s.amount)}</span>
            </div>
            <div class="item-actions">
                <button type="button" class="icon-btn" data-action="recurring-edit" data-id="${escapeHTML(s.id)}" title="Mudar valor" aria-label="Mudar valor">
                    <i class="fas fa-pen"></i>
                </button>
                <button type="button" class="icon-btn danger" data-action="recurring-stop" data-id="${escapeHTML(s.id)}" title="Parar de repetir" aria-label="Parar de repetir">
                    <i class="fas fa-stop"></i>
                </button>
            </div>
        </li>`).join('')}</ul>`;
}

// ========== EDIÇÃO E EXCLUSÃO ==========
// Cada coleção editável: formulário, campos (propriedade -> id do input),
// rótulo para mensagens e função que re-renderiza as telas afetadas.
const EDITABLE = {
    transactions: {
        form: 'transaction-form', label: 'Lançamento',
        fields: { type: 'transaction-type', amount: 'transaction-amount', category: 'transaction-category', date: 'transaction-date', description: 'transaction-description' },
        name: t => `${t.category} — ${formatCurrency(t.amount)}`,
        refresh: () => { updateTransactionsList(); updateRecurringList(); updateDashboard(); }
    },
    budgets: {
        form: 'budget-form', label: 'Orçamento',
        fields: { category: 'budget-category', amount: 'budget-amount' },
        name: b => b.category,
        refresh: () => updateBudgetsList()
    },
    goals: {
        form: 'goal-form', label: 'Meta',
        fields: { name: 'goal-name', targetAmount: 'goal-amount', currentAmount: 'goal-current', deadline: 'goal-deadline' },
        name: g => g.name,
        refresh: () => { updateGoalsList(); updateGoalsPreview(); }
    },
    investments: {
        form: 'investment-form', label: 'Investimento',
        fields: { name: 'investment-name', type: 'investment-type', amount: 'investment-amount', currentValue: 'investment-current', date: 'investment-date', yieldRate: 'investment-yield' },
        name: i => i.name,
        refresh: () => updateInvestmentsList()
    },
    creditCards: {
        form: 'credit-card-form', label: 'Compra',
        fields: { cardName: 'card-name', description: 'card-description', totalAmount: 'card-amount', date: 'card-date', installments: 'card-installments', category: 'card-category' },
        name: c => `${c.cardName} — ${c.description}`,
        refresh: () => updateCreditCardsList()
    },
    monthlyBills: {
        form: 'bill-form', label: 'Conta',
        fields: { type: 'bill-type', amount: 'bill-amount', dueDay: 'bill-due-day', notes: 'bill-notes' },
        name: b => b.type,
        refresh: () => { updateBillsList(); checkBillsAlerts(); }
    }
};

// Coleção/id em edição (null quando o formulário está em modo "adicionar").
const editing = { collection: null, id: null };

function formatCurrency(value) {
    return (Number(value) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatPercent(value) {
    return `${(Number(value) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
}

// Lê valores digitados aceitando vírgula como separador decimal ("12,50").
function parseAmount(value) {
    if (typeof value === 'number') return value;
    const s = String(value ?? '').trim().replace(/\s|R\$/g, '');
    const normalized = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
    return parseFloat(normalized);
}

// Botões de editar/excluir exibidos em cada item das listas.
function itemActions(collection, id, extra = '') {
    const safeId = escapeHTML(id);
    return `
        <div class="item-actions">
            ${extra}
            <button type="button" class="icon-btn" data-action="edit" data-collection="${collection}" data-id="${safeId}" title="Editar" aria-label="Editar">
                <i class="fas fa-pen"></i>
            </button>
            <button type="button" class="icon-btn danger" data-action="delete" data-collection="${collection}" data-id="${safeId}" title="Excluir" aria-label="Excluir">
                <i class="fas fa-trash"></i>
            </button>
        </div>`;
}

// Grava um registro: atualiza se o formulário estiver em edição, senão cria.
async function saveRecord(collection, data, defaultsOnCreate = {}) {
    const userId = window.auth.currentUser.uid;
    const colRef = window.db.collection('users').doc(userId).collection(collection);
    const list = DB[collection];

    if (editing.collection === collection && editing.id) {
        const id = editing.id;
        await colRef.doc(id).update({
            ...data,
            updatedAt: serverTimestamp()
        });
        const index = list.findIndex(item => item.id === id);
        if (index >= 0) list[index] = { ...list[index], ...data };
        cancelEdit(collection);
        return { id, created: false };
    }

    const record = { ...defaultsOnCreate, ...data };
    const docRef = await colRef.add({
        ...record,
        createdAt: serverTimestamp()
    });
    list.push({ id: docRef.id, userId, ...record });
    document.getElementById(EDITABLE[collection].form)?.reset();
    fillDefaultDates();
    return { id: docRef.id, created: true };
}

function setFieldValue(inputId, value) {
    const el = document.getElementById(inputId);
    if (!el) return;
    const v = value ?? '';
    // Garante que o valor salvo exista no <select> (ex.: categoria removida).
    if (el.tagName === 'SELECT' && v !== '' && ![...el.options].some(o => o.value === String(v))) {
        const opt = document.createElement('option');
        opt.value = v;
        opt.textContent = v;
        el.appendChild(opt);
    }
    el.value = v;
}

function startEdit(collection, id) {
    const config = EDITABLE[collection];
    const item = DB[collection].find(x => x.id === id);
    if (!config || !item) return;

    if (editing.collection && editing.collection !== collection) cancelEdit(editing.collection);
    if (collection === 'transactions') loadCategories();

    Object.entries(config.fields).forEach(([prop, inputId]) => setFieldValue(inputId, item[prop]));

    editing.collection = collection;
    editing.id = id;

    const form = document.getElementById(config.form);
    const card = form.closest('.card');
    const title = card?.querySelector('.card-title');
    const submit = form.querySelector('button[type="submit"]');

    if (title && !title.dataset.original) title.dataset.original = title.innerHTML;
    if (title) title.innerHTML = `<i class="fas fa-pen"></i> Editar ${config.label.toLowerCase()}`;
    if (submit && !submit.dataset.original) submit.dataset.original = submit.innerHTML;
    if (submit) submit.innerHTML = '<i class="fas fa-save"></i> Salvar alterações';

    if (!form.querySelector('.btn-cancel-edit')) {
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'btn btn-ghost form-full btn-cancel-edit';
        cancel.innerHTML = '<i class="fas fa-times"></i> Cancelar edição';
        cancel.addEventListener('click', () => cancelEdit(collection));
        form.appendChild(cancel);
    }
    setFormExpanded(card, true);
    card?.classList.add('is-editing');
    card?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    form.querySelector('input, select, textarea')?.focus({ preventScroll: true });
}

function cancelEdit(collection) {
    const config = EDITABLE[collection];
    if (!config) return;
    const form = document.getElementById(config.form);
    if (form) {
        form.reset();
        const card = form.closest('.card');
        const title = card?.querySelector('.card-title');
        const submit = form.querySelector('button[type="submit"]');
        if (title?.dataset.original) title.innerHTML = title.dataset.original;
        if (submit?.dataset.original) submit.innerHTML = submit.dataset.original;
        form.querySelector('.btn-cancel-edit')?.remove();
        fillDefaultDates();
        card?.classList.remove('is-editing');
    }
    if (editing.collection === collection) {
        editing.collection = null;
        editing.id = null;
    }
}

async function deleteRecord(collection, id) {
    const config = EDITABLE[collection];
    const item = DB[collection]?.find(x => x.id === id);
    if (!config || !item) return;

    if (!confirm(`Excluir ${config.label.toLowerCase()} "${config.name(item)}"? Esta ação não pode ser desfeita.`)) return;

    try {
        const userId = window.auth.currentUser.uid;
        await window.db.collection('users').doc(userId).collection(collection).doc(id).delete();
        DB[collection] = DB[collection].filter(x => x.id !== id);
        if (editing.collection === collection && editing.id === id) cancelEdit(collection);

        // Lançamento de uma série fixa: este mês não é recriado.
        if (collection === 'transactions' && item.seriesId) {
            await skipRecurringMonth(item).catch(error => console.error(error));
        }

        // Despesa gerada pelo pagamento de uma conta: a conta volta a ficar pendente.
        if (collection === 'transactions' && item.billId) {
            const bill = DB.monthlyBills.find(b => b.id === item.billId);
            if (bill?.payments?.some(p => p.transactionId === id)) {
                bill.payments = bill.payments.filter(p => p.transactionId !== id);
                await window.db.collection('users').doc(userId).collection('monthlyBills').doc(bill.id).update({ payments: bill.payments });
                updateBillsList();
                checkBillsAlerts();
            }
        }
        config.refresh();
        notify.success(`${config.label} excluído(a).`);
    } catch (error) {
        console.error('Erro ao excluir:', error);
        notify.error('Erro ao excluir. Tente novamente.');
    }
}

// Adiciona um valor ao que já foi guardado em uma meta.
async function addToGoal(id) {
    const goal = DB.goals.find(g => g.id === id);
    if (!goal) return;
    const input = prompt(`Quanto você guardou para "${goal.name}"? Para retirar, use um valor negativo (ex.: -100).`, '');
    if (input === null) return;
    const value = parseAmount(input);
    if (!Number.isFinite(value) || value === 0) {
        notify.error('Informe um valor válido.');
        return;
    }
    const currentAmount = Math.max(0, round2((goal.currentAmount || 0) + value));
    // Registra o movimento real (uma retirada não passa do que estava guardado).
    const delta = round2(currentAmount - (goal.currentAmount || 0));
    if (delta === 0) {
        notify.error('A meta não tem saldo para retirar.');
        return;
    }
    const deposits = [...(goal.deposits || []), { date: todayISO(), amount: delta }];
    try {
        const userId = window.auth.currentUser.uid;
        await window.db.collection('users').doc(userId).collection('goals').doc(id).update({
            currentAmount,
            deposits,
            updatedAt: serverTimestamp()
        });
        goal.currentAmount = currentAmount;
        goal.deposits = deposits;
        EDITABLE.goals.refresh();
        updateDashboard();
        notify.success(currentAmount >= goal.targetAmount
            ? `Meta "${goal.name}" atingida. Parabéns!`
            : delta > 0
                ? `${formatCurrency(delta)} guardados em "${goal.name}". Agora são ${formatCurrency(currentAmount)} de ${formatCurrency(goal.targetAmount)}.`
                : `${formatCurrency(-delta)} retirados de "${goal.name}".`);
    } catch (error) {
        console.error('Erro ao atualizar meta:', error);
        notify.error('Erro ao atualizar a meta.');
    }
}

// Exclui uma categoria criada pelo usuário (lançamentos antigos mantêm o nome).
async function deleteCategory(id) {
    const cat = DB.categories.find(c => c.id === id);
    if (!cat) return;
    if (!confirm(`Excluir a categoria "${cat.name}"? Os lançamentos já registrados continuam com esse nome.`)) return;
    try {
        const userId = window.auth.currentUser.uid;
        await window.db.collection('users').doc(userId).collection('categories').doc(id).delete();
        DB.categories = DB.categories.filter(c => c.id !== id);
        updateCategoriesList();
        loadCategories();
        notify.success('Categoria excluída.');
    } catch (error) {
        console.error('Erro ao excluir categoria:', error);
        notify.error('Erro ao excluir categoria.');
    }
}

// Um único listener para todos os botões de ação das listas.
document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const { action, collection, id } = btn.dataset;
    if (action === 'edit') startEdit(collection, id);
    else if (action === 'delete') deleteRecord(collection, id);
    else if (action === 'goal-add') addToGoal(id);
    else if (action === 'delete-category') deleteCategory(id);
    else if (action === 'recurring-edit') editRecurringAmount(id);
    else if (action === 'recurring-stop') stopRecurring(id);
});

// ========== FUNÇÕES AUXILIARES ==========
function showAlert(id, message) {
    const alert = document.getElementById(id);
    if (alert) {
        alert.textContent = message;
        alert.classList.remove('hidden');
    }
}

function hideAlert(id) {
    const alert = document.getElementById(id);
    if (alert) {
        alert.classList.add('hidden');
    }
}

function formatDate(dateString) {
    const date = parseLocalDate(dateString);
    return date.toLocaleDateString('pt-BR', { 
        day: '2-digit', 
        month: 'long', 
        year: 'numeric' 
    });
}

// ========== SENHA ==========
function togglePassword(inputId, button) {
    const input = document.getElementById(inputId);
    const icon = button.querySelector('i');
    
    if (input.type === 'password') {
        input.type = 'text';
        icon.classList.remove('fa-eye');
        icon.classList.add('fa-eye-slash');
    } else {
        input.type = 'password';
        icon.classList.remove('fa-eye-slash');
        icon.classList.add('fa-eye');
    }
}

function checkPasswordStrength(password) {
    let score = 0;
    
    if (password.length >= 8) score++;
    if (password.length >= 12) score++;
    if (/[A-Z]/.test(password)) score++;
    if (/[a-z]/.test(password)) score++;
    if (/[0-9]/.test(password)) score++;
    if (/[!@#$%^&*(),.?":{}|<>]/.test(password)) score++;
    
    let strength = {
        text: '',
        class: '',
        score: score
    };
    
    if (score <= 2) {
        strength.text = 'Senha fraca';
        strength.class = 'weak';
    } else if (score <= 4) {
        strength.text = 'Senha média';
        strength.class = 'medium';
    } else {
        strength.text = 'Senha forte';
        strength.class = 'strong';
    }
    
    return strength;
}

// ========== TERMOS E PRIVACIDADE ==========
function showTerms() {
    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    modal.innerHTML = `
        <div class="modal-content">
            <div class="modal-header">
                <h2>Termos de uso</h2>
            </div>
            <div class="modal-body">
                <h3>1. Aceitação dos Termos</h3>
                <p>Ao usar o FinControl Pro, você concorda com estes termos.</p>
                
                <h3>2. Uso do Serviço</h3>
                <p>O FinControl Pro é uma ferramenta de gestão financeira pessoal.</p>
                
                <h3>3. Privacidade</h3>
                <p>Seus dados são privados e criptografados.</p>
                
                <h3>4. Contato</h3>
                <p>felipe.pessoall2026@gmail.com</p>
            </div>
            <div class="modal-footer">
                <button class="btn btn-primary" onclick="this.closest('.modal-overlay').remove()">
                    Fechar
                </button>
            </div>
        </div>
    `;
    
    modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.remove();
    });
    
    document.body.appendChild(modal);
}

function showPrivacy() {
    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    modal.innerHTML = `
        <div class="modal-content">
            <div class="modal-header">
                <h2>Política de privacidade</h2>
            </div>
            <div class="modal-body">
                <h3>1. Coleta de Dados</h3>
                <p>Coletamos: nome, email e dados financeiros.</p>
                
                <h3>2. Uso dos Dados</h3>
                <p>Para fornecer funcionalidades do app.</p>
                
                <h3>3. Segurança</h3>
                <p>Dados criptografados e protegidos.</p>
            </div>
            <div class="modal-footer">
                <button class="btn btn-primary" onclick="this.closest('.modal-overlay').remove()">
                    Fechar
                </button>
            </div>
        </div>
    `;
    
    modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.remove();
    });
    
    document.body.appendChild(modal);
}

// ========== TEMA ==========
function loadTheme() {
    const savedTheme = localStorage.getItem('fincontrol-theme') || 'light';
    applyTheme(savedTheme);
}

function applyTheme(theme) {
    const body = document.body;
    const html = document.documentElement;
    const themeIcon = document.querySelector('#theme-toggle i');
    
    body.classList.remove('light-theme', 'dark-theme');
    html.classList.remove('light-theme', 'dark-theme');
    
    document.querySelectorAll('.theme-option').forEach(btn => {
        btn.classList.remove('active');
        if (btn.dataset.theme === theme) {
            btn.classList.add('active');
        }
    });
    
    if (theme === 'auto') {
        const isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        body.classList.add(isDark ? 'dark-theme' : 'light-theme');
        html.classList.add(isDark ? 'dark-theme' : 'light-theme');
        if (themeIcon) {
            themeIcon.className = isDark ? 'fas fa-sun' : 'fas fa-moon';
        }
    } else {
        body.classList.add(`${theme}-theme`);
        html.classList.add(`${theme}-theme`);
        if (themeIcon) {
            themeIcon.className = theme === 'dark' ? 'fas fa-sun' : 'fas fa-moon';
        }
    }
    
    localStorage.setItem('fincontrol-theme', theme);

    // Gráficos leem as cores do tema: redesenha ao trocar.
    if (typeof updateAllCharts === 'function' && DB.currentUser) updateAllCharts();
}

function setTheme(theme) {
    applyTheme(theme);
}

function toggleTheme() {
    const currentTheme = localStorage.getItem('fincontrol-theme') || 'light';
    const newTheme = currentTheme === 'light' ? 'dark' : 'light';
    applyTheme(newTheme);
}

// Keep the automatic theme synchronized when the operating system preference changes.
(function syncSystemThemePreference() {
    if (!window.matchMedia) return;

    const colorSchemeQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const syncTheme = () => {
        if (localStorage.getItem('fincontrol-theme') === 'auto') {
            applyTheme('auto');
        }
    };

    if (typeof colorSchemeQuery.addEventListener === 'function') {
        colorSchemeQuery.addEventListener('change', syncTheme);
    } else if (typeof colorSchemeQuery.addListener === 'function') {
        // Compatibility with older browsers.
        colorSchemeQuery.addListener(syncTheme);
    }
})();

console.log('✅ FinControl Pro v4.0 carregado!');
