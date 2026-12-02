// =============================================
// FINCONTROL PRO - DADOS E LOGIN NO SUPABASE
// Expõe window.auth e window.db com o mesmo jeito de uso que o app já tinha
// (coleções do usuário com add/set/update/delete/get e lotes), gravando tudo
// na tabela public.user_documents. Cada usuário só acessa as próprias linhas (RLS).
// =============================================
(function () {
    const config = window.SUPABASE_CONFIG || {};
    if (!window.supabase?.createClient || !config.url || !config.key) {
        console.error('Supabase não configurado: confira SUPABASE_CONFIG no index.html.');
        return;
    }

    const client = window.supabase.createClient(config.url, config.key, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' }
    });
    window.supabaseClient = client;

    const TABLE = 'user_documents';
    const PAGE = 1000;     // linhas por leitura (limite padrão da API)
    const CHUNK = 500;     // linhas por gravação em lote

    // Data de criação/edição gravada junto do registro.
    window.serverTimestamp = () => new Date().toISOString();

    // Erros do Supabase viram Error com .code, como o app já trata.
    function fail(error, fallbackCode) {
        if (!error) return;
        const err = new Error(error.message || 'Erro no Supabase');
        err.code = error.code || fallbackCode || 'unknown';
        err.status = error.status;
        throw err;
    }

    function newId() {
        const bytes = crypto.getRandomValues(new Uint8Array(15));
        return Array.from(bytes, b => 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'[b % 62]).join('').slice(0, 20);
    }

    // JSON limpo: sem undefined, datas viram texto ISO.
    const clean = (data) => JSON.parse(JSON.stringify(data ?? {}));

    function requireUser() {
        const user = window.auth.currentUser;
        if (!user) {
            const err = new Error('Sessão expirada. Entre de novo.');
            err.code = 'unauthenticated';
            throw err;
        }
        return user.uid;
    }

    // ---------- Registros ----------
    class DocRef {
        constructor(collection, id) { this.collection = collection; this.id = id; }

        async set(data) {
            const { error } = await client.from(TABLE).upsert(
                { user_id: requireUser(), collection: this.collection, id: this.id, data: clean(data) },
                { onConflict: 'user_id,collection,id' });
            fail(error);
        }

        async update(patch) {
            requireUser();
            const { error } = await client.rpc('patch_user_document',
                { p_collection: this.collection, p_id: this.id, p_patch: clean(patch) });
            fail(error);
        }

        async delete() {
            const { error } = await client.from(TABLE).delete()
                .eq('user_id', requireUser()).eq('collection', this.collection).eq('id', this.id);
            fail(error);
        }

        async get() {
            const { data, error } = await client.from(TABLE).select('data')
                .eq('user_id', requireUser()).eq('collection', this.collection).eq('id', this.id).maybeSingle();
            fail(error);
            return { id: this.id, exists: !!data, data: () => (data ? data.data : undefined) };
        }
    }

    class CollectionRef {
        constructor(name) { this.name = name; }

        doc(id) { return new DocRef(this.name, id || newId()); }

        async add(data) {
            const ref = this.doc();
            await ref.set(data);
            return ref;
        }

        async get() {
            const userId = requireUser();
            const rows = [];
            for (let from = 0; ; from += PAGE) {
                const { data, error } = await client.from(TABLE).select('id, data')
                    .eq('user_id', userId).eq('collection', this.name)
                    .order('created_at', { ascending: true }).order('id', { ascending: true })
                    .range(from, from + PAGE - 1);
                fail(error);
                rows.push(...data);
                if (data.length < PAGE) break;
            }
            const docs = rows.map(row => ({ id: row.id, ref: new DocRef(this.name, row.id), data: () => row.data }));
            return { empty: docs.length === 0, size: docs.length, docs };
        }
    }

    // users/{uid}: o próprio documento é o perfil; as subcoleções são os dados.
    class UserRef {
        constructor(uid) { this.uid = uid; this.profile = new DocRef('profile', 'profile'); }
        collection(name) { return new CollectionRef(name); }
        set(data) { return this.profile.set(data); }
        update(data) { return this.profile.update(data); }
        get() { return this.profile.get(); }
    }

    // Lote de gravações. Agrupa por tipo para usar poucas requisições.
    class Batch {
        constructor() { this.ops = []; }
        set(ref, data) { this.ops.push({ type: 'set', ref, data }); return this; }
        update(ref, data) { this.ops.push({ type: 'update', ref, data }); return this; }
        delete(ref) { this.ops.push({ type: 'delete', ref }); return this; }

        async commit() {
            const userId = requireUser();
            const sets = this.ops.filter(o => o.type === 'set')
                .map(o => ({ user_id: userId, collection: o.ref.collection, id: o.ref.id, data: clean(o.data) }));
            for (let i = 0; i < sets.length; i += CHUNK) {
                const { error } = await client.from(TABLE)
                    .upsert(sets.slice(i, i + CHUNK), { onConflict: 'user_id,collection,id' });
                fail(error);
            }

            const deletes = {};
            this.ops.filter(o => o.type === 'delete').forEach(o => {
                (deletes[o.ref.collection] ||= []).push(o.ref.id);
            });
            for (const [collection, ids] of Object.entries(deletes)) {
                for (let i = 0; i < ids.length; i += CHUNK) {
                    const { error } = await client.from(TABLE).delete()
                        .eq('user_id', userId).eq('collection', collection).in('id', ids.slice(i, i + CHUNK));
                    fail(error);
                }
            }

            for (const o of this.ops.filter(op => op.type === 'update')) await o.ref.update(o.data);
            this.ops = [];
        }
    }

    window.db = {
        collection(name) {
            if (name !== 'users') throw new Error(`Coleção desconhecida: ${name}`);
            return { doc: (uid) => new UserRef(uid) };
        },
        batch: () => new Batch()
    };

    // ---------- Login ----------
    function toUser(user) {
        if (!user) return null;
        const meta = user.user_metadata || {};
        return {
            uid: user.id,
            email: user.email,
            displayName: meta.full_name || meta.name || null,
            avatarUrl: meta.avatar_url || meta.picture || null,
            provider: user.app_metadata?.provider || 'email'
        };
    }

    let currentUser = null;
    const listeners = [];
    let settled = false;

    function emit(user) {
        const previous = currentUser?.uid || null;
        currentUser = toUser(user);
        const changed = (currentUser?.uid || null) !== previous;
        if (!settled || changed) {
            settled = true;
            // Fora do callback do Supabase, para não travar a sessão em chamadas aninhadas.
            listeners.forEach(cb => setTimeout(() => cb(currentUser), 0));
        }
    }

    client.auth.onAuthStateChange((event, session) => {
        if (event === 'USER_UPDATED' && session?.user && currentUser) {
            currentUser = toUser(session.user);
            return;
        }
        emit(session?.user || null);
    });

    // Voltou do Google com erro (ex.: cancelou): mostra o motivo na tela de login.
    const params = new URLSearchParams(location.hash.slice(1) || location.search);
    const oauthError = params.get('error_description') || params.get('error');
    if (oauthError) {
        window.authRedirectError = oauthError.replace(/\+/g, ' ');
        history.replaceState(null, '', location.pathname);
    }

    const redirectTo = () => `${location.origin}${location.pathname}`;

    window.auth = {
        get currentUser() { return currentUser; },

        onAuthStateChanged(callback) {
            listeners.push(callback);
            if (settled) setTimeout(() => callback(currentUser), 0);
            return () => listeners.splice(listeners.indexOf(callback), 1);
        },

        // Devolve { needsConfirmation } quando o projeto exige confirmar o e-mail.
        async signUp(email, password, name) {
            const { data, error } = await client.auth.signUp({
                email, password,
                options: { data: { full_name: name }, emailRedirectTo: redirectTo() }
            });
            fail(error);
            // E-mail já cadastrado com confirmação ligada: o Supabase não acusa erro, mas não cria identidade.
            if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
                const err = new Error('E-mail já cadastrado');
                err.code = 'user_already_exists';
                throw err;
            }
            return { needsConfirmation: !data.session };
        },

        async signInWithPassword(email, password) {
            const { error } = await client.auth.signInWithPassword({ email, password });
            fail(error);
        },

        async signInWithGoogle() {
            const { error } = await client.auth.signInWithOAuth({
                provider: 'google',
                options: { redirectTo: redirectTo(), queryParams: { prompt: 'select_account' } }
            });
            fail(error);
        },

        async resetPassword(email) {
            const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: redirectTo() });
            fail(error);
        },

        async updatePassword(password) {
            const { error } = await client.auth.updateUser({ password });
            fail(error);
        },

        onPasswordRecovery(callback) {
            client.auth.onAuthStateChange((event) => {
                if (event === 'PASSWORD_RECOVERY') setTimeout(callback, 0);
            });
        },

        async signOut() {
            const { error } = await client.auth.signOut();
            fail(error);
        }
    };
})();
