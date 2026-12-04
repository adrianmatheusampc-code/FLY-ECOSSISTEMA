// =====================================================================
// FLY · APP FLY — o catálogo do Fly App, editado dentro do Ecossistema.
//
// Passeios (preço de venda, preço de compra por fornecedor e margem),
// pacotes (preços por pessoa, textos, foto e roteiro), fornecedores e
// o câmbio/adicionais. Tudo fica no banco do Fly App (o "cérebro"): só
// a equipe (admin/ops) edita, e preço de compra e fornecedores nunca vão
// para o app do cliente. Usa o mesmo login da aba Clientes.
//
// Aparece dentro do produto APP (Produtos → APP), como abas da página, e
// também em tela cheia quando aberto pela aba Clientes.
// =====================================================================
(function () {
  'use strict';
  if (window.__flyCatalogo) return;

  const CFG = {
    url: 'https://kysqnvlmmwskzabntxfj.supabase.co',
    key: 'sb_publishable_KUnWd1lU5WZARmrjV72eZQ_mIVDrXKU',
    bucket: 'catalogo',
    storageKey: 'fly-cerebro-auth'
  };
  const NIVEIS = { std: 'Standard', black: 'Fly Black', bil: 'Billionaire' };
  const MOEDAS = ['AED', 'USD', 'EUR', 'BRL'];
  const ABAS = [['passeios', 'Passeios'], ['pacotes', 'Pacotes'], ['fornecedores', 'Fornecedores'], ['ajustes', 'Câmbio e adicionais']];
  const ERROS = {
    acesso_negado: 'Essa conta não tem acesso de equipe no Fly App.',
    nome_invalido: 'Confira o nome (pelo menos 2 letras).',
    modo_invalido: 'Escolha se o preço é por pessoa ou por grupo.',
    preco_invalido: 'Confira o preço de venda.',
    max_invalido: 'Máximo de pessoas: de 1 a 100.',
    passeio_id_invalido: 'Esse passeio tem um código inválido.',
    fornecedor_inexistente: 'Esse fornecedor não existe mais. Escolha outro.',
    preco_compra_invalido: 'Confira o preço de compra.',
    moeda_invalida: 'Escolha a moeda.',
    cambio_invalido: 'O câmbio precisa ser maior que zero.',
    pacote_id_invalido: 'Esse pacote tem um código inválido.',
    titulo_invalido: 'O nome do pacote precisa ter de 3 a 80 letras.',
    nivel_invalido: 'Escolha o nível do pacote.',
    faixa_invalida: 'Os preços são para 1, 2 ou 4 pessoas.',
    faixas_incompletas: 'Preencha os preços para 1, 2 e 4 pessoas.',
    parcela_invalida: 'Confira o valor da parcela.',
    roteiro_sem_titulo: 'Dê um título para cada dia do roteiro.'
  };

  // ------------------------------------------------------------------
  // utilidades
  // ------------------------------------------------------------------
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const semAcento = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  function brl(n) {
    if (n == null || n === '' || isNaN(Number(n))) return '—';
    const v = Number(n);
    return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
  }
  function lerValor(s) {
    let t = String(s == null ? '' : s).trim().replace(/[R$\s]/g, '');
    if (!t) return null;
    if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
    else if ((t.match(/\./g) || []).length > 1 || /\.\d{3}$/.test(t)) t = t.replace(/\./g, '');
    const n = Number(t);
    return isFinite(n) ? n : NaN;
  }
  const valorInput = (n) => (n == null || n === '' ? '' : Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 4 }));
  const linhasDe = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean);
  const virgulas = (s) => String(s || '').split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
  function emMoeda(n, m) {
    if (n == null || n === '' || isNaN(Number(n))) return '—';
    if (!m || m === 'BRL') return brl(n);
    return m + ' ' + Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  }
  const pct = (x) => (x == null || !isFinite(x) ? '—' : Math.round(x * 100) + '%');
  function iniciais(s) {
    const p = String(s || '').trim().split(/\s+/).filter(Boolean);
    if (!p.length) return '?';
    return ((p[0][0] || '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
  }
  let seqLinha = 0;
  const novaChave = () => 'k' + (++seqLinha);

  // ------------------------------------------------------------------
  // banco do Fly App (o mesmo login da aba Clientes)
  // ------------------------------------------------------------------
  let sb = null;
  function cliente() {
    if (window.__flyCerebro && window.__flyCerebro.cliente) return window.__flyCerebro.cliente();
    if (!sb) {
      if (!window.supabase || !window.supabase.createClient) throw new Error('Sem conexão com o banco do Fly App (a biblioteca não carregou).');
      sb = window.supabase.createClient(CFG.url, CFG.key, {
        auth: { storageKey: CFG.storageKey, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
      });
    }
    return sb;
  }
  const apiReal = {
    async sessao() { const { data } = await cliente().auth.getSession(); return (data && data.session) || null; },
    async entrar(email, senha) {
      const { data, error } = await cliente().auth.signInWithPassword({ email, password: senha });
      if (error) throw error;
      return data.session;
    },
    async sair() { try { await cliente().auth.signOut(); } catch (e) { } },  // já saiu
    async rpc(fn, args) {
      const { data, error } = await cliente().rpc(fn, args || {});
      if (error) throw error;
      return data;
    },
    async enviarFoto(path, blob, tipo) {
      const pasta = cliente().storage.from(CFG.bucket);
      const { error } = await pasta.upload(path, blob, { contentType: tipo || 'image/jpeg', upsert: false, cacheControl: '31536000' });
      if (error) throw error;
      return pasta.getPublicUrl(path).data.publicUrl;
    }
  };
  // window.__flyCatMock: usado só nos testes da tela, sem banco.
  const api = window.__flyCatMock || apiReal;

  function msgErro(e) {
    const m = String((e && (e.message || e.error_description || e.msg)) || e || '');
    const det = String((e && e.details) || '');
    if (/Invalid login credentials/i.test(m)) return 'E-mail ou senha errados.';
    if (/Email not confirmed/i.test(m)) return 'Esse e-mail ainda não foi confirmado.';
    if (/Failed to fetch|NetworkError|Load failed|network/i.test(m)) return 'Sem conexão com o banco do Fly App. Tenta de novo em instantes.';
    if (/mime type|not supported|invalid_mime/i.test(m)) return 'Formato de foto não aceito. Use JPG, PNG ou WebP.';
    if (/exceeded|too large|Payload too large/i.test(m)) return 'Foto grande demais (até 10 MB).';
    const k = Object.keys(ERROS).find((key) => m.includes(key));
    if (k === 'preco_invalido' && /^[124]$/.test(det)) return `Confira o preço para ${det} pessoa${det === '1' ? '' : 's'}.`;
    if (k === 'parcela_invalida' && /^[124]$/.test(det)) return `Confira a parcela para ${det} pessoa${det === '1' ? '' : 's'}.`;
    if (k === 'roteiro_sem_titulo' && det) return `Dê um título para o dia ${det} do roteiro.`;
    if (k === 'cambio_invalido' && det) return `O câmbio do ${det} precisa ser maior que zero.`;
    if (k) return ERROS[k];
    if (/Could not find the function|PGRST202|does not exist/i.test(m)) return 'O catálogo ainda está sendo ligado ao banco do Fly App. Tente de novo em alguns minutos.';
    return 'Não deu certo: ' + m.slice(0, 180);
  }
  const ehSessaoVencida = (e) => /JWT|jwt expired|invalid claim|refresh token/i.test(String((e && e.message) || ''));

  // ------------------------------------------------------------------
  // fotos: reduzidas no aparelho e guardadas na pasta pública do catálogo
  // ------------------------------------------------------------------
  function escolherArquivos(accept, multiplos) {
    return new Promise((res) => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = accept;
      inp.multiple = !!multiplos;
      inp.style.display = 'none';
      inp.addEventListener('change', () => { res([...(inp.files || [])]); inp.remove(); });
      document.body.appendChild(inp);
      inp.click();
    });
  }
  async function reduzir(file, lado, qualidade) {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const k = Math.min(1, lado / Math.max(bmp.width, bmp.height));
      const w = Math.max(1, Math.round(bmp.width * k));
      const h = Math.max(1, Math.round(bmp.height * k));
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      cv.getContext('2d').drawImage(bmp, 0, 0, w, h);
      if (bmp.close) bmp.close();
      return await new Promise((r) => cv.toBlob(r, 'image/jpeg', qualidade));
    } catch (e) {
      return null; // ex.: HEIC no Chrome
    }
  }
  const novoId = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  async function enviarFotos(arquivos, pasta) {
    const urls = [];
    for (let i = 0; i < arquivos.length; i++) {
      toast(arquivos.length > 1 ? `Enviando foto ${i + 1} de ${arquivos.length}…` : 'Enviando foto…');
      const f = arquivos[i];
      try {
        const reduzida = await reduzir(f, 1800, 0.86);
        let blob = reduzida, tipo = 'image/jpeg', ext = 'jpg';
        if (!reduzida) {
          if (!/^image\/(jpeg|png|webp)$/.test(f.type)) throw new Error('mime type not supported');
          blob = f; tipo = f.type; ext = f.type === 'image/png' ? 'png' : f.type === 'image/webp' ? 'webp' : 'jpg';
        }
        urls.push(await api.enviarFoto(`${pasta}/${novoId()}.${ext}`, blob, tipo));
      } catch (e) {
        console.warn('[FLY App] foto:', e);
        toast(msgErro(e), true);
      }
    }
    return urls;
  }

  // ------------------------------------------------------------------
  // estado e montagem
  // ------------------------------------------------------------------
  const S = { view: 'login', aba: 'passeios', dados: null, carregou: false, q: '', cat: '', arquivados: false, precoRapido: null, edit: null, selNovo: null,
    modo: 'tela', painel: null, abasHub: null };
  let raiz = null, fora = null, tela = null, camada = null, camada2 = null, toastEl = null, toastTimer = 0, resposta2 = null;
  const noProdutoAgora = () => S.modo === 'produto';

  const ICONE_BUSCA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>';
  const ICONE_SAIR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><path d="M10 17l-5-5 5-5"/><path d="M5 12h11"/></svg>';

  function montar() {
    if (raiz) return;
    raiz = document.createElement('div');
    raiz.className = 'fcl fct';
    raiz.id = 'flyCat';
    raiz.hidden = true;
    raiz.setAttribute('role', 'dialog');
    raiz.setAttribute('aria-label', 'App Fly: passeios, pacotes e preços');
    raiz.innerHTML = '<div class="fcl__tela"></div>';
    document.body.appendChild(raiz);
    // Janelas e avisos ficam fora da tela, direto na página: funcionam igual em tela cheia e dentro do produto APP.
    fora = document.createElement('div');
    fora.className = 'fcl fct fct-fora';
    fora.innerHTML = '<div class="fcl-camada" data-camada="1" hidden></div><div class="fcl-camada fct-camada2" data-camada="2" hidden></div><div class="fcl-toast" role="status" aria-live="polite"></div>';
    document.body.appendChild(fora);
    tela = raiz.querySelector('.fcl__tela');
    camada = fora.querySelector('[data-camada="1"]');
    camada2 = fora.querySelector('[data-camada="2"]');
    toastEl = fora.querySelector('.fcl-toast');
    [raiz, fora].forEach((el) => {
      el.addEventListener('click', aoClicar);
      el.addEventListener('input', aoDigitar);
      el.addEventListener('change', aoMudar);
      el.addEventListener('submit', aoEnviar);
    });
    // Fase de captura: o Esc que fecha uma janela daqui não chega no Esc do site (que volta uma tela).
    window.addEventListener('keydown', aoTeclar, true);
  }
  const dentro = (el) => !!el && ((raiz && raiz.contains(el)) || (fora && fora.contains(el)));

  function toast(msg, erro) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.toggle('erro', !!erro);
    toastEl.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('on'), erro ? 5200 : 3000);
  }

  async function abrir(aba) {
    montar();
    if (aba && ABAS.some((a) => a[0] === aba)) S.aba = aba;
    // Se a página do produto APP está na tela, vai direto para ela.
    if (S.painel && document.contains(S.painel) && S.painel.closest('.hub') && S.painel.closest('.hub').offsetParent !== null) {
      irParaAba(S.aba);
      S.painel.closest('.hub').scrollIntoView({ block: 'start' });
      return;
    }
    S.modo = 'tela';
    if (raiz.parentElement !== document.body) document.body.appendChild(raiz);
    raiz.classList.remove('fct--embutido');
    raiz.hidden = false;
    document.body.classList.add('fly-cli-open');
    try { window.__flyTimelineLanding && window.__flyTimelineLanding.setActive && window.__flyTimelineLanding.setActive(false); } catch (e) { }
    if (S.carregou) { renderTela(); carregar(); return; }
    renderCarregando('Abrindo o App Fly…');
    let sessao = null;
    try { sessao = await api.sessao(); } catch (e) { }  // sem sessão
    if (!sessao) return renderLogin();
    await carregar(true);
  }
  function fechar() {
    if (!raiz || raiz.hidden || noProdutoAgora()) return;
    fecharDialogo2(true);
    fecharDialogo();
    raiz.hidden = true;
    document.body.classList.remove('fly-cli-open');
    const grid = document.getElementById('gridView');
    if (grid && !grid.classList.contains('hidden')) {
      try { window.__flyTimelineLanding && window.__flyTimelineLanding.setActive && window.__flyTimelineLanding.setActive(true); } catch (e) { }
    }
    // A página do produto APP continua mostrando o catálogo.
    if (S.painel && document.contains(S.painel)) embutir(S.painel);
  }

  // ------------------------------------------------------------------
  // dentro do produto APP (Produtos → APP): abas na própria página
  // ------------------------------------------------------------------
  function embutir(painel) {
    montar();
    S.modo = 'produto';
    S.painel = painel;
    raiz.classList.add('fct--embutido');
    raiz.hidden = false;
    if (raiz.parentElement !== painel) painel.appendChild(raiz);
    if (S.carregou) renderTela();
  }
  function irParaAba(k) {
    if (!ABAS.some((a) => a[0] === k)) k = 'passeios';
    S.aba = k;
    S.precoRapido = null;
    if (noProdutoAgora() && S.abasHub) {
      const hub = S.painel && S.painel.closest('.hub');
      if (hub) {
        hub.querySelectorAll('.hub-tab').forEach((b) => b.classList.toggle('active', b === S.abasHub[k]));
        hub.querySelectorAll('.hub-panel').forEach((p) => p.classList.toggle('hidden', p !== S.painel));
      }
    }
    if (S.view === 'tela' || S.view === 'carregando') { if (S.carregou) renderTela(); }
  }
  async function noProduto(hub) {
    const abas = hub && hub.querySelector('.hub-tabs');
    if (!abas) return;
    montar();
    const painel = document.createElement('div');
    painel.className = 'hub-panel fct-painel';
    painel.dataset.panel = 'appfly';
    S.abasHub = {};
    const primeira = abas.firstChild;
    ABAS.forEach(([k, t]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'hub-tab fct-hubtab';
      b.dataset.tab = 'appfly-' + k;
      b.textContent = t.toUpperCase();
      b.addEventListener('click', () => irParaAba(k));
      abas.insertBefore(b, primeira);
      S.abasHub[k] = b;
    });
    abas.insertBefore(Object.assign(document.createElement('span'), { className: 'fct-hubsep' }), primeira);
    abas.after(painel);
    hub.querySelectorAll('.hub-panel').forEach((p) => p.classList.toggle('hidden', p !== painel));
    hub.querySelectorAll('.hub-tab').forEach((b) => b.classList.toggle('active', b === S.abasHub[S.aba]));
    embutir(painel);
    if (S.carregou) { renderTela(); carregar(); return; }
    renderCarregando('Abrindo o catálogo do app…');
    let sessao = null;
    try { sessao = await api.sessao(); } catch (e) { }  // sem sessão
    if (!sessao) return renderLogin();
    await carregar(true);
  }
  function normalizar(d) {
    d = d || {};
    return { pacotes: d.pacotes || [], adicionais: d.adicionais || [], passeios: d.passeios || [], fornecedores: d.fornecedores || [], cambio: d.cambio || {} };
  }
  async function carregar(primeira) {
    if (primeira) renderCarregando('Carregando o catálogo…');
    try {
      S.dados = normalizar(await api.rpc('eco_catalogo'));
      S.carregou = true;
      if (['login', 'carregando', 'erro', 'tela'].includes(S.view)) renderTela(true);
    } catch (e) {
      if (String((e && e.message) || '').includes('acesso_negado')) {
        await api.sair();
        S.carregou = false;
        return renderLogin('Essa conta não tem acesso de equipe no Fly App. Entre com a sua conta de admin.');
      }
      if (ehSessaoVencida(e)) {
        await api.sair();
        S.carregou = false;
        return renderLogin('Sua sessão expirou. Entre de novo.');
      }
      if (!S.carregou) renderErro(msgErro(e)); else toast(msgErro(e), true);
    }
  }

  // ------------------------------------------------------------------
  // telas simples
  // ------------------------------------------------------------------
  function topoSimples() {
    if (noProdutoAgora()) return '';
    return `<header class="fcl__top fcl__top--simples">
      <div class="fcl__marca"><span class="fcl__kicker">ECOSSISTEMA FLY</span><h1 class="fcl__titulo">APP FLY</h1></div>
      <div></div>
      <div class="fcl__acoes"><button class="fcl-icone" data-a="fechar" aria-label="Fechar" title="Fechar (Esc)">×</button></div>
    </header>`;
  }
  function renderCarregando(txt) {
    S.view = 'carregando';
    tela.innerHTML = topoSimples() + `<div class="fcl-carregando"><span class="fcl-spin"></span>${esc(txt || 'Carregando…')}</div>`;
  }
  function renderErro(msg) {
    S.view = 'erro';
    tela.innerHTML = topoSimples() + `<div class="fcl-vazio"><div class="fcl-vazio__ico">&#9888;&#65039;</div><h2>Não consegui abrir o catálogo</h2><p>${esc(msg)}</p><button class="fcl-btn fcl-btn--gold" data-a="recarregar">Tentar de novo</button></div>`;
  }
  function renderLogin(aviso) {
    S.view = 'login';
    tela.innerHTML = `<div class="fcl-login">
      ${noProdutoAgora() ? '' : '<button class="fcl-icone fcl-login__x" data-a="fechar" aria-label="Fechar">×</button>'}
      <div class="fcl-login__card">
        <img class="fcl-login__logo" src="assets/fly-logo-white.svg" alt="FLY">
        <h2>APP FLY</h2>
        <p>Entre com a sua conta de equipe do Fly App (a mesma da aba Clientes e do Fly Ops).</p>
        <form data-form="login" autocomplete="on">
          <label class="fcl-f"><span>E-mail</span><input name="email" type="email" autocomplete="username" required></label>
          <label class="fcl-f"><span>Senha</span><input name="senha" type="password" autocomplete="current-password" required></label>
          <p class="fcl-form__erro" data-erro>${esc(aviso || '')}</p>
          <button class="fcl-btn fcl-btn--gold" type="submit">Entrar</button>
        </form>
      </div>
    </div>`;
    // Na página do produto APP o foco não rola a página nem abre o teclado do celular.
    const em = tela.querySelector('input[name="email"]');
    const toque = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    if (em && !(noProdutoAgora() && toque)) setTimeout(() => em.focus({ preventScroll: noProdutoAgora() }), 60);
  }
  function vazio(ico, titulo, texto, botao) {
    return `<div class="fcl-vazio"><div class="fcl-vazio__ico">${ico}</div><h2>${esc(titulo)}</h2><p>${esc(texto)}</p>${botao || ''}</div>`;
  }

  // ------------------------------------------------------------------
  // tela principal com as abas
  // ------------------------------------------------------------------
  function renderTela(manter) {
    const sc = tela.querySelector('[data-conteudo]');
    const rolagem = manter && sc && S.view === 'tela' && S.abaVista === S.aba ? sc.scrollTop : 0;
    S.view = 'tela';
    S.abaVista = S.aba;
    const d = S.dados;
    const n = {
      passeios: d.passeios.filter((p) => !p.arquivado).length,
      pacotes: d.pacotes.length,
      fornecedores: d.fornecedores.filter((f) => f.ativo).length
    };
    if (noProdutoAgora()) {
      tela.innerHTML = `
      <div class="fct-emb-topo">
        <span class="fct-emb-topo__txt">O que você muda aqui vale para o Fly App. Preço de compra e fornecedores só a equipe vê.</span>
        <span class="fct-emb-topo__acoes">
          <button class="fcl-btn fcl-btn--sm" data-a="ir-clientes" title="Abrir a aba Clientes"><span aria-hidden="true">👥</span> Clientes</button>
          <button class="fcl-btn fcl-btn--sm" data-a="sair" title="Sair da conta de equipe">Sair</button>
        </span>
      </div>
      <div class="fct-barra" data-barra hidden></div>
      <div class="fcl__scroll" data-conteudo></div>`;
      renderAba();
      if (rolagem) { const s3 = tela.querySelector('[data-conteudo]'); if (s3) s3.scrollTop = rolagem; }
      return;
    }
    tela.innerHTML = `
      <header class="fcl__top fcl__top--simples fct__top">
        <div class="fcl__marca"><span class="fcl__kicker">ECOSSISTEMA FLY</span><h1 class="fcl__titulo">APP FLY</h1><span class="fcl__sub">Passeios, pacotes e preços do Fly App</span></div>
        <div></div>
        <div class="fcl__acoes">
          <button class="fcl-btn fcl-btn--sm" data-a="ir-clientes" title="Abrir a aba Clientes"><span aria-hidden="true">👥</span><span class="fcl-btn__txt">Clientes</span></button>
          <button class="fcl-icone" data-a="sair" title="Sair da conta" aria-label="Sair da conta">${ICONE_SAIR}</button>
          <button class="fcl-icone" data-a="fechar" aria-label="Fechar" title="Fechar (Esc)">×</button>
        </div>
      </header>
      <nav class="fct-abas" role="tablist" aria-label="Partes do catálogo">
        ${ABAS.map(([k, t]) => `<button class="fct-aba ${S.aba === k ? 'on' : ''}" role="tab" aria-selected="${S.aba === k}" data-a="aba" data-v="${k}">${esc(t)}${n[k] != null ? `<small>${n[k]}</small>` : ''}</button>`).join('')}
      </nav>
      <div class="fct-barra" data-barra hidden></div>
      <div class="fcl__scroll" data-conteudo></div>`;
    renderAba();
    if (rolagem) { const s2 = tela.querySelector('[data-conteudo]'); if (s2) s2.scrollTop = rolagem; }
  }
  function renderAba() {
    const barra = tela.querySelector('[data-barra]');
    const alvo = tela.querySelector('[data-conteudo]');
    if (!barra || !alvo) return;
    barra.hidden = S.aba !== 'passeios';
    if (S.aba === 'passeios') { barra.innerHTML = barraPasseios(); renderListaPasseios(); }
    else if (S.aba === 'pacotes') alvo.innerHTML = pacotesHTML();
    else if (S.aba === 'fornecedores') alvo.innerHTML = fornecedoresHTML();
    else alvo.innerHTML = ajustesHTML();
  }
  function atualizarBarraEPasseios() {
    const barra = tela.querySelector('[data-barra]');
    if (barra) barra.innerHTML = barraPasseios();
    renderListaPasseios();
  }

  // ------------------------------------------------------------------
  // passeios: lista, preço rápido e margem
  // ------------------------------------------------------------------
  function custoPrincipal(p) {
    const cs = p.custos || [];
    return cs.find((c) => c.principal) || cs[0] || null;
  }
  function emReais(valor, moeda) {
    if (valor == null || valor === '' || isNaN(Number(valor))) return null;
    if (!moeda || moeda === 'BRL') return Number(valor);
    const t = Number(((S.dados && S.dados.cambio) || {})[moeda]);
    return t > 0 ? Number(valor) * t : null;
  }
  function margemDe(venda, custo) {
    if (venda == null || isNaN(venda) || custo == null) return null;
    const m = Number(venda) - custo;
    return { valor: m, pct: Number(venda) > 0 ? m / Number(venda) : null };
  }
  const classeMargem = (x) => (x == null ? 'media' : x >= 0.25 ? 'boa' : x >= 0.1 ? 'media' : 'baixa');
  function margemPasseio(p) {
    const c = custoPrincipal(p);
    if (!c) return { c: null };
    const custo = emReais(c.preco_compra, c.moeda);
    return { c, custo, m: custo == null ? null : margemDe(p.preco, custo) };
  }

  function passeiosFiltrados() {
    const q = semAcento(S.q.trim());
    return S.dados.passeios
      .filter((p) => (S.arquivados ? p.arquivado : !p.arquivado))
      .filter((p) => !S.cat || p.categoria === S.cat)
      .filter((p) => !q || semAcento([p.nome, p.nome_curto, p.categoria, p.area, (p.custos || []).map((c) => c.fornecedor).join(' ')].join(' ')).includes(q));
  }
  function barraPasseios() {
    const ps = S.dados.passeios;
    const cats = [...new Set(ps.filter((p) => !p.arquivado).map((p) => p.categoria).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt'));
    const arq = ps.filter((p) => p.arquivado).length;
    return `<div class="fcl__busca fct-busca">${ICONE_BUSCA}<input type="search" data-busca placeholder="Buscar passeio ou fornecedor" value="${esc(S.q)}" aria-label="Buscar passeio"></div>
      <div class="fct-chips">
        <button class="fcl-chipf ${!S.cat && !S.arquivados ? 'on' : ''}" data-a="cat" data-v="">Todos</button>
        ${cats.map((c) => `<button class="fcl-chipf ${S.cat === c ? 'on' : ''}" data-a="cat" data-v="${esc(c)}">${esc(c)}</button>`).join('')}
        ${arq ? `<span class="fcl-sep"></span><button class="fcl-chipf ${S.arquivados ? 'on' : ''}" data-a="arquivados">Arquivados (${arq})</button>` : ''}
      </div>
      <button class="fcl-btn fcl-btn--gold fct-novo" data-a="novo-passeio"><span aria-hidden="true">+</span><span class="fcl-btn__txt">Novo passeio</span></button>`;
  }
  function resumoPasseios() {
    const ativos = S.dados.passeios.filter((p) => !p.arquivado);
    const noApp = ativos.filter((p) => p.ativo).length;
    const semCusto = ativos.filter((p) => !(p.custos || []).length).length;
    const ms = ativos.map((p) => margemPasseio(p).m).filter((m) => m && m.pct != null);
    const media = ms.length ? ms.reduce((s, m) => s + m.pct, 0) / ms.length : null;
    return `<div class="fct-resumo">
      <div class="fcl-stat"><span>No app agora</span><strong>${noApp} passeio${noApp === 1 ? '' : 's'}</strong></div>
      <div class="fcl-stat ${semCusto ? 'fcl-stat--aviso' : ''}"><span>Sem preço de compra</span><strong>${semCusto}</strong></div>
      <div class="fcl-stat fcl-stat--ouro"><span>Margem média</span><strong>${media == null ? '—' : pct(media)}</strong></div>
    </div>`;
  }
  function renderListaPasseios() {
    const alvo = tela.querySelector('[data-conteudo]');
    if (!alvo) return;
    if (!S.dados.passeios.length) {
      alvo.innerHTML = vazio('🏜️', 'Nenhum passeio ainda', 'Cadastre o primeiro: nome, preço de venda, fornecedor e preço de compra.', '<button class="fcl-btn fcl-btn--gold" data-a="novo-passeio">+ Cadastrar passeio</button>');
      return;
    }
    const itens = passeiosFiltrados();
    if (!itens.length) {
      alvo.innerHTML = vazio('🔎', 'Nenhum passeio com esse filtro', 'Tente outro nome ou limpe os filtros.', '<button class="fcl-btn" data-a="limpar">Limpar filtros</button>');
      return;
    }
    alvo.innerHTML = `${S.arquivados ? '' : resumoPasseios()}
      <div class="fct-lista">
        <div class="fct-lin fct-lin--cab"><span>Passeio</span><span>Venda <small>(clique para mudar)</small></span><span>Compra</span><span>Margem</span><span>No app</span></div>
        ${itens.map(linhaPasseio).join('')}
      </div>`;
  }
  function capa(p) { const f = (p.fotos || [])[0]; return f && f.url ? f : null; }
  function statusPasseio(p) {
    if (p.arquivado) return '<span class="fct-st fct-st--arq">Arquivado</span>';
    return p.ativo ? '<span class="fct-st fct-st--on">No app</span>' : '<span class="fct-st fct-st--off">Escondido</span>';
  }
  function precoHTML(p) {
    const fix = p.modo === 'fix';
    return `<button class="fct-preco" data-a="preco-rapido" data-id="${esc(p.id)}" title="Mudar o preço de venda"><b>${esc(brl(p.preco))}</b><small>${fix ? 'por grupo' : 'por pessoa'}${!fix && p.preco_crianca != null ? ' · criança ' + esc(brl(p.preco_crianca)) : ''}</small><i aria-hidden="true">✎</i></button>`;
  }
  function precoRapidoHTML(p) {
    return `<form class="fct-rapido" data-form="preco" data-id="${esc(p.id)}" novalidate>
      <span class="fct-rapido__rs">R$</span><input name="preco" inputmode="decimal" value="${esc(valorInput(p.preco))}" aria-label="Novo preço de venda" autocomplete="off">
      <button type="submit" class="fcl-btn fcl-btn--sm fcl-btn--gold">Salvar</button>
      <button type="button" class="fct-rapido__x" data-a="preco-cancelar" aria-label="Cancelar" title="Cancelar (Esc)">×</button>
    </form>`;
  }
  function linhaPasseio(p) {
    const f = capa(p);
    const { c, custo, m } = margemPasseio(p);
    const meta = [p.categoria, p.area, p.duracao].filter(Boolean).join(' · ');
    const extras = (p.custos || []).length > 1 ? ` · +${p.custos.length - 1}` : '';
    let compra = '<span class="fct-falta">Sem preço de compra</span>';
    if (c) compra = `<b>${esc(emMoeda(c.preco_compra, c.moeda))}</b><small>${esc(c.fornecedor || '')}${c.moeda !== 'BRL' && custo != null ? ' · ≈ ' + esc(brl(Math.round(custo))) : ''}${extras}</small>`;
    let margem = '<span class="fcl-muted">—</span>';
    if (m) margem = `<span class="fct-m fct-m--${classeMargem(m.pct)}"><b>${esc(brl(Math.round(m.valor)))}</b><small>${pct(m.pct)}</small></span>`;
    else if (c && custo == null) margem = `<button class="fct-falta fct-link" data-a="aba" data-v="ajustes" title="Abrir o câmbio">sem câmbio ${esc(c.moeda)}</button>`;
    return `<div class="fct-lin ${p.arquivado ? 'is-arq' : ''}">
      <button class="fct-lin__passeio" data-a="editar-passeio" data-id="${esc(p.id)}">
        <span class="fct-thumb">${f ? `<img src="${esc(f.url)}" alt="" loading="lazy" style="object-position:${esc(f.pos || '50% 50%')}">` : '<span aria-hidden="true">🏜️</span>'}</span>
        <span class="fct-lin__nome"><b>${esc(p.nome)}</b><small>${esc(meta || '—')}</small></span>
      </button>
      <div class="fct-lin__venda" data-venda="${esc(p.id)}">${S.precoRapido === p.id ? precoRapidoHTML(p) : precoHTML(p)}</div>
      <div class="fct-lin__compra"><span class="fct-rot-m">Compra</span>${compra}</div>
      <div class="fct-lin__margem"><span class="fct-rot-m">Margem</span>${margem}</div>
      <div class="fct-lin__app">${statusPasseio(p)}</div>
    </div>`;
  }
  function celulaVenda(id) {
    return tela.querySelector(`[data-venda="${window.CSS && CSS.escape ? CSS.escape(id) : id}"]`);
  }
  function abrirPrecoRapido(id) {
    if (S.precoRapido && S.precoRapido !== id) fecharPrecoRapido();
    const p = S.dados.passeios.find((x) => x.id === id);
    const cel = celulaVenda(id);
    if (!p || !cel) return;
    S.precoRapido = id;
    cel.innerHTML = precoRapidoHTML(p);
    const inp = cel.querySelector('input');
    if (inp) { inp.focus(); inp.select(); }
  }
  function fecharPrecoRapido() {
    const id = S.precoRapido;
    S.precoRapido = null;
    const p = id && S.dados.passeios.find((x) => x.id === id);
    const cel = id && celulaVenda(id);
    if (p && cel) cel.innerHTML = precoHTML(p);
  }
  function semExtras(p) {
    const o = Object.assign({}, p);
    delete o.custos; delete o.criado_em; delete o.atualizado_em; delete o.atualizado_por;
    return o;
  }
  function guardarPasseio(p) {
    const i = S.dados.passeios.findIndex((x) => x.id === p.id);
    if (i >= 0) S.dados.passeios[i] = p; else S.dados.passeios.push(p);
    S.dados.passeios.sort((a, b) => (Number(a.arquivado) - Number(b.arquivado)) || ((a.ordem || 0) - (b.ordem || 0)) || String(a.nome).localeCompare(String(b.nome), 'pt'));
  }
  async function salvarPrecoRapido(form) {
    const id = form.dataset.id;
    const p = S.dados.passeios.find((x) => x.id === id);
    if (!p) return;
    const valor = lerValor(form.preco.value);
    if (valor == null || isNaN(valor) || valor < 0) { toast('Confira o preço.', true); form.preco.focus(); return; }
    if (valor === Number(p.preco)) { fecharPrecoRapido(); return; }
    const botao = form.querySelector('[type="submit"]');
    botao.disabled = true;
    botao.textContent = '…';
    try {
      const res = await api.rpc('eco_salvar_passeio', { p: Object.assign(semExtras(p), { preco: valor }) });
      guardarPasseio(res);
      S.precoRapido = null;
      renderListaPasseios();
      toast(`Preço de “${res.nome_curto || res.nome}” agora é ${brl(res.preco)}.`);
    } catch (e) {
      toast(msgErro(e), true);
      botao.disabled = false;
      botao.textContent = 'Salvar';
    }
  }

  // ------------------------------------------------------------------
  // passeio: editor completo
  // ------------------------------------------------------------------
  function opcoesFornecedor(sel) {
    const fs = S.dados.fornecedores.filter((f) => f.ativo || f.id === sel).slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
    return `<option value="">Escolha…</option>${fs.map((f) => `<option value="${esc(f.id)}" ${f.id === sel ? 'selected' : ''}>${esc(f.nome)}</option>`).join('')}<option value="__novo">+ Cadastrar novo fornecedor…</option>`;
  }
  function linhaCusto(c, principal) {
    c = c || {};
    const k = novaChave();
    const forn = c.fornecedor_id ? S.dados.fornecedores.find((f) => f.id === c.fornecedor_id) : null;
    const moeda = c.moeda || (forn && forn.moeda) || 'AED';
    return `<div class="fct-custo" data-custo data-k="${k}">
      <label class="fcl-f fct-custo__forn"><span>Fornecedor</span><select name="c_forn">${opcoesFornecedor(c.fornecedor_id || '')}</select></label>
      <label class="fcl-f"><span>Compra adulto</span><input name="c_compra" inputmode="decimal" value="${esc(valorInput(c.preco_compra))}" placeholder="0"></label>
      <label class="fcl-f" data-so-pp><span>Compra criança</span><input name="c_compra_cri" inputmode="decimal" value="${esc(valorInput(c.preco_compra_crianca))}" placeholder="—"></label>
      <label class="fcl-f"><span>Moeda</span><select name="c_moeda">${MOEDAS.map((m) => `<option ${m === moeda ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
      <label class="fct-custo__princ" title="O fornecedor principal é o usado para calcular a margem"><input type="radio" name="c_principal" value="${k}" ${principal ? 'checked' : ''}><span>Principal</span></label>
      <button type="button" class="fct-x" data-a="tirar-linha" aria-label="Tirar este fornecedor" title="Tirar">×</button>
      <label class="fcl-f fct-custo__obs"><input name="c_obs" value="${esc(c.observacao || '')}" placeholder="Observação (ex.: valor com transfer, pagar até 48h antes)" aria-label="Observação"></label>
    </div>`;
  }
  function linhaRoteiro(r) {
    r = r || {};
    return `<div class="fct-rot" data-rot>
      <label class="fcl-f fct-rot__min"><span>Minuto</span><input name="r_min" type="number" step="5" value="${esc(r.min != null ? r.min : '')}" placeholder="0"></label>
      <label class="fcl-f"><span>O que acontece</span><input name="r_titulo" value="${esc(r.titulo || '')}" placeholder="Ex.: Saída do hotel"></label>
      <label class="fcl-f"><span>Detalhe</span><input name="r_detalhe" value="${esc(r.detalhe || '')}"></label>
      <button type="button" class="fct-x" data-a="tirar-linha" aria-label="Tirar" title="Tirar">×</button>
    </div>`;
  }
  function linhaRegra(r) {
    r = r || {};
    return `<div class="fct-regra" data-regra>
      <label class="fcl-f"><span>Título</span><input name="g_titulo" value="${esc(r.titulo || '')}" placeholder="Ex.: Documento"></label>
      <label class="fcl-f"><span>Texto</span><input name="g_texto" value="${esc(r.texto || '')}"></label>
      <button type="button" class="fct-x" data-a="tirar-linha" aria-label="Tirar" title="Tirar">×</button>
    </div>`;
  }
  function formPasseioHTML(p) {
    const novo = !p.id;
    const fix = p.modo === 'fix';
    const cats = [...new Set(S.dados.passeios.map((x) => x.categoria).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt'));
    const custos = (p.custos || []).length ? p.custos : [null];
    const iPrinc = Math.max(0, (p.custos || []).findIndex((c) => c.principal));
    const area = (nome, rot, valor, linhas, extra) => `<label class="fcl-f ${extra || ''}"><span>${rot}</span><textarea name="${nome}" rows="${linhas}">${esc(valor)}</textarea></label>`;
    return `<form class="fcl-form fct-form" data-form="passeio" data-id="${esc(p.id || '')}" novalidate>
      <h3>${novo ? 'Novo passeio' : 'Editar passeio'}</h3>
      <div class="fct-sec">
        <div class="fcl-f-grid">
          <label class="fcl-f fcl-f--full"><span>Nome do passeio *</span><input name="nome" value="${esc(p.nome || '')}" maxlength="90" placeholder="Ex.: At The Top · Burj Khalifa"></label>
          <label class="fcl-f"><span>Categoria</span><input name="categoria" list="fctCats" value="${esc(p.categoria || '')}" placeholder="Ex.: Deserto"><datalist id="fctCats">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></label>
          <label class="fcl-f"><span>Região</span><input name="area" value="${esc(p.area || '')}" placeholder="Ex.: Downtown Dubai"></label>
          <label class="fcl-f"><span>Duração</span><input name="duracao" value="${esc(p.duracao || '')}" placeholder="Ex.: 2h 30"></label>
          <div class="fcl-f"><span>No app</span><label class="fcl-check fct-switch"><input type="checkbox" name="ativo" ${p.ativo !== false ? 'checked' : ''}> Aparece no app do cliente</label></div>
        </div>
      </div>
      <div class="fct-sec">
        <h4>Preço de venda <small>o que o cliente paga, em reais</small></h4>
        <div class="fcl-f-grid">
          <div class="fcl-f fcl-f--full"><span>Como cobra</span><div class="fcl-seg">${[['pp', 'Por pessoa'], ['fix', 'Por grupo (valor fechado)']].map(([k, t]) => `<label class="fcl-seg__o"><input type="radio" name="modo" value="${k}" ${(fix ? 'fix' : 'pp') === k ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div></div>
          <label class="fcl-f"><span data-rot-preco>${fix ? 'Preço do grupo (R$) *' : 'Preço por pessoa (R$) *'}</span><input name="preco" inputmode="decimal" value="${esc(valorInput(p.preco))}" placeholder="Ex.: 620"></label>
          <label class="fcl-f"><span>Máximo de pessoas</span><input name="max_pessoas" type="number" min="1" max="100" value="${esc(p.max_pessoas || '')}"></label>
          <label class="fcl-f" data-so-pp ${fix ? 'hidden' : ''}><span>Preço criança (R$)</span><input name="preco_crianca" inputmode="decimal" value="${esc(valorInput(p.preco_crianca))}" placeholder="Ex.: 470"></label>
          <label class="fcl-f" data-so-pp ${fix ? 'hidden' : ''}><span>Idade de criança</span><input name="idade_crianca" value="${esc(p.idade_crianca || '')}" placeholder="Ex.: 3 a 11 anos"></label>
        </div>
      </div>
      <div class="fct-sec fct-sec--compra">
        <h4>Preço de compra <small>fornecedores e custos · só a equipe vê</small></h4>
        <div class="fct-custos" data-custos>${custos.map((c, i) => linhaCusto(c, i === iPrinc)).join('')}</div>
        <button type="button" class="fcl-btn fcl-btn--sm" data-a="add-custo">+ Outro fornecedor</button>
        <div class="fct-margem" data-margem></div>
      </div>
      <div class="fct-sec">
        <h4>Fotos <small>a primeira é a capa no app</small></h4>
        <div class="fct-fotos" data-fotos></div>
      </div>
      <div class="fct-sec">
        <h4>Textos do app</h4>
        <div class="fcl-f-grid">
          <label class="fcl-f"><span>Nome curto</span><input name="nome_curto" value="${esc(p.nome_curto || '')}" maxlength="40" placeholder="Ex.: At The Top"></label>
          <label class="fcl-f"><span>Selo</span><input name="selo" value="${esc(p.selo || '')}" maxlength="40" placeholder="Ex.: EXCLUSIVO FLY"></label>
          <label class="fcl-f fcl-f--full"><span>Horários (separe com vírgula)</span><input name="horarios" value="${esc((p.horarios || []).join(', '))}" placeholder="Ex.: 16:30, 17:30, 19:30"></label>
          ${area('descricao', 'Descrição', p.descricao || '', 4, 'fcl-f--full')}
          ${area('destaques', 'Destaques (um por linha)', (p.destaques || []).join('\n'), 2, 'fcl-f--full')}
          ${area('inclui', 'Inclui (um por linha)', (p.inclui || []).join('\n'), 4)}
          ${area('nao_inclui', 'Não inclui (um por linha)', (p.nao_inclui || []).join('\n'), 4)}
          <label class="fcl-f"><span>Ponto de encontro</span><input name="encontro" value="${esc(p.encontro || '')}" placeholder="Ex.: Lobby do seu hotel"></label>
          <label class="fcl-f"><span>Detalhe do encontro</span><input name="encontro_detalhe" value="${esc(p.encontro_detalhe || '')}"><small>{titular} vira o nome do cliente no app.</small></label>
        </div>
      </div>
      <div class="fct-sec">
        <h4>Roteiro do passeio <small>minuto 0 = início · −30 = 30 min antes</small></h4>
        <div class="fct-linhas" data-rots>${(p.roteiro || []).map(linhaRoteiro).join('')}</div>
        <button type="button" class="fcl-btn fcl-btn--sm" data-a="add-rot">+ Momento</button>
      </div>
      <div class="fct-sec">
        <h4>Regras e cancelamento</h4>
        <div class="fct-linhas" data-regras>${(p.regras || []).map(linhaRegra).join('')}</div>
        <button type="button" class="fcl-btn fcl-btn--sm" data-a="add-regra">+ Regra</button>
      </div>
      <p class="fcl-form__erro" data-erro></p>
      <div class="fcl-form__acoes">
        ${novo ? '' : `<button type="button" class="fcl-btn ${p.arquivado ? '' : 'fcl-btn--perigo'} fct-esq" data-a="arquivar-passeio">${p.arquivado ? 'Tirar do arquivo' : 'Arquivar'}</button>`}
        <button type="button" class="fcl-btn" data-a="dlg-fechar">Cancelar</button>
        <button type="submit" class="fcl-btn fcl-btn--gold">Salvar passeio</button>
      </div>
    </form>`;
  }
  function abrirPasseio(id) {
    const p = id ? S.dados.passeios.find((x) => x.id === id) : { modo: 'pp', ativo: true, fotos: [], custos: [] };
    if (!p) return;
    S.edit = { tipo: 'passeio', id: p.id || null, fotos: (p.fotos || []).map((f) => Object.assign({}, f)), arquivado: !!p.arquivado, ordem: p.ordem != null ? p.ordem : null };
    const dlg = abrirDialogo(formPasseioHTML(p), 'fct-dlg');
    renderFotos();
    atualizarMargem(dlg.querySelector('form'));
  }
  function aplicarModo(form) {
    const fix = ((form.querySelector('[name="modo"]:checked') || {}).value || 'pp') === 'fix';
    form.querySelectorAll('[data-so-pp]').forEach((el) => { el.hidden = fix; });
    const rot = form.querySelector('[data-rot-preco]');
    if (rot) rot.textContent = fix ? 'Preço do grupo (R$) *' : 'Preço por pessoa (R$) *';
  }
  function garantirPrincipal(form) {
    const linhas = [...form.querySelectorAll('[data-custo]')];
    if (linhas.length && !form.querySelector('[name="c_principal"]:checked')) {
      const r = linhas[0].querySelector('[name="c_principal"]');
      if (r) r.checked = true;
    }
  }
  function lerPasseio(form) {
    const val = (n) => ((form.querySelector(`[name="${n}"]`) || {}).value || '').trim();
    const modo = (form.querySelector('[name="modo"]:checked') || {}).value || 'pp';
    const custos = [...form.querySelectorAll('[data-custo]')].map((row) => {
      const v = (n) => ((row.querySelector(`[name="${n}"]`) || {}).value || '').trim();
      return {
        fornecedor_id: v('c_forn') === '__novo' ? '' : v('c_forn'),
        preco_compra: lerValor(v('c_compra')),
        preco_compra_crianca: modo === 'fix' ? null : lerValor(v('c_compra_cri')),
        moeda: v('c_moeda') || 'AED',
        principal: !!row.querySelector('[name="c_principal"]:checked'),
        observacao: v('c_obs') || null
      };
    }).filter((c) => c.fornecedor_id || c.preco_compra != null);
    if (custos.length && !custos.some((c) => c.principal)) custos[0].principal = true;
    const lin = (sel, f) => [...form.querySelectorAll(sel)].map((row) => f((n) => ((row.querySelector(`[name="${n}"]`) || {}).value || '').trim()));
    const maxTxt = val('max_pessoas');
    return {
      id: form.dataset.id || null,
      nome: val('nome').replace(/\s+/g, ' '),
      categoria: val('categoria') || null,
      area: val('area') || null,
      duracao: val('duracao') || null,
      ativo: !!(form.querySelector('[name="ativo"]') || {}).checked,
      modo,
      preco: lerValor(val('preco')),
      preco_crianca: modo === 'fix' ? null : lerValor(val('preco_crianca')),
      idade_crianca: modo === 'fix' ? null : (val('idade_crianca') || null),
      max_pessoas: maxTxt ? Number(maxTxt) : null,
      nome_curto: val('nome_curto') || null,
      selo: val('selo') || null,
      horarios: virgulas(val('horarios')),
      descricao: val('descricao') || null,
      destaques: linhasDe(val('destaques')),
      inclui: linhasDe(val('inclui')),
      nao_inclui: linhasDe(val('nao_inclui')),
      encontro: val('encontro') || null,
      encontro_detalhe: val('encontro_detalhe') || null,
      roteiro: lin('[data-rot]', (v) => ({ min: v('r_min') === '' ? null : Number(v('r_min')), titulo: v('r_titulo'), detalhe: v('r_detalhe') })).filter((r) => r.titulo || r.detalhe),
      regras: lin('[data-regra]', (v) => ({ titulo: v('g_titulo'), texto: v('g_texto') })).filter((r) => r.titulo || r.texto),
      fotos: (S.edit && S.edit.fotos) || [],
      arquivado: !!(S.edit && S.edit.arquivado),
      ordem: S.edit && S.edit.ordem != null ? S.edit.ordem : null,
      custos
    };
  }
  function validarPasseio(d) {
    if (d.nome.length < 2) return 'Escreva o nome do passeio.';
    if (d.preco == null) return 'Coloque o preço de venda.';
    if (isNaN(d.preco) || d.preco < 0) return 'Confira o preço de venda.';
    if (d.preco_crianca != null && (isNaN(d.preco_crianca) || d.preco_crianca < 0)) return 'Confira o preço de criança.';
    if (d.max_pessoas != null && !(Number.isInteger(d.max_pessoas) && d.max_pessoas >= 1 && d.max_pessoas <= 100)) return ERROS.max_invalido;
    const vistos = new Set();
    for (const c of d.custos) {
      if (!c.fornecedor_id) return 'Escolha o fornecedor em cada linha do preço de compra.';
      if (c.preco_compra == null || isNaN(c.preco_compra) || c.preco_compra < 0) return 'Confira o preço de compra de cada fornecedor.';
      if (c.preco_compra_crianca != null && (isNaN(c.preco_compra_crianca) || c.preco_compra_crianca < 0)) return 'Confira o preço de compra de criança.';
      if (vistos.has(c.fornecedor_id)) return 'O mesmo fornecedor aparece duas vezes.';
      vistos.add(c.fornecedor_id);
    }
    if (d.roteiro.some((r) => !r.titulo)) return 'Cada momento do roteiro precisa de um título.';
    if (d.roteiro.some((r) => r.min != null && !Number.isFinite(r.min))) return 'Confira os minutos do roteiro.';
    return '';
  }
  function atualizarMargem(form) {
    const alvo = form && form.querySelector('[data-margem]');
    if (!alvo) return;
    const d = lerPasseio(form);
    const c = d.custos.find((x) => x.principal) || d.custos[0];
    if (d.preco == null || isNaN(d.preco)) { alvo.innerHTML = '<span class="fcl-muted">Coloque o preço de venda para ver a margem.</span>'; return; }
    if (!c || c.preco_compra == null || isNaN(c.preco_compra)) { alvo.innerHTML = '<span class="fcl-muted">Coloque o preço de compra para ver a margem.</span>'; return; }
    const custo = emReais(c.preco_compra, c.moeda);
    if (custo == null) { alvo.innerHTML = `<span class="fct-falta">Coloque o câmbio do ${esc(c.moeda)} (aba Câmbio e adicionais) para ver a margem em reais.</span>`; return; }
    const m = margemDe(d.preco, custo);
    const un = d.modo === 'fix' ? 'por grupo' : 'por pessoa';
    alvo.innerHTML = `<span class="fct-m fct-m--${classeMargem(m.pct)}"><b>Margem ${un}: ${esc(brl(Math.round(m.valor)))}</b><small>${pct(m.pct)} do preço de venda</small></span>`
      + (c.moeda !== 'BRL' ? `<span class="fcl-muted">Compra ${esc(emMoeda(c.preco_compra, c.moeda))} ≈ ${esc(brl(Math.round(custo)))} (1 ${esc(c.moeda)} = ${esc(brl(S.dados.cambio[c.moeda]))})</span>` : '');
  }
  async function salvarPasseio(form) {
    const erroEl = form.querySelector('[data-erro]');
    const botao = form.querySelector('[type="submit"]');
    const d = lerPasseio(form);
    erroEl.textContent = '';
    const problema = validarPasseio(d);
    if (problema) { erroEl.textContent = problema; return; }
    botao.disabled = true;
    botao.textContent = 'Salvando…';
    try {
      const res = await api.rpc('eco_salvar_passeio', { p: Object.assign({}, d, { id: d.id || null }) });
      guardarPasseio(res);
      fecharDialogo();
      S.edit = null;
      if (S.aba === 'passeios' || S.aba === 'fornecedores') renderTela(true);
      toast(d.id ? 'Passeio salvo.' : 'Passeio cadastrado.');
    } catch (e) {
      erroEl.textContent = msgErro(e);
      botao.disabled = false;
      botao.textContent = 'Salvar passeio';
    }
  }
  async function arquivarPasseio() {
    const p = S.edit && S.dados.passeios.find((x) => x.id === S.edit.id);
    if (!p) return;
    const vai = !p.arquivado;
    const ok = await confirmar(vai ? `Arquivar “${p.nome}”? Ele sai do app e da lista. Dá pra trazer de volta em Arquivados.` : `Trazer “${p.nome}” de volta para a lista?`, vai ? 'Arquivar' : 'Trazer de volta', vai);
    if (!ok) return;
    try {
      const res = await api.rpc('eco_salvar_passeio', { p: Object.assign(semExtras(p), { arquivado: vai }) });
      guardarPasseio(res);
      fecharDialogo();
      S.edit = null;
      if (!S.dados.passeios.some((x) => x.arquivado)) S.arquivados = false;
      renderTela(true);
      toast(vai ? 'Passeio arquivado. Ele não aparece mais no app.' : 'Passeio de volta na lista.');
    } catch (e) { toast(msgErro(e), true); }
  }
  function renderFotos() {
    const box = camada.querySelector('[data-fotos]');
    if (!box || !S.edit) return;
    const fs = S.edit.fotos;
    box.innerHTML = fs.map((f, i) => `<div class="fct-foto ${i === 0 ? 'is-capa' : ''}"><img src="${esc(f.url)}" alt="" loading="lazy" style="object-position:${esc(f.pos || '50% 50%')}">
        ${i === 0 ? '<span class="fct-foto__capa">Capa</span>' : `<button type="button" class="fct-foto__btn fct-foto__estrela" data-a="foto-capa" data-i="${i}" title="Usar como capa" aria-label="Usar como capa">★</button>`}
        <button type="button" class="fct-foto__btn fct-foto__x" data-a="foto-tirar" data-i="${i}" title="Tirar esta foto" aria-label="Tirar esta foto">×</button></div>`).join('')
      + '<button type="button" class="fct-foto fct-foto--add" data-a="foto-add"><b>+</b>Adicionar fotos</button>';
  }
  async function adicionarFotos() {
    if (!S.edit) return;
    const arquivos = await escolherArquivos('image/jpeg,image/png,image/webp,image/heic,image/heif', true);
    if (!arquivos.length || !S.edit) return;
    const urls = await enviarFotos(arquivos, 'passeios/' + (S.edit.id || 'novos'));
    if (!S.edit) return;
    urls.forEach((u) => S.edit.fotos.push({ url: u, pos: '50% 50%' }));
    renderFotos();
    if (urls.length) toast(urls.length > 1 ? `${urls.length} fotos prontas. Salve o passeio para valer no app.` : 'Foto pronta. Salve o passeio para valer no app.');
  }

  // fornecedor novo direto da linha de custo
  function formFornecedorRapidoHTML() {
    return `<form class="fcl-form" data-form="fornecedor-rapido" novalidate>
      <h3>Novo fornecedor</h3>
      <div class="fcl-f-grid">
        <label class="fcl-f fcl-f--full"><span>Nome *</span><input name="nome" maxlength="120" placeholder="Ex.: Arabian Adventures"></label>
        <div class="fcl-f fcl-f--full"><span>Moeda em que cobra</span><div class="fcl-seg">${MOEDAS.map((m, i) => `<label class="fcl-seg__o"><input type="radio" name="moeda" value="${m}" ${i === 0 ? 'checked' : ''}><span>${m}</span></label>`).join('')}</div></div>
      </div>
      <p class="fcl-muted" style="margin:12px 0 0">Contato, telefone e o resto dá pra completar depois na aba Fornecedores.</p>
      <p class="fcl-form__erro" data-erro></p>
      <div class="fcl-form__acoes"><button type="button" class="fcl-btn" data-a="dlg2-fechar">Cancelar</button><button type="submit" class="fcl-btn fcl-btn--gold">Cadastrar</button></div>
    </form>`;
  }
  async function salvarFornecedorRapido(form) {
    const erroEl = form.querySelector('[data-erro]');
    const botao = form.querySelector('[type="submit"]');
    const nome = form.nome.value.trim().replace(/\s+/g, ' ');
    const moeda = (form.querySelector('[name="moeda"]:checked') || {}).value || 'AED';
    erroEl.textContent = '';
    if (nome.length < 2) { erroEl.textContent = 'Escreva o nome do fornecedor.'; return; }
    botao.disabled = true;
    botao.textContent = 'Salvando…';
    try {
      const f = await api.rpc('eco_salvar_fornecedor', { p: { nome, moeda } });
      S.dados.fornecedores.push(f);
      const sel = S.selNovo;
      S.selNovo = null;
      fecharDialogo2(false);
      const form1 = camada.querySelector('form[data-form="passeio"]');
      if (form1) {
        form1.querySelectorAll('select[name="c_forn"]').forEach((s) => { const v = s === sel ? f.id : s.value; s.innerHTML = opcoesFornecedor(v === '__novo' ? '' : v); });
        if (sel) {
          const row = sel.closest('[data-custo]');
          const m = row && row.querySelector('[name="c_moeda"]');
          if (m) m.value = f.moeda;
          const compra = row && row.querySelector('[name="c_compra"]');
          if (compra) compra.focus();
        }
        atualizarMargem(form1);
      }
      toast('Fornecedor cadastrado.');
    } catch (e) {
      erroEl.textContent = msgErro(e);
      botao.disabled = false;
      botao.textContent = 'Cadastrar';
    }
  }

  // ------------------------------------------------------------------
  // pacotes
  // ------------------------------------------------------------------
  function faixa(p, n) { return (p.faixas || []).find((f) => Number(f.pessoas) === n) || {}; }
  function pacotesHTML() {
    const ps = S.dados.pacotes;
    if (!ps.length) return vazio('🧳', 'Nenhum pacote', 'Os pacotes do Fly App aparecem aqui.', '');
    return `<p class="fct-intro">Clique num pacote para mudar os preços, os textos, a foto e o roteiro.</p>
      <div class="fct-pacs">${ps.map((p) => `<button class="fct-pac ${p.ativo ? '' : 'is-off'}" data-a="editar-pacote" data-id="${esc(p.id)}">
        <span class="fct-pac__img">${p.imagem_url ? `<img src="${esc(p.imagem_url)}" alt="" loading="lazy" style="object-position:${esc(p.imagem_pos || '50% 50%')}">` : ''}
          <span class="fcl-nivel fcl-nivel--${esc(p.nivel)}">${esc(NIVEIS[p.nivel] || p.nivel)}</span>
          ${p.ativo ? '' : '<span class="fct-st fct-st--off">Fora do app</span>'}</span>
        <span class="fct-pac__corpo">
          <b class="fct-pac__nome">${esc(p.titulo)}</b>
          ${p.slogan ? `<span class="fct-pac__slogan">${esc(p.slogan)}</span>` : ''}
          <span class="fct-pac__precos">${[1, 2, 4].map((n) => `<span><small>${n} pessoa${n > 1 ? 's' : ''}</small><b>${esc(brl(faixa(p, n).preco_pessoa))}</b></span>`).join('')}</span>
          <span class="fct-pac__pe">preço por pessoa · ${(p.roteiro || []).length} dias de roteiro</span>
        </span>
      </button>`).join('')}</div>`;
  }
  function linhaPar(x) {
    x = x || {};
    return `<div class="fct-par" data-par>
      <label class="fcl-f"><span>Título</span><input name="t" value="${esc(x.titulo || '')}"></label>
      <label class="fcl-f"><span>Detalhe</span><input name="d" value="${esc(x.detalhe || '')}"></label>
      <button type="button" class="fct-x" data-a="tirar-linha" aria-label="Tirar" title="Tirar">×</button>
    </div>`;
  }
  function linhaDia(d) {
    d = d || {};
    return `<div class="fct-dia" data-dia>
      <span class="fct-dia__n" aria-hidden="true"></span>
      <label class="fcl-f"><span>Título do dia</span><input name="dt" value="${esc(d.titulo || '')}" placeholder="Ex.: Chegada em Dubai"></label>
      <label class="fcl-f"><span>O que acontece (um item por linha)</span><textarea name="dl" rows="3">${esc((d.linhas || []).join('\n'))}</textarea></label>
      <button type="button" class="fct-x" data-a="tirar-linha" aria-label="Tirar este dia" title="Tirar">×</button>
    </div>`;
  }
  function formPacoteHTML(p) {
    const nome = { 1: 'Viajando sozinho', 2: 'Em 2 pessoas', 4: 'Em 4 pessoas' };
    return `<form class="fcl-form fct-form" data-form="pacote" data-id="${esc(p.id)}" novalidate>
      <h3>${esc(p.titulo)}</h3>
      <div class="fct-sec">
        <h4>Preço por pessoa <small>o app soma a classe do voo e os dias a mais</small></h4>
        <div class="fct-faixas">${[1, 2, 4].map((n) => { const f = faixa(p, n); return `<div class="fct-faixa"><b>${nome[n]}</b>
          <label class="fcl-f"><span>Preço por pessoa (R$) *</span><input name="preco_${n}" inputmode="decimal" value="${esc(valorInput(f.preco_pessoa))}"></label>
          <label class="fcl-f"><span>Parcela mostrada no app</span><input name="parc_${n}" inputmode="decimal" value="${esc(valorInput(f.parcela_24x))}" placeholder="—"></label></div>`; }).join('')}</div>
      </div>
      <div class="fct-sec">
        <h4>No app</h4>
        <div class="fct-pacfoto" data-pacfoto></div>
        <div class="fcl-f-grid">
          <label class="fcl-f"><span>Nome do pacote *</span><input name="titulo" value="${esc(p.titulo || '')}" maxlength="80"></label>
          <div class="fcl-f"><span>Nível</span><div class="fcl-seg">${Object.entries(NIVEIS).map(([k, t]) => `<label class="fcl-seg__o"><input type="radio" name="nivel" value="${k}" ${p.nivel === k ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div></div>
          <label class="fcl-f fcl-f--full"><span>Frase de chamada</span><input name="slogan" value="${esc(p.slogan || '')}" maxlength="140"></label>
          <label class="fcl-f"><span>Duração (como aparece)</span><input name="duracao_texto" value="${esc(p.duracao_texto || '')}" placeholder="Ex.: 8 a 16 dias"></label>
          <div class="fcl-f"><span>No app</span><label class="fcl-check fct-switch"><input type="checkbox" name="ativo" ${p.ativo !== false ? 'checked' : ''}> Aparece no app do cliente</label></div>
          <label class="fcl-f fcl-f--full"><span>Descrição</span><textarea name="descricao" rows="3">${esc(p.descricao || '')}</textarea></label>
        </div>
      </div>
      <div class="fct-sec">
        <h4>O que inclui</h4>
        <div class="fct-linhas" data-pares="inclui">${(p.inclui || []).map(linhaPar).join('')}</div>
        <button type="button" class="fcl-btn fcl-btn--sm" data-a="add-par" data-v="inclui">+ Item</button>
      </div>
      <div class="fct-sec">
        <h4>Resumo da viagem <small>os destaques que aparecem no pacote</small></h4>
        <div class="fct-linhas" data-pares="resumo">${(p.resumo || []).map(linhaPar).join('')}</div>
        <button type="button" class="fcl-btn fcl-btn--sm" data-a="add-par" data-v="resumo">+ Item</button>
      </div>
      <div class="fct-sec">
        <h4>Roteiro dia a dia</h4>
        <div class="fct-dias" data-dias>${(p.roteiro || []).map(linhaDia).join('')}</div>
        <button type="button" class="fcl-btn fcl-btn--sm" data-a="add-dia">+ Dia</button>
      </div>
      <p class="fcl-form__erro" data-erro></p>
      <div class="fcl-form__acoes"><button type="button" class="fcl-btn" data-a="dlg-fechar">Cancelar</button><button type="submit" class="fcl-btn fcl-btn--gold">Salvar pacote</button></div>
    </form>`;
  }
  function abrirPacote(id) {
    const p = S.dados.pacotes.find((x) => x.id === id);
    if (!p) return;
    S.edit = { tipo: 'pacote', id: p.id, imagem_url: p.imagem_url || null, imagem_pos: p.imagem_pos || null };
    abrirDialogo(formPacoteHTML(p), 'fct-dlg');
    renderPacFoto();
  }
  function renderPacFoto() {
    const box = camada.querySelector('[data-pacfoto]');
    if (!box || !S.edit) return;
    box.innerHTML = `<div class="fct-pacfoto__img">${S.edit.imagem_url ? `<img src="${esc(S.edit.imagem_url)}" alt="" style="object-position:${esc(S.edit.imagem_pos || '50% 50%')}">` : '<span>Sem foto</span>'}</div>
      <div class="fct-pacfoto__txt"><button type="button" class="fcl-btn fcl-btn--sm" data-a="pacfoto-trocar">${S.edit.imagem_url ? 'Trocar foto' : '+ Foto do pacote'}</button><small class="fcl-muted">Foto deitada fica melhor. A troca vale quando salvar.</small></div>`;
  }
  async function trocarFotoPacote() {
    if (!S.edit) return;
    const [f] = await escolherArquivos('image/jpeg,image/png,image/webp,image/heic,image/heif', false);
    if (!f || !S.edit) return;
    const [u] = await enviarFotos([f], 'pacotes/' + S.edit.id);
    if (!u || !S.edit) return;
    S.edit.imagem_url = u;
    S.edit.imagem_pos = '50% 50%';
    renderPacFoto();
    toast('Foto pronta. Salve o pacote para valer no app.');
  }
  function lerPacote(form) {
    const val = (n) => ((form.querySelector(`[name="${n}"]`) || {}).value || '').trim();
    const pares = (tipo) => [...form.querySelectorAll(`[data-pares="${tipo}"] [data-par]`)].map((row) => ({
      titulo: ((row.querySelector('[name="t"]') || {}).value || '').trim(),
      detalhe: ((row.querySelector('[name="d"]') || {}).value || '').trim()
    })).filter((x) => x.titulo || x.detalhe);
    return {
      id: form.dataset.id,
      titulo: val('titulo').replace(/\s+/g, ' '),
      nivel: (form.querySelector('[name="nivel"]:checked') || {}).value || 'std',
      ativo: !!(form.querySelector('[name="ativo"]') || {}).checked,
      slogan: val('slogan'),
      duracao_texto: val('duracao_texto'),
      descricao: val('descricao'),
      imagem_url: (S.edit && S.edit.imagem_url) || '',
      imagem_pos: (S.edit && S.edit.imagem_pos) || '',
      faixas: [1, 2, 4].map((n) => ({ pessoas: n, preco_pessoa: lerValor(val('preco_' + n)), parcela_24x: lerValor(val('parc_' + n)) })),
      inclui: pares('inclui'),
      resumo: pares('resumo'),
      roteiro: [...form.querySelectorAll('[data-dia]')].map((row) => ({
        titulo: ((row.querySelector('[name="dt"]') || {}).value || '').trim(),
        linhas: linhasDe((row.querySelector('[name="dl"]') || {}).value)
      })).filter((d) => d.titulo || d.linhas.length)
    };
  }
  function validarPacote(d) {
    if (d.titulo.length < 3) return ERROS.titulo_invalido;
    for (const f of d.faixas) {
      if (f.preco_pessoa == null) return `Coloque o preço para ${f.pessoas} pessoa${f.pessoas > 1 ? 's' : ''}.`;
      if (isNaN(f.preco_pessoa) || f.preco_pessoa < 0) return `Confira o preço para ${f.pessoas} pessoa${f.pessoas > 1 ? 's' : ''}.`;
      if (f.parcela_24x != null && (isNaN(f.parcela_24x) || f.parcela_24x < 0)) return `Confira a parcela para ${f.pessoas} pessoa${f.pessoas > 1 ? 's' : ''}.`;
    }
    const i = d.roteiro.findIndex((x) => x.titulo.length < 2);
    if (i >= 0) return `Dê um título para o dia ${i + 1} do roteiro.`;
    return '';
  }
  async function salvarPacote(form) {
    const erroEl = form.querySelector('[data-erro]');
    const botao = form.querySelector('[type="submit"]');
    const d = lerPacote(form);
    erroEl.textContent = '';
    const problema = validarPacote(d);
    if (problema) { erroEl.textContent = problema; return; }
    botao.disabled = true;
    botao.textContent = 'Salvando…';
    try {
      const res = await api.rpc('eco_salvar_pacote', { p: d });
      const i = S.dados.pacotes.findIndex((x) => x.id === res.id);
      if (i >= 0) S.dados.pacotes[i] = res; else S.dados.pacotes.push(res);
      fecharDialogo();
      S.edit = null;
      if (S.aba === 'pacotes') renderTela(true);
      toast('Pacote salvo.');
    } catch (e) {
      erroEl.textContent = msgErro(e);
      botao.disabled = false;
      botao.textContent = 'Salvar pacote';
    }
  }

  // ------------------------------------------------------------------
  // fornecedores
  // ------------------------------------------------------------------
  function usosDe(fid) { return S.dados.passeios.filter((p) => (p.custos || []).some((c) => c.fornecedor_id === fid)); }
  function fornecedoresHTML() {
    const fs = S.dados.fornecedores.slice().sort((a, b) => (Number(b.ativo) - Number(a.ativo)) || a.nome.localeCompare(b.nome, 'pt'));
    const topo = `<div class="fct-topo-aba"><p class="fct-intro">Quem vende os passeios para a Fly. Só a equipe vê esta parte.</p><button class="fcl-btn fcl-btn--gold" data-a="novo-fornecedor">+ Novo fornecedor</button></div>`;
    if (!fs.length) return topo + vazio('🤝', 'Nenhum fornecedor ainda', 'Cadastre os fornecedores e, em cada passeio, coloque quanto a Fly paga para cada um. A margem aparece sozinha.', '');
    return topo + `<div class="fct-forns">${fs.map((f) => {
      const u = usosDe(f.id);
      return `<button class="fct-forn ${f.ativo ? '' : 'is-off'}" data-a="editar-fornecedor" data-id="${esc(f.id)}">
        <span class="fct-forn__ini">${esc(iniciais(f.nome))}</span>
        <span class="fct-forn__info"><b>${esc(f.nome)}</b><small>${esc([f.categoria, f.cidade].filter(Boolean).join(' · ') || '—')}</small>${f.contato || f.telefone ? `<small>${esc([f.contato, f.telefone].filter(Boolean).join(' · '))}</small>` : ''}</span>
        <span class="fct-forn__lado"><span class="fct-moeda">${esc(f.moeda)}</span><small>${u.length} passeio${u.length === 1 ? '' : 's'}</small>${f.ativo ? '' : '<span class="fct-st fct-st--off">Inativo</span>'}</span>
      </button>`;
    }).join('')}</div>`;
  }
  function formFornecedorHTML(f) {
    const novo = !f.id;
    const usos = novo ? [] : usosDe(f.id);
    const campo = (nome, rot, extra) => `<label class="fcl-f ${extra && extra.full ? 'fcl-f--full' : ''}"><span>${rot}</span><input name="${nome}" value="${esc(f[nome] || '')}" ${extra && extra.attrs ? extra.attrs : ''}></label>`;
    return `<form class="fcl-form fct-form" data-form="fornecedor" data-id="${esc(f.id || '')}" novalidate>
      <h3>${novo ? 'Novo fornecedor' : 'Editar fornecedor'}</h3>
      <div class="fcl-f-grid">
        ${campo('nome', 'Nome *', { full: true, attrs: 'maxlength="120" placeholder="Ex.: Arabian Adventures"' })}
        ${campo('categoria', 'O que fornece', { attrs: 'placeholder="Ex.: safári, ingressos, iates"' })}
        ${campo('cidade', 'Cidade', { attrs: 'placeholder="Ex.: Dubai"' })}
        ${campo('contato', 'Pessoa de contato')}
        ${campo('telefone', 'WhatsApp / telefone', { attrs: 'inputmode="tel"' })}
        ${campo('email', 'E-mail', { attrs: 'type="email"' })}
        <div class="fcl-f"><span>Moeda em que cobra</span><div class="fcl-seg">${MOEDAS.map((m) => `<label class="fcl-seg__o"><input type="radio" name="moeda" value="${m}" ${(f.moeda || 'AED') === m ? 'checked' : ''}><span>${m}</span></label>`).join('')}</div></div>
        <label class="fcl-f fcl-f--full"><span>Observações</span><textarea name="observacoes" rows="3" placeholder="Condições, prazos, comissões…">${esc(f.observacoes || '')}</textarea></label>
        ${novo ? '' : `<div class="fcl-f fcl-f--full"><label class="fcl-check"><input type="checkbox" name="ativo" ${f.ativo !== false ? 'checked' : ''}> Fornecedor ativo (aparece para escolher nos passeios)</label></div>`}
      </div>
      ${usos.length ? `<div class="fct-sec" style="margin-top:18px"><h4>Passeios deste fornecedor</h4><div class="fct-usos">${usos.map((p) => {
        const c = p.custos.find((x) => x.fornecedor_id === f.id);
        return `<button type="button" class="fct-uso" data-a="editar-passeio" data-id="${esc(p.id)}"><b>${esc(p.nome)}</b><span>compra ${esc(emMoeda(c.preco_compra, c.moeda))} · venda ${esc(brl(p.preco))}</span></button>`;
      }).join('')}</div></div>` : ''}
      <p class="fcl-form__erro" data-erro></p>
      <div class="fcl-form__acoes"><button type="button" class="fcl-btn" data-a="dlg-fechar">Cancelar</button><button type="submit" class="fcl-btn fcl-btn--gold">Salvar fornecedor</button></div>
    </form>`;
  }
  function abrirFornecedor(id) {
    const f = id ? S.dados.fornecedores.find((x) => x.id === id) : { moeda: 'AED', ativo: true };
    if (!f) return;
    S.edit = { tipo: 'fornecedor', id: f.id || null };
    abrirDialogo(formFornecedorHTML(f));
  }
  async function salvarFornecedor(form) {
    const erroEl = form.querySelector('[data-erro]');
    const botao = form.querySelector('[type="submit"]');
    const val = (n) => ((form.querySelector(`[name="${n}"]`) || {}).value || '').trim();
    const ativoEl = form.querySelector('[name="ativo"]');
    const d = {
      id: form.dataset.id || null,
      nome: val('nome').replace(/\s+/g, ' '),
      categoria: val('categoria'), cidade: val('cidade'), contato: val('contato'),
      telefone: val('telefone'), email: val('email'), observacoes: val('observacoes'),
      moeda: (form.querySelector('[name="moeda"]:checked') || {}).value || 'AED',
      ativo: ativoEl ? ativoEl.checked : true
    };
    erroEl.textContent = '';
    if (d.nome.length < 2) { erroEl.textContent = 'Escreva o nome do fornecedor.'; return; }
    if (d.email && !/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(d.email)) { erroEl.textContent = 'Confira o e-mail.'; return; }
    botao.disabled = true;
    botao.textContent = 'Salvando…';
    try {
      const res = await api.rpc('eco_salvar_fornecedor', { p: d });
      const i = S.dados.fornecedores.findIndex((x) => x.id === res.id);
      if (i >= 0) S.dados.fornecedores[i] = res; else S.dados.fornecedores.push(res);
      S.dados.passeios.forEach((p) => (p.custos || []).forEach((c) => { if (c.fornecedor_id === res.id) c.fornecedor = res.nome; }));
      fecharDialogo();
      S.edit = null;
      renderTela(true);
      toast(d.id ? 'Fornecedor salvo.' : 'Fornecedor cadastrado.');
    } catch (e) {
      erroEl.textContent = msgErro(e);
      botao.disabled = false;
      botao.textContent = 'Salvar fornecedor';
    }
  }

  // ------------------------------------------------------------------
  // câmbio e adicionais
  // ------------------------------------------------------------------
  function ajustesHTML() {
    const cb = S.dados.cambio || {};
    const ad = S.dados.adicionais;
    const linhaAd = (a) => `<div class="fct-ad" data-ad="${esc(a.id)}"><label class="fcl-f"><span>Nome</span><input name="rotulo" value="${esc(a.rotulo)}"></label><label class="fcl-f"><span>Valor por pessoa (R$)</span><input name="valor" inputmode="decimal" value="${esc(valorInput(a.valor_pessoa))}"></label></div>`;
    const classes = ad.filter((a) => a.tipo === 'classe');
    const dias = ad.filter((a) => a.tipo === 'duracao');
    return `<div class="fct-ajustes">
      <form class="fct-card" data-form="cambio" novalidate>
        <h3>Câmbio</h3>
        <p>Quanto vale 1 unidade em reais. Serve para calcular a margem dos passeios comprados em moeda estrangeira. O cliente não vê.</p>
        <div class="fct-cambio">${['AED', 'USD', 'EUR'].map((m) => `<label class="fcl-f"><span>1 ${m} =</span><span class="fct-rs"><b>R$</b><input name="${m}" inputmode="decimal" placeholder="0,00" value="${esc(cb[m] != null ? valorInput(cb[m]) : '')}" aria-label="Quanto vale 1 ${m} em reais"></span></label>`).join('')}</div>
        <p class="fcl-form__erro" data-erro></p>
        <div class="fct-card__acoes"><button type="submit" class="fcl-btn fcl-btn--gold">Salvar câmbio</button></div>
      </form>
      <form class="fct-card" data-form="adicionais" novalidate>
        <h3>Adicionais dos pacotes</h3>
        <p>Valores por pessoa que o app soma ao pacote quando o cliente escolhe a classe do voo ou mais dias.</p>
        ${classes.length ? `<h4>Classe do voo</h4>${classes.map(linhaAd).join('')}` : ''}
        ${dias.length ? `<h4>Dias a mais</h4>${dias.map(linhaAd).join('')}` : ''}
        <p class="fcl-form__erro" data-erro></p>
        <div class="fct-card__acoes"><button type="submit" class="fcl-btn fcl-btn--gold">Salvar adicionais</button></div>
      </form>
    </div>`;
  }
  async function salvarCambio(form) {
    const erroEl = form.querySelector('[data-erro]');
    const botao = form.querySelector('[type="submit"]');
    const p = {};
    erroEl.textContent = '';
    for (const m of ['AED', 'USD', 'EUR']) {
      const v = lerValor(form[m].value);
      if (v == null) continue;
      if (isNaN(v) || v <= 0) { erroEl.textContent = `Confira o câmbio do ${m}.`; return; }
      p[m] = v;
    }
    botao.disabled = true;
    botao.textContent = 'Salvando…';
    try {
      S.dados.cambio = (await api.rpc('eco_salvar_cambio', { p })) || {};
      toast('Câmbio salvo. As margens já usam o novo valor.');
      renderTela(true);
    } catch (e) {
      erroEl.textContent = msgErro(e);
      botao.disabled = false;
      botao.textContent = 'Salvar câmbio';
    }
  }
  async function salvarAdicionais(form) {
    const erroEl = form.querySelector('[data-erro]');
    const botao = form.querySelector('[type="submit"]');
    erroEl.textContent = '';
    const itens = [];
    for (const row of form.querySelectorAll('[data-ad]')) {
      const rotulo = row.querySelector('[name="rotulo"]').value.trim();
      const v = lerValor(row.querySelector('[name="valor"]').value);
      if (v == null || isNaN(v) || v < 0) { erroEl.textContent = `Confira o valor de “${rotulo || row.dataset.ad}”.`; return; }
      itens.push({ id: row.dataset.ad, rotulo, valor_pessoa: v });
    }
    botao.disabled = true;
    botao.textContent = 'Salvando…';
    try {
      S.dados.adicionais = (await api.rpc('eco_salvar_adicionais', { p: { itens } })) || S.dados.adicionais;
      toast('Adicionais salvos.');
      renderTela(true);
    } catch (e) {
      erroEl.textContent = /preco_invalido/.test(String(e && e.message)) ? 'Confira os valores dos adicionais.' : msgErro(e);
      botao.disabled = false;
      botao.textContent = 'Salvar adicionais';
    }
  }

  // ------------------------------------------------------------------
  // diálogos (o 2º fica por cima do editor: confirmar e fornecedor novo)
  // ------------------------------------------------------------------
  function abrirDialogo(html, classe) {
    camada.innerHTML = `<div class="fcl-dlg ${classe || ''}" role="dialog" aria-modal="true">${html}</div>`;
    camada.hidden = false;
    camada.scrollTop = 0;
    const primeiro = camada.querySelector('input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]), select, textarea');
    if (primeiro && window.matchMedia && !window.matchMedia('(pointer: coarse)').matches) setTimeout(() => primeiro.focus(), 60);
    return camada.querySelector('.fcl-dlg');
  }
  function fecharDialogo() {
    if (!camada) return;
    camada.hidden = true;
    camada.innerHTML = '';
    if (S.edit && S.edit.tipo !== 'ajustes') S.edit = null;
  }
  function abrirDialogo2(html) {
    camada2.innerHTML = `<div class="fcl-dlg fcl-dlg--peq" role="dialog" aria-modal="true">${html}</div>`;
    camada2.hidden = false;
    const primeiro = camada2.querySelector('input:not([type="radio"]), button[data-r="sim"]');
    if (primeiro) setTimeout(() => primeiro.focus(), 60);
    return camada2.querySelector('.fcl-dlg');
  }
  function fecharDialogo2(cancelou) {
    if (!camada2 || camada2.hidden) return;
    camada2.hidden = true;
    camada2.innerHTML = '';
    if (cancelou && S.selNovo) { S.selNovo.value = ''; S.selNovo = null; }
    if (resposta2) { const r = resposta2; resposta2 = null; r(false); }
  }
  function confirmar(texto, ok, perigo) {
    return new Promise((res) => {
      resposta2 = res;
      abrirDialogo2(`<h3>Confirmar</h3><p>${esc(texto)}</p>
        <div class="fcl-form__acoes"><button type="button" class="fcl-btn" data-r="nao">Voltar</button><button type="button" class="fcl-btn ${perigo ? 'fcl-btn--perigo' : 'fcl-btn--gold'}" data-r="sim">${esc(ok || 'Confirmar')}</button></div>`);
    });
  }

  // ------------------------------------------------------------------
  // eventos
  // ------------------------------------------------------------------
  function addLinha(el, seletor, html) {
    const form = el.closest('form');
    const box = form && form.querySelector(seletor);
    if (!box) return null;
    box.insertAdjacentHTML('beforeend', html);
    const nova = box.lastElementChild;
    if (form.dataset.form === 'passeio') aplicarModo(form);
    const inp = nova && nova.querySelector('select, input, textarea');
    if (inp) inp.focus();
    return nova;
  }
  async function aoClicar(e) {
    const resp = e.target.closest('[data-r]');
    if (resp && camada2 && camada2.contains(resp)) {
      e.preventDefault();
      const r = resposta2;
      resposta2 = null;
      fecharDialogo2(false);
      if (r) r(resp.dataset.r === 'sim');
      return;
    }
    const el = e.target.closest('[data-a]');
    if (!el || !dentro(el)) {
      if (e.target === camada2) fecharDialogo2(true);
      else if (e.target === camada) fecharDialogo();
      return;
    }
    const a = el.dataset.a;
    e.preventDefault();
    switch (a) {
      case 'fechar': fechar(); break;
      case 'recarregar': S.carregou = false; abrir(); break;
      case 'sair': {
        const ok = await confirmar('Sair da conta de equipe neste aparelho? (Sai também da aba Clientes.)', 'Sair');
        if (ok) { await api.sair(); S.carregou = false; S.dados = null; renderLogin(); }
        break;
      }
      case 'ir-clientes': if (!noProdutoAgora()) fechar(); if (window.__flyClientes && window.__flyClientes.abrir) window.__flyClientes.abrir(); break;
      case 'aba': fecharDialogo(); irParaAba(el.dataset.v); break;
      case 'cat': S.cat = el.dataset.v || ''; S.arquivados = false; atualizarBarraEPasseios(); break;
      case 'arquivados': S.arquivados = !S.arquivados; S.cat = ''; atualizarBarraEPasseios(); break;
      case 'limpar': S.q = ''; S.cat = ''; S.arquivados = false; atualizarBarraEPasseios(); break;
      case 'novo-passeio': abrirPasseio(null); break;
      case 'editar-passeio': abrirPasseio(el.dataset.id); break;
      case 'preco-rapido': abrirPrecoRapido(el.dataset.id); break;
      case 'preco-cancelar': fecharPrecoRapido(); break;
      case 'arquivar-passeio': arquivarPasseio(); break;
      case 'add-custo': {
        const temPrincipal = !!el.closest('form').querySelector('[name="c_principal"]:checked');
        addLinha(el, '[data-custos]', linhaCusto(null, !temPrincipal));
        break;
      }
      case 'add-rot': addLinha(el, '[data-rots]', linhaRoteiro()); break;
      case 'add-regra': addLinha(el, '[data-regras]', linhaRegra()); break;
      case 'add-par': addLinha(el, `[data-pares="${el.dataset.v}"]`, linhaPar()); break;
      case 'add-dia': addLinha(el, '[data-dias]', linhaDia()); break;
      case 'tirar-linha': {
        const form = el.closest('form');
        const row = el.closest('[data-custo], [data-rot], [data-regra], [data-par], [data-dia]');
        if (row) row.remove();
        if (form && form.dataset.form === 'passeio') { garantirPrincipal(form); atualizarMargem(form); }
        break;
      }
      case 'foto-add': adicionarFotos(); break;
      case 'foto-tirar': if (S.edit && S.edit.fotos) { S.edit.fotos.splice(Number(el.dataset.i), 1); renderFotos(); } break;
      case 'foto-capa': if (S.edit && S.edit.fotos) { const [f] = S.edit.fotos.splice(Number(el.dataset.i), 1); S.edit.fotos.unshift(f); renderFotos(); } break;
      case 'pacfoto-trocar': trocarFotoPacote(); break;
      case 'editar-pacote': abrirPacote(el.dataset.id); break;
      case 'novo-fornecedor': abrirFornecedor(null); break;
      case 'editar-fornecedor': abrirFornecedor(el.dataset.id); break;
      case 'dlg-fechar': fecharDialogo(); break;
      case 'dlg2-fechar': fecharDialogo2(true); break;
      default: break;
    }
  }
  function aoDigitar(e) {
    const t = e.target;
    if (t.matches('[data-busca]')) { S.q = t.value; renderListaPasseios(); return; }
    const form = t.closest('form');
    if (form && form.dataset.form === 'passeio' && /^(preco|preco_crianca|c_compra|c_compra_cri)$/.test(t.name)) atualizarMargem(form);
  }
  function aoMudar(e) {
    const t = e.target;
    const form = t.closest('form');
    if (!form || form.dataset.form !== 'passeio') return;
    if (t.name === 'modo') { aplicarModo(form); atualizarMargem(form); return; }
    if (t.name === 'c_forn') {
      if (t.value === '__novo') {
        S.selNovo = t;
        abrirDialogo2(formFornecedorRapidoHTML());
        return;
      }
      const f = S.dados.fornecedores.find((x) => x.id === t.value);
      const row = t.closest('[data-custo]');
      const compra = row && row.querySelector('[name="c_compra"]');
      const moeda = row && row.querySelector('[name="c_moeda"]');
      if (f && moeda && compra && !compra.value.trim()) moeda.value = f.moeda;
    }
    if (/^(c_forn|c_moeda|c_principal)$/.test(t.name)) atualizarMargem(form);
  }
  async function aoEnviar(e) {
    const form = e.target;
    if (!form.matches('form[data-form]')) return;
    e.preventDefault();
    switch (form.dataset.form) {
      case 'login': {
        const erroEl = form.querySelector('[data-erro]');
        const botao = form.querySelector('[type="submit"]');
        const email = form.email.value.trim().toLowerCase();
        const senha = form.senha.value;
        if (!email || !senha) { erroEl.textContent = 'Coloque e-mail e senha.'; return; }
        botao.disabled = true;
        botao.textContent = 'Entrando…';
        try {
          await api.entrar(email, senha);
          await carregar(true);
        } catch (err) {
          erroEl.textContent = msgErro(err);
          botao.disabled = false;
          botao.textContent = 'Entrar';
        }
        break;
      }
      case 'preco': salvarPrecoRapido(form); break;
      case 'passeio': salvarPasseio(form); break;
      case 'fornecedor-rapido': salvarFornecedorRapido(form); break;
      case 'pacote': salvarPacote(form); break;
      case 'fornecedor': salvarFornecedor(form); break;
      case 'cambio': salvarCambio(form); break;
      case 'adicionais': salvarAdicionais(form); break;
      default: break;
    }
  }
  function aoTeclar(e) {
    if (!raiz || e.key !== 'Escape') return;
    const parar = () => { e.stopImmediatePropagation(); e.preventDefault(); };
    if (camada2 && !camada2.hidden) { parar(); fecharDialogo2(true); return; }
    if (camada && !camada.hidden) { parar(); fecharDialogo(); return; }
    if (raiz.hidden || !document.contains(raiz)) return;  // saiu da página do APP: o Esc é do site
    if (S.precoRapido) { parar(); fecharPrecoRapido(); return; }
    if (!noProdutoAgora()) { parar(); fechar(); }
  }

  window.__flyCatalogo = { abrir, fechar, noProduto };
})();
