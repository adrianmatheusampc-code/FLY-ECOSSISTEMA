// =====================================================================
// FLY · CLIENTES — aba de clientes do Ecossistema FLY.
//
// Lista de clientes (foto, nome, pacote, valor) e, clicando, o perfil:
// foto, fotos em Dubai, viagens, como pagou, turma, acompanhantes e
// comprovantes.
//
// Os dados ficam no banco do Fly App (o "cérebro"): o cliente cadastrado
// aqui é o mesmo que a equipe vê no Fly Ops, e a viagem aparece no Fly App
// dele quando ele entra com o mesmo e-mail. Fotos e comprovantes ficam numa
// pasta privada: só entra quem tem login de equipe (admin/ops) no Fly App.
// =====================================================================
(function () {
  'use strict';
  if (window.__flyClientes) return;

  const CFG = {
    url: 'https://kysqnvlmmwskzabntxfj.supabase.co',
    key: 'sb_publishable_KUnWd1lU5WZARmrjV72eZQ_mIVDrXKU',
    bucket: 'clientes',
    storageKey: 'fly-cerebro-auth'
  };

  // Os mesmos pacotes (e ids) do Fly App.
  const PACOTES = [
    { id: 'explorer', nome: 'Dubai Explorer', curto: 'Explorer', nivel: 'std' },
    { id: 'gta', nome: 'Dubai GTA', curto: 'GTA', nivel: 'black' },
    { id: 'love', nome: 'Dubai In Love', curto: 'In Love', nivel: 'black' },
    { id: 'family', nome: 'Dubai Family', curto: 'Family', nivel: 'black' },
    { id: 'billionaire', nome: 'Dubai Billionaire', curto: 'Billionaire', nivel: 'bil' }
  ];
  const PKG = Object.fromEntries(PACOTES.map((p) => [p.id, p]));
  const NIVEIS = { std: 'Standard', black: 'Fly Black', bil: 'Billionaire' };
  const FORMAS = ['Pix', 'Cartão de crédito', 'Cartão de débito', 'Boleto', 'Transferência / TED', 'Dinheiro', 'Link de pagamento', 'Misto', 'Outro'];
  const BASES = ['Sede Brasil', 'Base Dubai', 'Outra base'];
  const ERROS = {
    acesso_negado: 'Essa conta não tem acesso de equipe no Fly App.',
    nome_incompleto: 'Escreva nome e sobrenome do cliente.',
    email_obrigatorio: 'Coloque o e-mail do cliente.',
    email_invalido: 'Confira o e-mail.',
    email_em_uso: 'Esse e-mail já é de outro cliente.',
    telefone_invalido: 'Confira o telefone (com DDD).',
    cliente_inexistente: 'Esse cliente não existe mais.',
    pacote_inexistente: 'Escolha o pacote.',
    data_obrigatoria: 'Coloque a data de embarque.',
    duracao_invalida: 'Confira os dias da viagem (de 2 a 61).',
    valor_obrigatorio: 'Coloque o valor total da compra.',
    valor_recebido_invalido: 'O valor recebido não pode passar do total.',
    parcelas_invalidas: 'Parcelas: de 1 a 48.',
    sem_passageiros: 'Coloque pelo menos uma pessoa viajando.',
    passageiros_demais: 'No máximo 12 pessoas por compra.',
    passageiros_invalidos: 'De 1 a 12 pessoas por compra.',
    passageiro_repetido: 'Tem um nome repetido na lista de quem viaja.',
    passageiro_sem_nome: 'Escreva o nome completo de cada acompanhante.',
    texto_longo: 'Algum campo ficou comprido demais. Encurte e tente de novo.',
    conflito_de_datas: 'já tem outra viagem nessas datas.',
    viagem_inexistente: 'Essa viagem não existe mais.',
    viagem_cancelada: 'Essa viagem foi cancelada e não pode ser editada.',
    datas_nao_reservadas: 'Não deu pra reservar as datas de todos que viajam. Confira os nomes e tente de novo.',
    status_nao_permite_confirmar: 'Essa compra não pode mais ser confirmada.'
  };

  // ------------------------------------------------------------------
  // utilidades
  // ------------------------------------------------------------------
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const semAcento = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const digitos = (s) => String(s || '').replace(/\D/g, '');
  const MINUSC = new Set(['da', 'de', 'do', 'das', 'dos', 'e', 'di', 'du', 'del', 'la', 'van', 'von']);
  function nomeBonito(s) {
    return String(s || '').trim().toLowerCase().split(/\s+/).filter(Boolean)
      .map((w, i) => (i > 0 && MINUSC.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
  }
  function iniciais(s) {
    const p = String(s || '').trim().split(/\s+/).filter((w) => w && !MINUSC.has(w.toLowerCase()));
    if (!p.length) return '?';
    return ((p[0][0] || '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
  }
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
  const valorInput = (n) => (n == null || n === '' ? '' : Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 2 }));
  function hojeISO() {
    const d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }
  function addDias(iso, n) {
    if (!iso) return '';
    const d = new Date(iso + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + Number(n || 0));
    return d.toISOString().slice(0, 10);
  }
  const dataBR = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '—');
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const mesAno = (iso) => (iso ? MESES[Number(iso.slice(5, 7)) - 1] + '/' + iso.slice(0, 4) : '');
  const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  const diaSemana = (iso) => (iso ? DIAS[new Date(iso + 'T12:00:00Z').getUTCDay()] : '');
  function waLink(tel) {
    let d = digitos(tel);
    if (!d) return '';
    if (d.startsWith('00')) d = d.slice(2);
    if (d.length === 10 || d.length === 11) d = '55' + d;
    return 'https://wa.me/' + d;
  }
  function igHandle(s) {
    let t = String(s || '').trim();
    const m = t.match(/instagram\.com\/([^/?#\s]+)/i);
    if (m) t = m[1];
    return t.replace(/^@+/, '').replace(/\s+/g, '');
  }
  const pacoteDe = (id, titulo) => PKG[id] || { id, nome: titulo || id || 'Pacote', curto: titulo || id || 'Pacote', nivel: 'nada' };
  const nomeFoto = (f) => (f ? f.thumb || f.path : '');

  // ------------------------------------------------------------------
  // banco do Fly App
  // ------------------------------------------------------------------
  let sb = null;
  function cliente() {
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
    async assinar(paths) {
      const { data, error } = await cliente().storage.from(CFG.bucket).createSignedUrls(paths, 3600);
      if (error) throw error;
      return (data || []).map((d) => ({ path: d.path, url: d.signedUrl }));
    },
    async enviar(path, blob, tipo) {
      const { error } = await cliente().storage.from(CFG.bucket).upload(path, blob, { contentType: tipo, upsert: false, cacheControl: '3600' });
      if (error) throw error;
    },
    async registrar(row) {
      const { data, error } = await cliente().from('cliente_arquivos').insert(row).select().single();
      if (error) throw error;
      return data;
    },
    async apagar(arq) {
      const { error } = await cliente().from('cliente_arquivos').delete().eq('id', arq.id);
      if (error) throw error;
      const paths = [arq.path, arq.thumb || arq.thumb_path].filter(Boolean);
      if (paths.length) { try { await cliente().storage.from(CFG.bucket).remove(paths); } catch (e) { } }  // fica órfão, sem problema
    }
  };
  // window.__flyCliMock: usado só nos testes da tela, sem banco.
  const api = window.__flyCliMock || apiReal;

  function msgErro(e) {
    const m = String((e && (e.message || e.error_description || e.msg)) || e || '');
    if (/Invalid login credentials/i.test(m)) return 'E-mail ou senha errados.';
    if (/Email not confirmed/i.test(m)) return 'Esse e-mail ainda não foi confirmado.';
    if (/Failed to fetch|NetworkError|Load failed|network/i.test(m)) return 'Sem conexão com o banco do Fly App. Tenta de novo em instantes.';
    if (/mime type|not supported|invalid_mime/i.test(m)) return 'Formato não aceito. Use foto (JPG, PNG, HEIC) ou PDF.';
    if (/exceeded|too large|Payload too large/i.test(m)) return 'Arquivo grande demais (até 25 MB).';
    const k = Object.keys(ERROS).find((key) => m.includes(key));
    const det = String((e && e.details) || '');
    if (k === 'conflito_de_datas') return nomeBonito(det.split(' já tem')[0] || 'Alguém') + ' ' + ERROS[k];
    if (k === 'email_em_uso' && det) return `Esse e-mail já é de ${nomeBonito(det)}. Procure na lista de clientes.`;
    if (k) return ERROS[k];
    if (/Could not find the function|PGRST202|does not exist/i.test(m)) return 'A aba de clientes ainda está sendo ligada ao banco do Fly App. Tente de novo em alguns minutos.';
    return 'Não deu certo: ' + m.slice(0, 180);
  }
  const ehSessaoVencida = (e) => /JWT|jwt expired|invalid claim|refresh token/i.test(String((e && e.message) || ''));

  // links assinados das fotos (a pasta é privada): guardados por ~1h
  const urlCache = new Map();
  async function assinar(paths) {
    const agora = Date.now();
    const falta = [...new Set(paths.filter(Boolean))].filter((p) => { const c = urlCache.get(p); return !c || c.ate < agora + 60000; });
    for (let i = 0; i < falta.length; i += 100) {
      try {
        const lote = await api.assinar(falta.slice(i, i + 100));
        lote.forEach((r) => { if (r && r.url) urlCache.set(r.path, { url: r.url, ate: agora + 3500 * 1000 }); });
      } catch (e) { console.warn('[FLY Clientes] links das fotos:', e); }
    }
  }
  const urlDe = (p) => (urlCache.get(p) || {}).url || '';
  async function hidratar(raiz) {
    const imgs = [...raiz.querySelectorAll('img[data-path]')];
    if (!imgs.length) return;
    await assinar(imgs.map((i) => i.dataset.path));
    imgs.forEach((img) => {
      const u = urlDe(img.dataset.path);
      if (!u || img.getAttribute('src') === u) return;
      img.addEventListener('load', () => img.classList.add('ok'), { once: true });
      img.src = u;
    });
  }

  // ------------------------------------------------------------------
  // arquivos: foto reduzida + miniatura, PDF como veio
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
      const esc2 = Math.min(1, lado / Math.max(bmp.width, bmp.height));
      const w = Math.max(1, Math.round(bmp.width * esc2));
      const h = Math.max(1, Math.round(bmp.height * esc2));
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      cv.getContext('2d').drawImage(bmp, 0, 0, w, h);
      if (bmp.close) bmp.close();
      return await new Promise((r) => cv.toBlob(r, 'image/jpeg', qualidade));
    } catch (e) {
      return null; // ex.: HEIC no Chrome — sobe o original
    }
  }
  function mimeDe(file) {
    if (file.type) return file.type;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    return { pdf: 'application/pdf', heic: 'image/heic', heif: 'image/heif', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[ext] || 'application/octet-stream';
  }
  const novoId = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  async function enviarArquivo({ clienteId, orderId, tipo, file }) {
    const mime = mimeDe(file);
    const ehPdf = mime === 'application/pdf';
    let principal = file;
    let tipoFinal = mime;
    let ext = (file.name.split('.').pop() || 'bin').toLowerCase();
    let miniatura = null;
    if (!ehPdf) {
      const grande = await reduzir(file, tipo === 'comprovante' ? 2200 : 1800, 0.86);
      if (grande) {
        principal = grande; tipoFinal = 'image/jpeg'; ext = 'jpg';
        miniatura = await reduzir(file, 560, 0.8);
      }
    }
    const base = `${clienteId}/${tipo}/${novoId()}`;
    const path = `${base}.${ext}`;
    const thumbPath = miniatura ? `${base}_t.jpg` : null;
    await api.enviar(path, principal, tipoFinal);
    if (miniatura) await api.enviar(thumbPath, miniatura, 'image/jpeg');
    return api.registrar({
      cliente_id: clienteId, order_id: orderId || null, tipo, path, thumb_path: thumbPath,
      nome: file.name.slice(0, 200), mime: tipoFinal, bytes: principal.size || null
    });
  }

  // ------------------------------------------------------------------
  // estado e montagem
  // ------------------------------------------------------------------
  const S = {
    view: 'login', lista: [], carregou: false,
    q: '', pacote: '', fTurma: '', ordem: 'recentes',
    perfil: null, turma: null, deTurma: null, lb: null
  };
  let raiz = null, tela = null, camada = null, lbEl = null, toastEl = null, toastTimer = 0;

  const ICONE_BUSCA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>';
  const ICONE_SAIR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><path d="M10 17l-5-5 5-5"/><path d="M5 12h11"/></svg>';

  function montar() {
    if (raiz) return;
    raiz = document.createElement('div');
    raiz.className = 'fcl';
    raiz.id = 'flyCli';
    raiz.hidden = true;
    raiz.setAttribute('role', 'dialog');
    raiz.setAttribute('aria-label', 'Clientes FLY');
    raiz.innerHTML = '<div class="fcl__tela"></div><div class="fcl-camada" hidden></div><div class="fcl-lb" hidden></div><div class="fcl-toast" role="status" aria-live="polite"></div>';
    document.body.appendChild(raiz);
    tela = raiz.querySelector('.fcl__tela');
    camada = raiz.querySelector('.fcl-camada');
    lbEl = raiz.querySelector('.fcl-lb');
    toastEl = raiz.querySelector('.fcl-toast');
    raiz.addEventListener('click', aoClicar);
    raiz.addEventListener('input', aoDigitar);
    raiz.addEventListener('change', aoMudar);
    raiz.addEventListener('submit', aoEnviar);
    // Fase de captura: o Esc que fecha a aba não chega no Esc do site (que volta uma tela).
    window.addEventListener('keydown', aoTeclar, true);
  }

  function toast(msg, erro) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.toggle('erro', !!erro);
    toastEl.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('on'), erro ? 5200 : 3000);
  }

  async function abrir() {
    montar();
    raiz.hidden = false;
    document.body.classList.add('fly-cli-open');
    try { window.__flyTimelineLanding && window.__flyTimelineLanding.setActive && window.__flyTimelineLanding.setActive(false); } catch (e) { }
    if (S.carregou) { if (S.view === 'lista') renderLista(); carregarLista(); return; }
    renderCarregando('Abrindo clientes…');
    let sessao = null;
    try { sessao = await api.sessao(); } catch (e) { }  // sem sessão
    if (!sessao) return renderLogin();
    await carregarLista(true);
  }
  function fechar() {
    if (!raiz || raiz.hidden) return;
    raiz.hidden = true;
    document.body.classList.remove('fly-cli-open');
    const grid = document.getElementById('gridView');
    if (grid && !grid.classList.contains('hidden')) {
      try { window.__flyTimelineLanding && window.__flyTimelineLanding.setActive && window.__flyTimelineLanding.setActive(true); } catch (e) { }
    }
  }

  async function carregarLista(primeira) {
    if (primeira) renderCarregando('Carregando clientes…');
    try {
      S.lista = (await api.rpc('eco_clientes')) || [];
      S.carregou = true;
      if (S.view === 'login' || S.view === 'carregando' || S.view === 'erro' || S.view === 'lista') renderLista();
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
  function topoSimples(titulo, sub) {
    return `<header class="fcl__top fcl__top--simples">
      <div class="fcl__marca"><span class="fcl__kicker">ECOSSISTEMA FLY</span><h1 class="fcl__titulo">${esc(titulo)}</h1>${sub ? `<span class="fcl__sub">${esc(sub)}</span>` : ''}</div>
      <div></div>
      <div class="fcl__acoes"><button class="fcl-icone" data-a="fechar" aria-label="Fechar" title="Fechar (Esc)">×</button></div>
    </header>`;
  }
  function renderCarregando(txt) {
    S.view = 'carregando';
    tela.innerHTML = topoSimples('CLIENTES') + `<div class="fcl-carregando"><span class="fcl-spin"></span>${esc(txt || 'Carregando…')}</div>`;
  }
  function renderErro(msg) {
    S.view = 'erro';
    tela.innerHTML = topoSimples('CLIENTES') + `<div class="fcl-vazio"><div class="fcl-vazio__ico">&#9888;&#65039;</div><h2>Não consegui abrir os clientes</h2><p>${esc(msg)}</p><button class="fcl-btn fcl-btn--gold" data-a="recarregar">Tentar de novo</button></div>`;
  }
  function renderLogin(aviso) {
    S.view = 'login';
    tela.innerHTML = `<div class="fcl-login">
      <button class="fcl-icone fcl-login__x" data-a="fechar" aria-label="Fechar">×</button>
      <div class="fcl-login__card">
        <img class="fcl-login__logo" src="assets/fly-logo-white.svg" alt="FLY">
        <h2>CLIENTES</h2>
        <p>Entre com a sua conta de equipe do Fly App (a mesma do Fly Ops).</p>
        <form data-form="login" autocomplete="on">
          <label class="fcl-f"><span>E-mail</span><input name="email" type="email" autocomplete="username" required></label>
          <label class="fcl-f"><span>Senha</span><input name="senha" type="password" autocomplete="current-password" required></label>
          <p class="fcl-form__erro" data-erro>${esc(aviso || '')}</p>
          <button class="fcl-btn fcl-btn--gold" type="submit">Entrar</button>
        </form>
      </div>
    </div>`;
    const em = tela.querySelector('input[name="email"]');
    if (em) setTimeout(() => em.focus(), 60);
  }

  // ------------------------------------------------------------------
  // lista
  // ------------------------------------------------------------------
  function resumo(viagens) {
    const vs = (viagens || []).filter((v) => v.status !== 'cancelado');
    const hoje = hojeISO();
    const total = vs.reduce((s, v) => s + (Number(v.total) || 0), 0);
    const recebidoDe = (v) => (v.valor_recebido != null ? v.valor_recebido : v.recebido);
    const falta = vs.reduce((s, v) => { const r = recebidoDe(v); return s + (r == null ? 0 : Math.max(0, (Number(v.total) || 0) - Number(r))); }, 0);
    const futuras = vs.filter((v) => v.saida && v.saida >= hoje).sort((a, b) => a.saida.localeCompare(b.saida));
    const passadas = vs.filter((v) => v.saida && v.saida < hoje).sort((a, b) => b.saida.localeCompare(a.saida));
    return { total, falta, n: vs.length, proxima: futuras[0] || null, ultima: passadas[0] || null, destaque: futuras[0] || passadas[0] || vs[0] || null };
  }
  function filtrar() {
    const q = semAcento(S.q.trim());
    const qd = digitos(S.q);
    let itens = S.lista.map((c) => Object.assign({ _r: resumo(c.viagens) }, c));
    if (q) {
      itens = itens.filter((c) => semAcento([c.nome, c.email, c.instagram, c.cidade].join(' ')).includes(q) || (qd.length >= 4 && digitos(c.telefone).includes(qd)));
    }
    if (S.pacote) itens = itens.filter((c) => (c.viagens || []).some((v) => v.pacote === S.pacote && v.status !== 'cancelado'));
    if (S.fTurma) {
      const [p, d] = S.fTurma.split('|');
      itens = itens.filter((c) => (c.viagens || []).some((v) => v.pacote === p && v.saida === d && v.status !== 'cancelado'));
    }
    const porNome = (a, b) => semAcento(a.nome).localeCompare(semAcento(b.nome));
    if (S.ordem === 'nome') itens.sort(porNome);
    else if (S.ordem === 'valor') itens.sort((a, b) => b._r.total - a._r.total || porNome(a, b));
    else if (S.ordem === 'proxima') itens.sort((a, b) => ((a._r.proxima && a._r.proxima.saida) || '9999').localeCompare((b._r.proxima && b._r.proxima.saida) || '9999') || porNome(a, b));
    else itens.sort((a, b) => String(b.atualizado_em || '').localeCompare(String(a.atualizado_em || '')));
    return itens;
  }
  function opcoesTurma() {
    const mapa = new Map();
    S.lista.forEach((c) => (c.viagens || []).forEach((v) => {
      if (v.status === 'cancelado' || !v.saida || !v.pacote) return;
      const k = v.pacote + '|' + v.saida;
      const t = mapa.get(k) || { k, pacote: v.pacote, saida: v.saida, clientes: 0 };
      t.clientes += 1;
      mapa.set(k, t);
    }));
    return [...mapa.values()].sort((a, b) => b.saida.localeCompare(a.saida));
  }
  function renderLista() {
    S.view = 'lista';
    const n = S.lista.length;
    const turmas = opcoesTurma();
    tela.innerHTML = `
      <header class="fcl__top">
        <div class="fcl__marca"><span class="fcl__kicker">ECOSSISTEMA FLY</span><h1 class="fcl__titulo">CLIENTES</h1><span class="fcl__sub" data-conta>${n} cliente${n === 1 ? '' : 's'}</span></div>
        <div class="fcl__busca">${ICONE_BUSCA}<input type="search" data-busca placeholder="Buscar por nome, telefone, e-mail ou Instagram" value="${esc(S.q)}" aria-label="Buscar cliente"></div>
        <div class="fcl__acoes">
          <button class="fcl-btn fcl-btn--sm" data-a="ir-app" title="Abrir o App Fly: passeios, pacotes e preços"><span aria-hidden="true">📲</span><span class="fcl-btn__txt">App Fly</span></button>
          <button class="fcl-btn fcl-btn--gold" data-a="novo"><span aria-hidden="true">+</span><span class="fcl-btn__txt">Novo cliente</span></button>
          <button class="fcl-icone" data-a="sair" title="Sair da conta" aria-label="Sair da conta">${ICONE_SAIR}</button>
          <button class="fcl-icone" data-a="fechar" aria-label="Fechar" title="Fechar (Esc)">×</button>
        </div>
      </header>
      <div class="fcl__filtros">
        <button class="fcl-chipf ${S.pacote ? '' : 'on'}" data-a="pacote" data-v="">Todos</button>
        ${PACOTES.map((p) => `<button class="fcl-chipf ${S.pacote === p.id ? 'on' : ''}" data-a="pacote" data-v="${p.id}">${esc(p.curto)}</button>`).join('')}
        <span class="fcl-sep"></span>
        <select class="fcl-sel" data-filtro="turma" aria-label="Turma">
          <option value="">Todas as turmas</option>
          ${turmas.map((t) => `<option value="${esc(t.k)}" ${S.fTurma === t.k ? 'selected' : ''}>${esc(pacoteDe(t.pacote).curto)} · ${dataBR(t.saida)} (${t.clientes})</option>`).join('')}
        </select>
        <select class="fcl-sel" data-filtro="ordem" aria-label="Ordem">
          <option value="recentes" ${S.ordem === 'recentes' ? 'selected' : ''}>Mais recentes</option>
          <option value="nome" ${S.ordem === 'nome' ? 'selected' : ''}>Nome (A–Z)</option>
          <option value="valor" ${S.ordem === 'valor' ? 'selected' : ''}>Maior valor</option>
          <option value="proxima" ${S.ordem === 'proxima' ? 'selected' : ''}>Próximo embarque</option>
        </select>
      </div>
      <div class="fcl__scroll" data-grade></div>`;
    renderGrade();
  }
  function renderGrade() {
    const alvo = tela.querySelector('[data-grade]');
    if (!alvo) return;
    const itens = filtrar();
    if (!S.lista.length) {
      alvo.innerHTML = `<div class="fcl-vazio"><div class="fcl-vazio__ico">&#9992;&#65039;</div><h2>Nenhum cliente ainda</h2>
        <p>Cadastre o primeiro: foto, contato, pacote, como pagou, turma, acompanhantes e comprovantes. Tudo fica guardado no banco do Fly App.</p>
        <button class="fcl-btn fcl-btn--gold" data-a="novo">+ Cadastrar o primeiro cliente</button></div>`;
      return;
    }
    if (!itens.length) {
      alvo.innerHTML = `<div class="fcl-vazio"><div class="fcl-vazio__ico">🔎</div><h2>Ninguém com esse filtro</h2><p>Tente outro nome ou limpe os filtros.</p><button class="fcl-btn" data-a="limpar">Limpar filtros</button></div>`;
      return;
    }
    alvo.innerHTML = `<div class="fcl-grid">${itens.map(cardHTML).join('')}</div>`;
    hidratar(alvo);
  }
  function fotoHTML(path, nome) {
    return `${path ? `<img class="fcl-img" data-path="${esc(path)}" alt="" loading="lazy" decoding="async">` : ''}<div class="fcl-ini">${esc(iniciais(nome))}</div>`;
  }
  function cardHTML(c) {
    const r = c._r || resumo(c.viagens);
    const d = r.destaque;
    const p = d ? pacoteDe(d.pacote) : null;
    let quando = 'Sem viagem ainda';
    if (r.proxima) quando = 'Embarca ' + dataBR(r.proxima.saida);
    else if (r.ultima) quando = 'Viajou em ' + mesAno(r.ultima.saida);
    return `<button class="fcl-card" data-a="perfil" data-id="${esc(c.id)}">
      <div class="fcl-card__foto">
        ${fotoHTML(c.foto || c.foto_full, c.nome)}
        ${c.nivel ? `<span class="fcl-card__selo fcl-nivel fcl-nivel--${esc(c.nivel)}">${esc(NIVEIS[c.nivel] || c.nivel)}</span>` : ''}
        ${r.falta > 0 ? `<span class="fcl-card__falta fcl-tag">falta ${esc(brl(r.falta))}</span>` : ''}
      </div>
      <div class="fcl-card__corpo">
        <div class="fcl-card__nome">${esc(nomeBonito(c.nome))}</div>
        <div>${p ? `<span class="fcl-pill fcl-pill--${esc(p.nivel)}">${esc(p.nome)}${r.n > 1 ? ` +${r.n - 1}` : ''}</span>` : '<span class="fcl-pill fcl-pill--nada">Sem pacote</span>'}</div>
        <div class="fcl-card__linha"><span class="fcl-card__valor">${r.total ? esc(brl(r.total)) : '—'}</span><span class="fcl-card__data">${esc(quando)}</span></div>
      </div>
    </button>`;
  }

  // ------------------------------------------------------------------
  // perfil
  // ------------------------------------------------------------------
  async function abrirPerfil(id, manterRolagem) {
    const rolagem = manterRolagem ? ((tela.querySelector('.fcl__scroll') || {}).scrollTop || 0) : 0;
    if (!manterRolagem) renderCarregando('Abrindo perfil…');
    try {
      S.perfil = await api.rpc('eco_cliente', { p_id: id });
      renderPerfil();
      if (rolagem) { const sc = tela.querySelector('.fcl__scroll'); if (sc) sc.scrollTop = rolagem; }
    } catch (e) {
      if (ehSessaoVencida(e)) { await api.sair(); S.carregou = false; return renderLogin('Sua sessão expirou. Entre de novo.'); }
      toast(msgErro(e), true);
      if (!manterRolagem) renderLista();
    }
  }
  function statusPagamento(v) {
    if (v.status === 'cancelado') return { cls: 'cancel', txt: 'Cancelada' };
    const total = Number(v.total) || 0;
    if (v.valor_recebido == null) return v.status === 'confirmado' ? { cls: 'ok', txt: 'Confirmada' } : { cls: 'espera', txt: 'Em conferência' };
    const r = Number(v.valor_recebido) || 0;
    if (r >= total && total > 0) return { cls: 'pago', txt: 'Pago' };
    if (r > 0) return { cls: 'parcial', txt: 'Parcial · falta ' + brl(total - r) };
    return { cls: 'receber', txt: 'A receber' };
  }
  // A viagem só aparece no Fly App do cliente depois que o pagamento entra (pago ou parcial).
  const aguardandoPgto = (v) => v.status === 'aguardando_pagamento' || v.status === 'pagamento_em_analise';
  function appHTML(v) {
    if (v.status === 'cancelado') return '';
    const c = S.perfil || {};
    if (aguardandoPgto(v)) {
      return `<div class="fcl-app fcl-app--espera"><span class="fcl-app__ico" aria-hidden="true">&#9203;</span>
        <span class="fcl-app__txt"><b>Aguardando pagamento.</b> Ainda não aparece no Fly App do cliente.</span>
        <button class="fcl-btn fcl-btn--sm fcl-btn--gold" data-a="confirmar-pgto" data-oid="${esc(v.id)}">Recebi o pagamento</button></div>`;
    }
    const txt = c.conta_vinculada
      ? '<b>No Fly App.</b> O cliente já vê essa viagem no app.'
      : `<b>Liberada no Fly App.</b> Aparece quando ${esc(nomeBonito(String(c.nome || 'o cliente').split(' ')[0]))} entrar no app com ${esc(c.email || 'o e-mail cadastrado')}.`;
    return `<div class="fcl-app fcl-app--ok"><span class="fcl-app__ico" aria-hidden="true">&#10003;</span><span class="fcl-app__txt">${txt}</span></div>`;
  }
  const campo = (rotulo, valor, ouro) => `<div class="fcl-campo ${ouro ? 'fcl-campo--ouro' : ''}"><span>${esc(rotulo)}</span><strong>${esc(valor)}</strong></div>`;
  function compHTML(a) {
    const img = /^image\//.test(a.mime || '') || a.thumb;
    if (img) return `<button class="fcl-comp" data-a="ver-comp" data-id="${esc(a.id)}" title="${esc(a.nome || 'Comprovante')}"><img class="fcl-img" data-path="${esc(a.thumb || a.path)}" alt=""></button>`;
    return `<button class="fcl-comp fcl-comp--pdf" data-a="ver-comp" data-id="${esc(a.id)}" title="${esc(a.nome || 'Comprovante')}">PDF<small>${esc(a.nome || '')}</small></button>`;
  }
  function viagemHTML(v, titularNome) {
    const p = pacoteDe(v.pacote, v.pacote_titulo);
    const cancel = v.status === 'cancelado';
    const st = statusPagamento(v);
    const pax = v.passageiros || [];
    const titularViaja = pax.some((x) => x.titular) || pax.some((x) => semAcento(x.nome) === semAcento(titularNome));
    const acomp = pax.filter((x) => !x.titular && semAcento(x.nome) !== semAcento(titularNome));
    const pg = [v.forma_pagamento, v.parcelas ? v.parcelas + 'x' : ''].filter(Boolean).join(' · ') || '—';
    const t = v.turma;
    return `<article class="fcl-viagem ${cancel ? 'is-cancel' : ''}">
      <header class="fcl-viagem__cab">
        <span class="fcl-pill fcl-pill--${esc(p.nivel)}">${esc(p.nome)}</span>
        <span class="fcl-viagem__datas">${dataBR(v.saida)} → ${dataBR(v.volta)}<small>${v.dias ? v.dias + ' dias' : ''}</small></span>
        <span class="fcl-status fcl-status--${st.cls}">${esc(st.txt)}</span>
      </header>
      ${appHTML(v)}
      <div class="fcl-viagem__grade">
        ${campo('Valor total', brl(v.total), true)}
        ${campo('Recebido', v.valor_recebido == null ? '—' : brl(v.valor_recebido))}
        ${campo('Pagamento', pg)}
        ${campo('Data da venda', v.data_venda ? dataBR(v.data_venda) : '—')}
        ${campo('Vendedor', v.vendedor || '—')}
        ${campo('Base', v.base || '—')}
      </div>
      <div class="fcl-viagem__grupo">
        ${v.pacote && v.saida ? `<button class="fcl-turma" data-a="turma" data-p="${esc(v.pacote)}" data-d="${esc(v.saida)}">
          <span class="fcl-turma__k">Turma</span><span>${esc(p.curto)} · ${dataBR(v.saida)}</span>
          ${t ? `<span class="fcl-turma__n">${t.clientes} cliente${t.clientes === 1 ? '' : 's'} · ${t.pessoas} pessoa${t.pessoas === 1 ? '' : 's'}</span>` : ''}
          <span class="fcl-turma__seta" aria-hidden="true">→</span></button>` : '<span></span>'}
        <div class="fcl-acomp">
          <span class="fcl-label">Viaja com</span>
          ${acomp.length ? acomp.map((x) => `<span class="fcl-chip">${esc(nomeBonito(x.nome))}</span>`).join('') : `<span class="fcl-muted">${titularViaja ? 'Viaja sozinho' : '—'}</span>`}
          ${titularViaja ? '' : '<span class="fcl-chip fcl-chip--aviso">O cliente não viaja</span>'}
        </div>
      </div>
      <div class="fcl-viagem__comp">
        <span class="fcl-label">Comprovantes</span>
        <div class="fcl-comps" style="margin-top:8px">
          ${(v.comprovantes || []).map(compHTML).join('')}
          ${cancel ? '' : `<button class="fcl-comp fcl-comp--add" data-a="add-comp" data-oid="${esc(v.id)}" title="Adicionar comprovante" aria-label="Adicionar comprovante">+</button>`}
          ${cancel && !(v.comprovantes || []).length ? '<span class="fcl-muted">—</span>' : ''}
        </div>
      </div>
      ${v.observacao ? `<p class="fcl-viagem__obs">${esc(v.observacao)}</p>` : ''}
      ${cancel ? '' : `<footer class="fcl-viagem__pe"><button class="fcl-link" data-a="editar-viagem" data-oid="${esc(v.id)}">Editar viagem</button><button class="fcl-link fcl-link--perigo" data-a="cancelar-viagem" data-oid="${esc(v.id)}">Cancelar viagem</button></footer>`}
    </article>`;
  }
  function renderPerfil() {
    const c = S.perfil;
    if (!c) return;
    S.view = 'perfil';
    const r = resumo(c.viagens);
    const foto = c.foto;
    const ig = igHandle(c.instagram);
    const ultimaOuProxima = r.proxima ? ['Próximo embarque', dataBR(r.proxima.saida)] : r.ultima ? ['Última viagem', dataBR(r.ultima.saida)] : ['Viagens', 'Nenhuma ainda'];
    const fotos = c.fotos || [];
    tela.innerHTML = `
      <header class="fcl__top fcl__top--simples">
        <div><button class="fcl__voltar" data-a="voltar">← ${S.deTurma ? 'TURMA' : 'CLIENTES'}</button></div>
        <div></div>
        <div class="fcl__acoes"><button class="fcl-icone" data-a="fechar" aria-label="Fechar" title="Fechar (Esc)">×</button></div>
      </header>
      <div class="fcl__scroll"><div class="fcl-perfil">
        <section class="fcl-hero">
          <div class="fcl-hero__foto" data-a="ver-perfil">
            ${fotoHTML(nomeFoto(foto), c.nome)}
            <button class="fcl-hero__trocar" data-a="foto-perfil">${foto ? 'Trocar foto' : '+ Foto do cliente'}</button>
          </div>
          <div class="fcl-hero__info">
            <div>${c.nivel ? `<span class="fcl-nivel fcl-nivel--${esc(c.nivel)}">${esc(NIVEIS[c.nivel] || c.nivel)}</span>` : ''}</div>
            <h2 class="fcl-hero__nome">${esc(nomeBonito(c.nome))}</h2>
            <div class="fcl-contatos">
              ${c.telefone ? `<a class="fcl-chip fcl-chip--zap" href="${esc(waLink(c.telefone))}" target="_blank" rel="noopener">WhatsApp · ${esc(c.telefone)}</a>` : ''}
              ${ig ? `<a class="fcl-chip" href="https://instagram.com/${esc(ig)}" target="_blank" rel="noopener">@${esc(ig)}</a>` : ''}
              ${c.email ? `<a class="fcl-chip" href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : ''}
              ${c.cidade ? `<span class="fcl-chip">${esc(c.cidade)}</span>` : ''}
              ${c.conta_vinculada ? '<span class="fcl-chip fcl-chip--ok">Usa o Fly App</span>' : ''}
            </div>
            <div class="fcl-stats">
              <div class="fcl-stat fcl-stat--ouro"><span>Total em compras</span><strong>${esc(brl(r.total))}</strong></div>
              <div class="fcl-stat"><span>Viagens</span><strong>${r.n}</strong></div>
              <div class="fcl-stat"><span>${esc(ultimaOuProxima[0])}</span><strong>${esc(ultimaOuProxima[1])}</strong></div>
              ${r.falta > 0 ? `<div class="fcl-stat fcl-stat--aviso"><span>Falta receber</span><strong>${esc(brl(r.falta))}</strong></div>` : ''}
            </div>
            <div class="fcl-hero__acoes">
              <button class="fcl-btn" data-a="editar-cliente">Editar dados</button>
              <button class="fcl-btn fcl-btn--gold" data-a="nova-viagem">+ Nova viagem</button>
            </div>
          </div>
        </section>

        <section class="fcl-sec">
          <div class="fcl-sec__cab"><h3>Viagens e pagamentos</h3><button class="fcl-btn fcl-btn--sm" data-a="nova-viagem">+ Nova viagem</button></div>
          ${(c.viagens || []).length ? c.viagens.map((v) => viagemHTML(v, c.nome)).join('') : '<p class="fcl-muted">Nenhuma viagem cadastrada ainda.</p>'}
        </section>

        <section class="fcl-sec">
          <div class="fcl-sec__cab"><h3>Fotos em Dubai</h3><span class="fcl-muted">${fotos.length ? fotos.length + ' foto' + (fotos.length === 1 ? '' : 's') : ''}</span></div>
          <div class="fcl-galeria">
            <button class="fcl-foto fcl-foto--add" data-a="add-fotos"><b>+</b>Adicionar fotos</button>
            ${fotos.map((f) => `<button class="fcl-foto" data-a="ver-foto" data-id="${esc(f.id)}">${f.thumb || f.path ? `<img class="fcl-img" data-path="${esc(f.thumb || f.path)}" alt="" loading="lazy">` : ''}</button>`).join('')}
          </div>
        </section>

        ${c.observacoes ? `<section class="fcl-sec"><div class="fcl-sec__cab"><h3>Observações</h3></div><p class="fcl-obs">${esc(c.observacoes)}</p></section>` : ''}
        ${(c.comprovantes_soltos || []).length ? `<section class="fcl-sec"><div class="fcl-sec__cab"><h3>Outros comprovantes</h3></div><div class="fcl-comps">${c.comprovantes_soltos.map(compHTML).join('')}</div></section>` : ''}
      </div></div>`;
    hidratar(tela);
  }

  // ------------------------------------------------------------------
  // turma
  // ------------------------------------------------------------------
  async function abrirTurma(pacote, saida) {
    S.deTurma = null;
    const voltarPara = S.perfil ? S.perfil.id : null;
    renderCarregando('Abrindo turma…');
    try {
      S.turma = Object.assign(await api.rpc('eco_turma', { p_pacote: pacote, p_saida: saida }), { _voltar: voltarPara });
      renderTurma();
    } catch (e) {
      toast(msgErro(e), true);
      if (voltarPara) renderPerfil(); else renderLista();
    }
  }
  function renderTurma() {
    const t = S.turma;
    if (!t) return;
    S.view = 'turma';
    const p = pacoteDe(t.pacote, t.pacote_titulo);
    const membros = t.membros || [];
    const pessoas = membros.reduce((s, m) => s + (Number(m.pessoas) || 0), 0);
    tela.innerHTML = `
      <header class="fcl__top fcl__top--simples">
        <div><button class="fcl__voltar" data-a="voltar">← ${t._voltar ? 'PERFIL' : 'CLIENTES'}</button></div>
        <div></div>
        <div class="fcl__acoes"><button class="fcl-icone" data-a="fechar" aria-label="Fechar">×</button></div>
      </header>
      <div class="fcl__scroll"><div class="fcl-perfil">
        <div class="fcl-turma-hero">
          <span class="fcl-pill fcl-pill--${esc(p.nivel)}">${esc(p.nome)}</span>
          <h2>Turma de ${dataBR(t.saida)}</h2>
          <p>${esc(diaSemana(t.saida))}, ${dataBR(t.saida)}${t.volta ? ' → ' + dataBR(t.volta) : ''} · ${membros.length} cliente${membros.length === 1 ? '' : 's'} · ${pessoas} pessoa${pessoas === 1 ? '' : 's'}</p>
        </div>
        <div class="fcl-grid">
          ${membros.map((m) => {
            const outros = (m.passageiros || []).filter((n) => semAcento(n) !== semAcento(m.nome)).map(nomeBonito);
            return `<button class="fcl-card" data-a="perfil" data-id="${esc(m.cliente_id)}" data-turma-volta="1">
              <div class="fcl-card__foto">${fotoHTML(m.foto, m.nome)}</div>
              <div class="fcl-card__corpo">
                <div class="fcl-card__nome">${esc(nomeBonito(m.nome))}</div>
                <div class="fcl-card__com">${outros.length ? 'Com ' + esc(outros.join(', ')) : 'Viaja sozinho'}</div>
              </div></button>`;
          }).join('')}
        </div>
      </div></div>`;
    hidratar(tela);
  }

  // ------------------------------------------------------------------
  // diálogos
  // ------------------------------------------------------------------
  function abrirDialogo(html, peq) {
    camada.innerHTML = `<div class="fcl-dlg ${peq ? 'fcl-dlg--peq' : ''}" role="dialog" aria-modal="true">${html}</div>`;
    camada.hidden = false;
    const primeiro = camada.querySelector('input:not([type="hidden"]):not([type="file"]), select, textarea');
    if (primeiro) setTimeout(() => primeiro.focus(), 60);
    return camada.querySelector('.fcl-dlg');
  }
  function fecharDialogo() {
    camada.hidden = true;
    camada.innerHTML = '';
  }
  function confirmar(texto, ok, perigo) {
    return new Promise((res) => {
      const dlg = abrirDialogo(`<h3>Confirmar</h3><p>${esc(texto)}</p>
        <div class="fcl-form__acoes"><button class="fcl-btn" data-r="nao">Voltar</button><button class="fcl-btn ${perigo ? 'fcl-btn--perigo' : 'fcl-btn--gold'}" data-r="sim">${esc(ok || 'Confirmar')}</button></div>`, true);
      dlg.addEventListener('click', (e) => {
        const b = e.target.closest('[data-r]');
        if (!b) return;
        e.stopPropagation();
        fecharDialogo();
        res(b.dataset.r === 'sim');
      });
    });
  }

  function camposViagemHTML(v, novo) {
    v = v || {};
    const pax = v.passageiros || [];
    const titular = S.perfil ? S.perfil.nome : '';
    const acomp = pax.filter((x) => !x.titular && semAcento(x.nome) !== semAcento(titular)).map((x) => nomeBonito(x.nome));
    const viaja = !v.id || pax.some((x) => x.titular) || pax.some((x) => semAcento(x.nome) === semAcento(titular));
    let pg = 'pago';
    if (v.id) {
      if (v.valor_recebido == null) pg = 'pago';
      else if (Number(v.valor_recebido) >= Number(v.total)) pg = 'pago';
      else if (Number(v.valor_recebido) > 0) pg = 'parcial';
      else pg = 'receber';
    }
    if (v._pg) pg = v._pg;
    return `<div class="fcl-f-grid">
      <div class="fcl-f fcl-f--full"><span>Pacote *</span>
        <div class="fcl-seg">${PACOTES.map((p) => `<label class="fcl-seg__o"><input type="radio" name="pacote" value="${p.id}" ${v.pacote === p.id ? 'checked' : ''}><span>${esc(p.curto)}</span></label>`).join('')}</div></div>
      <label class="fcl-f"><span>Embarque *</span><input type="date" name="saida" value="${esc(v.saida || '')}"></label>
      <label class="fcl-f"><span>Dias de viagem</span><input type="number" name="dias" min="2" max="61" value="${esc(v.dias || 8)}"><small data-volta></small></label>
      <label class="fcl-f"><span>Valor total (R$) *</span><input name="total" inputmode="decimal" placeholder="Ex.: 18.500" value="${esc(valorInput(v.total))}"></label>
      <label class="fcl-f"><span>Forma de pagamento</span><select name="forma_pagamento"><option value="">—</option>${FORMAS.map((f) => `<option ${v.forma_pagamento === f ? 'selected' : ''}>${esc(f)}</option>`).join('')}</select></label>
      <div class="fcl-f fcl-f--full"><span>Pagamento</span>
        <div class="fcl-seg">${[['pago', 'Pago'], ['parcial', 'Parcial'], ['receber', 'A receber']].map(([k, t]) => `<label class="fcl-seg__o"><input type="radio" name="pgto" value="${k}" ${pg === k ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div>
        <small class="fcl-dica" data-dica-pgto data-status="${esc(v.status || '')}">${dicaPgto(pg, v.status)}</small></div>
      <label class="fcl-f" data-so-parcial ${pg === 'parcial' ? '' : 'hidden'}><span>Já recebido (R$)</span><input name="valor_recebido" inputmode="decimal" value="${esc(pg === 'parcial' ? valorInput(v.valor_recebido) : '')}"></label>
      <label class="fcl-f"><span>Parcelas</span><input type="number" name="parcelas" min="1" max="48" placeholder="1" value="${esc(v.parcelas || '')}"></label>
      <label class="fcl-f"><span>Data da venda</span><input type="date" name="data_venda" value="${esc(v.data_venda || '')}"></label>
      <label class="fcl-f"><span>Vendedor</span><input name="vendedor" value="${esc(v.vendedor || '')}"></label>
      <label class="fcl-f"><span>Base</span><select name="base"><option value="">—</option>${BASES.map((b) => `<option ${v.base === b ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></label>
      <div class="fcl-f fcl-f--full"><span>Acompanhantes (nome completo, um por linha)</span>
        <textarea name="acompanhantes" rows="3" placeholder="Ex.: Ana Souza&#10;Pedro Souza">${esc(acomp.join('\n'))}</textarea>
        <label class="fcl-check"><input type="checkbox" name="cliente_viaja" ${viaja ? 'checked' : ''}> O cliente também viaja</label></div>
      ${novo ? '<div class="fcl-f fcl-f--full"><span>Comprovantes de pagamento (fotos ou PDF)</span><input type="file" name="comprovantes" multiple accept="image/*,application/pdf"></div>' : ''}
      <label class="fcl-f fcl-f--full"><span>Observação</span><textarea name="observacao" rows="2">${esc(v.observacao || '')}</textarea></label>
    </div>`;
  }
  function dicaPgto(pg, status) {
    const jaNoApp = status === 'confirmado';
    if (pg === 'receber') {
      return jaNoApp
        ? 'Essa viagem já está liberada no app do cliente. Marcar “A receber” não tira ela de lá.'
        : '&#9203; Fica aguardando pagamento e <b>não aparece no app</b> do cliente até você marcar Pago ou Parcial.';
    }
    return jaNoApp ? 'Já está liberada no Fly App do cliente.' : '&#10003; Com o pagamento recebido, a viagem <b>aparece no Fly App</b> do cliente assim que salvar.';
  }
  function formClienteHTML(c) {
    const novo = !c;
    c = c || {};
    return `<form class="fcl-form" data-form="cliente" novalidate>
      <h3>${novo ? 'Novo cliente' : 'Editar dados'}</h3>
      <div class="fcl-f-grid">
        ${novo ? `<div class="fcl-f fcl-f--full fcl-f--foto"><div class="fcl-foto-prev" data-prev><span>FOTO</span></div>
          <div><button type="button" class="fcl-btn fcl-btn--sm" data-a="escolher-foto">Escolher foto do cliente</button><small style="display:block;margin-top:6px;color:var(--mut)">Opcional. Dá pra pôr depois.</small></div></div>` : ''}
        <label class="fcl-f fcl-f--full"><span>Nome completo *</span><input name="nome" value="${esc(c.nome ? nomeBonito(c.nome) : '')}" placeholder="Como está no passaporte" autocomplete="off"><small class="fcl-dup" data-dup></small></label>
        <label class="fcl-f"><span>E-mail *</span><input name="email" type="email" value="${esc(c.email || '')}" placeholder="É o que liga o cliente ao Fly App"></label>
        <label class="fcl-f"><span>WhatsApp / telefone</span><input name="telefone" inputmode="tel" value="${esc(c.telefone || '')}" placeholder="(11) 99999-9999"></label>
        <label class="fcl-f"><span>Instagram</span><input name="instagram" value="${esc(c.instagram ? '@' + igHandle(c.instagram) : '')}" placeholder="@usuario"></label>
        <label class="fcl-f"><span>Cidade</span><input name="cidade" value="${esc(c.cidade || '')}"></label>
        <label class="fcl-f fcl-f--full"><span>Observações</span><textarea name="observacoes" rows="2">${esc(c.observacoes || '')}</textarea></label>
      </div>
      ${novo ? `<div class="fcl-form__sec"><label class="fcl-check fcl-check--big"><input type="checkbox" name="com_viagem" checked> Cadastrar a compra / viagem agora</label><div data-bloco-viagem>${camposViagemHTML(null, true)}</div></div>` : ''}
      <p class="fcl-form__erro" data-erro></p>
      <div class="fcl-form__acoes"><button type="button" class="fcl-btn" data-a="dlg-fechar">Cancelar</button><button type="submit" class="fcl-btn fcl-btn--gold">${novo ? 'Salvar cliente' : 'Salvar'}</button></div>
    </form>`;
  }
  function formViagemHTML(v, confirmando) {
    return `<form class="fcl-form" data-form="viagem" data-oid="${esc((v && v.id) || '')}" novalidate>
      <h3>${confirmando ? 'Confirmar pagamento' : v ? 'Editar viagem' : 'Nova viagem'}</h3>
      ${confirmando ? '<p class="fcl-form__intro">Confira o valor e a forma de pagamento. Ao salvar, a viagem é confirmada e aparece no Fly App do cliente.</p>' : ''}
      ${camposViagemHTML(v, !v)}
      <p class="fcl-form__erro" data-erro></p>
      <div class="fcl-form__acoes"><button type="button" class="fcl-btn" data-a="dlg-fechar">Cancelar</button><button type="submit" class="fcl-btn fcl-btn--gold">Salvar viagem</button></div>
    </form>`;
  }
  // Igual ao Fly App: a volta é no último dia (embarque + dias − 1).
  function atualizarVolta(form) {
    const saida = (form.querySelector('[name="saida"]') || {}).value;
    const dias = Number((form.querySelector('[name="dias"]') || {}).value || 0);
    const alvo = form.querySelector('[data-volta]');
    if (!alvo) return;
    if (!saida || !(dias >= 2 && dias <= 61)) { alvo.textContent = ''; return; }
    const volta = addDias(saida, dias - 1);
    alvo.textContent = `Volta: ${diaSemana(volta)}, ${dataBR(volta)} · ${dias - 1} noite${dias - 1 === 1 ? '' : 's'}`;
  }
  function avisarDuplicado(form) {
    const alvo = form.querySelector('[data-dup]');
    if (!alvo) return;
    const nome = semAcento((form.querySelector('[name="nome"]') || {}).value || '').trim().replace(/\s+/g, ' ');
    if (nome.length < 5) { alvo.innerHTML = ''; return; }
    const achou = S.lista.find((c) => semAcento(c.nome).replace(/\s+/g, ' ') === nome);
    alvo.innerHTML = achou ? `Já existe um cliente com esse nome. <button type="button" data-a="perfil" data-id="${esc(achou.id)}">Abrir o perfil</button>` : '';
  }

  function lerViagem(form) {
    const val = (n) => { const el = form.querySelector(`[name="${n}"]`); return el ? el.value : ''; };
    const marcado = (n) => { const el = form.querySelector(`[name="${n}"]:checked`); return el ? el.value : ''; };
    const total = lerValor(val('total'));
    const pg = marcado('pgto') || 'pago';
    let recebido = null;
    if (pg === 'pago') recebido = total;
    else if (pg === 'receber') recebido = 0;
    else recebido = lerValor(val('valor_recebido'));
    const viajaEl = form.querySelector('[name="cliente_viaja"]');
    return {
      pacote: marcado('pacote'),
      saida: val('saida'),
      dias: Number(val('dias') || 0),
      total,
      pg,
      valor_recebido: recebido,
      forma_pagamento: val('forma_pagamento'),
      parcelas: val('parcelas') ? Number(val('parcelas')) : null,
      data_venda: val('data_venda'),
      vendedor: val('vendedor').trim(),
      base: val('base'),
      acompanhantes: val('acompanhantes').split(/\n|;/).map((s) => s.trim().replace(/\s+/g, ' ')).filter(Boolean),
      cliente_viaja: viajaEl ? viajaEl.checked : true,
      observacao: val('observacao').trim()
    };
  }
  function validarViagem(d, titular) {
    if (!d.pacote) return ERROS.pacote_inexistente;
    if (!d.saida) return ERROS.data_obrigatoria;
    if (!(Number.isInteger(d.dias) && d.dias >= 2 && d.dias <= 61)) return ERROS.duracao_invalida;
    if (d.total == null || isNaN(d.total) || d.total <= 0) return ERROS.valor_obrigatorio;
    if (d.pg === 'parcial') {
      if (d.valor_recebido == null || isNaN(d.valor_recebido)) return 'Coloque quanto já foi recebido.';
      if (d.valor_recebido > d.total) return ERROS.valor_recebido_invalido;
    }
    if (d.parcelas != null && !(d.parcelas >= 1 && d.parcelas <= 48)) return ERROS.parcelas_invalidas;
    const curto = d.acompanhantes.find((n) => n.length < 3);
    if (curto) return `Escreva o nome completo do acompanhante (“${curto}”).`;
    if (!d.cliente_viaja && !d.acompanhantes.length) return ERROS.sem_passageiros;
    if (d.acompanhantes.length + (d.cliente_viaja ? 1 : 0) > 12) return ERROS.passageiros_demais;
    const vistos = new Set(d.cliente_viaja && titular ? [semAcento(titular).replace(/\s+/g, ' ').trim()] : []);
    for (const n of d.acompanhantes) {
      const k = semAcento(n).replace(/\s+/g, ' ').trim();
      if (vistos.has(k)) return ERROS.passageiro_repetido;
      vistos.add(k);
    }
    return '';
  }
  function payloadViagem(d) {
    return {
      pacote: d.pacote, saida: d.saida, dias: d.dias, total: d.total,
      valor_recebido: d.valor_recebido, forma_pagamento: d.forma_pagamento || null,
      parcelas: d.parcelas, data_venda: d.data_venda || null, vendedor: d.vendedor || null,
      base: d.base || null, acompanhantes: d.acompanhantes, cliente_viaja: d.cliente_viaja,
      observacao: d.observacao || null
    };
  }

  async function enviarVarios(arquivos, dados) {
    let falhas = 0;
    for (let i = 0; i < arquivos.length; i++) {
      toast(`Enviando ${arquivos.length > 1 ? `${i + 1} de ${arquivos.length}` : 'arquivo'}…`);
      try { await enviarArquivo(Object.assign({ file: arquivos[i] }, dados)); } catch (e) { falhas += 1; console.warn('[FLY Clientes] envio:', e); toast(msgErro(e), true); }
    }
    return falhas;
  }

  let fotoNovoCliente = null;
  async function salvarCliente(form) {
    const erroEl = form.querySelector('[data-erro]');
    const botao = form.querySelector('[type="submit"]');
    const val = (n) => ((form.querySelector(`[name="${n}"]`) || {}).value || '').trim();
    const novo = !S.editandoCliente;
    const nome = val('nome').replace(/\s+/g, ' ');
    const email = val('email').toLowerCase();
    const tel = val('telefone');
    erroEl.textContent = '';
    if (nome.split(' ').length < 2 || nome.length < 3) { erroEl.textContent = ERROS.nome_incompleto; return; }
    if (!email) { erroEl.textContent = ERROS.email_obrigatorio; return; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) { erroEl.textContent = ERROS.email_invalido; return; }
    if (tel && digitos(tel).length < 8) { erroEl.textContent = ERROS.telefone_invalido; return; }
    let viagem = null;
    const comViagem = novo && (form.querySelector('[name="com_viagem"]') || {}).checked;
    if (comViagem) {
      viagem = lerViagem(form.querySelector('[data-bloco-viagem]'));
      const problema = validarViagem(viagem, nome);
      if (problema) { erroEl.textContent = problema; return; }
    }
    botao.disabled = true;
    botao.textContent = 'Salvando…';
    try {
      const cli = await api.rpc('eco_salvar_cliente', { p: {
        id: novo ? null : S.editandoCliente, nome, email, telefone: tel || null,
        instagram: igHandle(val('instagram')) || null, cidade: val('cidade') || null, observacoes: val('observacoes') || null
      } });
      S.perfil = cli;
      if (novo && fotoNovoCliente) {
        await enviarVarios([fotoNovoCliente], { clienteId: cli.id, tipo: 'perfil' });
      }
      if (viagem) {
        const res = await api.rpc('eco_salvar_viagem2', { p: Object.assign({ cliente_id: cli.id }, payloadViagem(viagem)) });
        const comps = [...((form.querySelector('[data-bloco-viagem] [name="comprovantes"]') || {}).files || [])];
        if (comps.length && res && res.viagem_id) await enviarVarios(comps, { clienteId: cli.id, orderId: res.viagem_id, tipo: 'comprovante' });
      }
      fecharDialogo();
      fotoNovoCliente = null;
      S.editandoCliente = null;
      toast(novo ? 'Cliente cadastrado.' : 'Dados salvos.');
      S.deTurma = null;
      await abrirPerfil(cli.id, !novo);
      carregarLista();
    } catch (e) {
      erroEl.textContent = msgErro(e);
      botao.disabled = false;
      botao.textContent = novo ? 'Salvar cliente' : 'Salvar';
    }
  }
  async function salvarViagem(form) {
    const erroEl = form.querySelector('[data-erro]');
    const botao = form.querySelector('[type="submit"]');
    const oid = form.dataset.oid || null;
    const d = lerViagem(form);
    erroEl.textContent = '';
    const problema = validarViagem(d, S.perfil && S.perfil.nome);
    if (problema) { erroEl.textContent = problema; return; }
    botao.disabled = true;
    botao.textContent = 'Salvando…';
    try {
      const res = await api.rpc('eco_salvar_viagem2', { p: Object.assign(oid ? { id: oid } : { cliente_id: S.perfil.id }, payloadViagem(d)) });
      const comps = [...((form.querySelector('[name="comprovantes"]') || {}).files || [])];
      if (!oid && comps.length && res && res.viagem_id) await enviarVarios(comps, { clienteId: S.perfil.id, orderId: res.viagem_id, tipo: 'comprovante' });
      fecharDialogo();
      toast(oid ? 'Viagem atualizada.' : 'Viagem cadastrada.');
      await abrirPerfil(S.perfil.id, true);
      carregarLista();
    } catch (e) {
      erroEl.textContent = msgErro(e);
      botao.disabled = false;
      botao.textContent = 'Salvar viagem';
    }
  }

  // ------------------------------------------------------------------
  // visualizador de fotos e comprovantes
  // ------------------------------------------------------------------
  function abrirLB(itens, idx) {
    S.lb = { itens, idx };
    renderLB();
  }
  async function renderLB() {
    const lb = S.lb;
    if (!lb || !lb.itens.length) { fecharLB(); return; }
    const a = lb.itens[lb.idx];
    const ehPdf = (a.mime || '') === 'application/pdf';
    await assinar([a.path]);
    const url = urlDe(a.path);
    lbEl.innerHTML = `
      <button class="fcl-icone fcl-lb__x" data-a="lb-fechar" aria-label="Fechar">×</button>
      ${lb.itens.length > 1 ? '<button class="fcl-icone fcl-lb__nav fcl-lb__nav--ant" data-a="lb-ant" aria-label="Anterior">‹</button><button class="fcl-icone fcl-lb__nav fcl-lb__nav--prox" data-a="lb-prox" aria-label="Próxima">›</button>' : ''}
      ${ehPdf
        ? `<div class="fcl-lb__pdf"><p style="font-size:42px;margin:0">📄</p><p>${esc(a.nome || 'Comprovante em PDF')}</p><a class="fcl-btn fcl-btn--gold" href="${esc(url)}" target="_blank" rel="noopener">Abrir PDF</a></div>`
        : `<img class="fcl-lb__img" src="${esc(url)}" alt="">`}
      <div class="fcl-lb__barra">
        ${lb.itens.length > 1 ? `<span class="fcl-lb__cont">${lb.idx + 1} / ${lb.itens.length}</span>` : ''}
        ${url ? `<a class="fcl-btn fcl-btn--sm" href="${esc(url)}" target="_blank" rel="noopener" download>Baixar</a>` : ''}
        ${a.id ? '<button class="fcl-btn fcl-btn--sm fcl-btn--perigo" data-a="lb-apagar">Apagar</button>' : ''}
      </div>`;
    lbEl.hidden = false;
  }
  function fecharLB() {
    S.lb = null;
    lbEl.hidden = true;
    lbEl.innerHTML = '';
  }
  async function apagarDoLB() {
    const lb = S.lb;
    if (!lb) return;
    const a = lb.itens[lb.idx];
    const ok = await confirmar(a.tipo === 'comprovante' ? 'Apagar este comprovante? Não dá pra desfazer.' : 'Apagar esta foto? Não dá pra desfazer.', 'Apagar', true);
    if (!ok) return;
    try {
      await api.apagar(a);
      fecharLB();
      toast('Apagado.');
      await abrirPerfil(S.perfil.id, true);
      carregarLista();
    } catch (e) { toast(msgErro(e), true); }
  }

  // ------------------------------------------------------------------
  // eventos
  // ------------------------------------------------------------------
  function acharViagem(oid) { return ((S.perfil && S.perfil.viagens) || []).find((v) => v.id === oid); }
  function itensComprovantes() {
    const lista = [];
    ((S.perfil && S.perfil.viagens) || []).forEach((v) => (v.comprovantes || []).forEach((a) => lista.push(Object.assign({ tipo: 'comprovante' }, a))));
    ((S.perfil && S.perfil.comprovantes_soltos) || []).forEach((a) => lista.push(Object.assign({ tipo: 'comprovante' }, a)));
    return lista;
  }

  async function aoClicar(e) {
    const el = e.target.closest('[data-a]');
    if (!el || !raiz.contains(el)) {
      if (e.target === camada) fecharDialogo();
      return;
    }
    const a = el.dataset.a;
    if (a !== 'ver-perfil') e.preventDefault();
    switch (a) {
      case 'fechar': fechar(); break;
      case 'recarregar': S.carregou = false; abrir(); break;
      case 'sair': {
        const ok = await confirmar('Sair da conta de equipe neste aparelho?', 'Sair');
        if (ok) { await api.sair(); S.carregou = false; S.lista = []; S.perfil = null; renderLogin(); }
        break;
      }
      case 'ir-app': fechar(); if (window.__flyCatalogo && window.__flyCatalogo.abrir) window.__flyCatalogo.abrir(); break;
      case 'pacote': S.pacote = el.dataset.v || ''; renderLista(); break;
      case 'limpar': S.q = ''; S.pacote = ''; S.fTurma = ''; renderLista(); break;
      case 'perfil':
        fecharDialogo();
        S.deTurma = el.dataset.turmaVolta ? S.turma : null;
        abrirPerfil(el.dataset.id);
        break;
      case 'voltar':
        if (S.view === 'perfil' && S.deTurma) { S.turma = S.deTurma; S.deTurma = null; renderTurma(); }
        else if (S.view === 'turma' && S.turma && S.turma._voltar) { abrirPerfil(S.turma._voltar); }
        else { S.perfil = null; S.turma = null; renderLista(); }
        break;
      case 'turma': abrirTurma(el.dataset.p, el.dataset.d); break;
      case 'novo':
        S.editandoCliente = null;
        fotoNovoCliente = null;
        abrirDialogo(formClienteHTML(null));
        break;
      case 'escolher-foto': {
        const [f] = await escolherArquivos('image/*', false);
        if (!f) break;
        fotoNovoCliente = f;
        const prev = camada.querySelector('[data-prev]');
        if (prev) {
          const reduzida = await reduzir(f, 300, 0.8);
          prev.innerHTML = reduzida ? `<img src="${URL.createObjectURL(reduzida)}" alt="">` : `<span>${esc(f.name.slice(0, 14))}</span>`;
        }
        break;
      }
      case 'editar-cliente':
        S.editandoCliente = S.perfil.id;
        abrirDialogo(formClienteHTML(S.perfil));
        break;
      case 'nova-viagem': {
        const dlg = abrirDialogo(formViagemHTML(null));
        atualizarVolta(dlg);
        break;
      }
      case 'editar-viagem': {
        const v = acharViagem(el.dataset.oid);
        if (!v) break;
        const dlg = abrirDialogo(formViagemHTML(v));
        atualizarVolta(dlg);
        break;
      }
      case 'confirmar-pgto': {
        const v = acharViagem(el.dataset.oid);
        if (!v) break;
        const dlg = abrirDialogo(formViagemHTML(Object.assign({}, v, { _pg: 'pago' }), true));
        atualizarVolta(dlg);
        const pago = dlg.querySelector('[name="pgto"][value="pago"]');
        if (pago) pago.focus();
        break;
      }
      case 'cancelar-viagem': {
        const v = acharViagem(el.dataset.oid);
        if (!v) break;
        const ok = await confirmar(`Cancelar a viagem ${pacoteDe(v.pacote).nome} de ${dataBR(v.saida)}? Ela sai do total do cliente e as datas dos passageiros ficam livres.`, 'Cancelar viagem', true);
        if (!ok) break;
        try {
          await api.rpc('eco_salvar_viagem2', { p: { id: v.id, cancelar: true } });
          toast('Viagem cancelada.');
          await abrirPerfil(S.perfil.id, true);
          carregarLista();
        } catch (err) { toast(msgErro(err), true); }
        break;
      }
      case 'dlg-fechar': fecharDialogo(); break;
      case 'foto-perfil': {
        e.stopPropagation();
        const [f] = await escolherArquivos('image/*', false);
        if (!f) break;
        const antiga = S.perfil.foto;
        const falhas = await enviarVarios([f], { clienteId: S.perfil.id, tipo: 'perfil' });
        if (!falhas && antiga && antiga.id) { try { await api.apagar(antiga); } catch (err) { } }  // a antiga fica guardada
        if (!falhas) toast('Foto atualizada.');
        await abrirPerfil(S.perfil.id, true);
        carregarLista();
        break;
      }
      case 'ver-perfil': {
        if (e.target.closest('[data-a="foto-perfil"]')) break;
        const f = S.perfil && S.perfil.foto;
        if (f) abrirLB([Object.assign({ tipo: 'perfil', mime: 'image/jpeg' }, f)], 0);
        break;
      }
      case 'add-fotos': {
        const arquivos = await escolherArquivos('image/*', true);
        if (!arquivos.length) break;
        const falhas = await enviarVarios(arquivos, { clienteId: S.perfil.id, tipo: 'dubai' });
        toast(falhas ? `${arquivos.length - falhas} de ${arquivos.length} fotos enviadas.` : (arquivos.length > 1 ? `${arquivos.length} fotos adicionadas.` : 'Foto adicionada.'), !!falhas);
        await abrirPerfil(S.perfil.id, true);
        break;
      }
      case 'ver-foto': {
        const fotos = (S.perfil.fotos || []).map((f) => Object.assign({ tipo: 'dubai', mime: 'image/jpeg' }, f));
        abrirLB(fotos, Math.max(0, fotos.findIndex((f) => f.id === el.dataset.id)));
        break;
      }
      case 'add-comp': {
        const arquivos = await escolherArquivos('image/*,application/pdf', true);
        if (!arquivos.length) break;
        const falhas = await enviarVarios(arquivos, { clienteId: S.perfil.id, orderId: el.dataset.oid, tipo: 'comprovante' });
        if (!falhas) toast(arquivos.length > 1 ? 'Comprovantes adicionados.' : 'Comprovante adicionado.');
        await abrirPerfil(S.perfil.id, true);
        break;
      }
      case 'ver-comp': {
        const lista = itensComprovantes();
        abrirLB(lista, Math.max(0, lista.findIndex((x) => x.id === el.dataset.id)));
        break;
      }
      case 'lb-fechar': fecharLB(); break;
      case 'lb-ant': if (S.lb) { S.lb.idx = (S.lb.idx - 1 + S.lb.itens.length) % S.lb.itens.length; renderLB(); } break;
      case 'lb-prox': if (S.lb) { S.lb.idx = (S.lb.idx + 1) % S.lb.itens.length; renderLB(); } break;
      case 'lb-apagar': apagarDoLB(); break;
      default: break;
    }
  }
  function aoDigitar(e) {
    const t = e.target;
    if (t.matches('[data-busca]')) { S.q = t.value; renderGrade(); return; }
    const form = t.closest('form');
    if (!form) return;
    if (t.name === 'saida' || t.name === 'dias') atualizarVolta(t.closest('[data-bloco-viagem]') || form);
    if (t.name === 'nome' && form.dataset.form === 'cliente' && !S.editandoCliente) avisarDuplicado(form);
  }
  function aoMudar(e) {
    const t = e.target;
    if (t.matches('[data-filtro="turma"]')) { S.fTurma = t.value; renderGrade(); return; }
    if (t.matches('[data-filtro="ordem"]')) { S.ordem = t.value; renderGrade(); return; }
    const form = t.closest('form');
    if (!form) return;
    if (t.name === 'pgto') {
      const bloco = t.closest('[data-bloco-viagem]') || form;
      const campoParcial = bloco.querySelector('[data-so-parcial]');
      if (campoParcial) campoParcial.hidden = t.value !== 'parcial';
      const dica = bloco.querySelector('[data-dica-pgto]');
      if (dica) dica.innerHTML = dicaPgto(t.value, dica.dataset.status);
    }
    if (t.name === 'com_viagem') {
      const bloco = form.querySelector('[data-bloco-viagem]');
      if (bloco) bloco.hidden = !t.checked;
    }
    if (t.name === 'saida') atualizarVolta(t.closest('[data-bloco-viagem]') || form);
  }
  async function aoEnviar(e) {
    const form = e.target;
    if (!form.matches('form[data-form]')) return;
    e.preventDefault();
    if (form.dataset.form === 'login') {
      const erroEl = form.querySelector('[data-erro]');
      const botao = form.querySelector('[type="submit"]');
      const email = form.email.value.trim().toLowerCase();
      const senha = form.senha.value;
      if (!email || !senha) { erroEl.textContent = 'Coloque e-mail e senha.'; return; }
      botao.disabled = true;
      botao.textContent = 'Entrando…';
      try {
        await api.entrar(email, senha);
        await carregarLista(true);
      } catch (err) {
        erroEl.textContent = msgErro(err);
        botao.disabled = false;
        botao.textContent = 'Entrar';
      }
    } else if (form.dataset.form === 'cliente') {
      salvarCliente(form);
    } else if (form.dataset.form === 'viagem') {
      salvarViagem(form);
    }
  }
  function aoTeclar(e) {
    if (!raiz || raiz.hidden) return;
    if (e.key === 'Escape') {
      e.stopImmediatePropagation();
      e.preventDefault();
      if (S.lb) { fecharLB(); return; }
      if (!camada.hidden) { fecharDialogo(); return; }
      fechar();
    } else if (S.lb && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      S.lb.idx = (S.lb.idx + (e.key === 'ArrowLeft' ? -1 : 1) + S.lb.itens.length) % S.lb.itens.length;
      renderLB();
    }
  }

  // ------------------------------------------------------------------
  // botão CLIENTES no dock de baixo
  // ------------------------------------------------------------------
  function colocarBotao() {
    if (document.getElementById('flyCliBtn')) return true;
    const dock = document.querySelector('.utility-dock');
    if (!dock) return false;
    const b = document.createElement('button');
    b.id = 'flyCliBtn';
    b.type = 'button';
    b.className = 'fly-cli-btn';
    b.title = 'Clientes';
    b.innerHTML = '<span class="cl-ico" aria-hidden="true">👥</span><span class="cl-lbl">CLIENTES</span>';
    b.addEventListener('click', abrir);
    const turmas = document.getElementById('turmasBtn');
    dock.insertBefore(b, turmas && turmas.parentElement === dock ? turmas : null);
    return true;
  }
  function iniciarBotao() {
    if (colocarBotao()) return;
    const obs = new MutationObserver(() => { if (colocarBotao()) obs.disconnect(); });
    obs.observe(document.body, { childList: true, subtree: true });
    setTimeout(() => obs.disconnect(), 20000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciarBotao);
  else iniciarBotao();

  window.__flyClientes = { abrir, fechar };
  // A aba App Fly (catálogo) usa a mesma conexão e o mesmo login.
  window.__flyCerebro = { cliente };
  window.__flyClientesOpen = abrir;
})();
