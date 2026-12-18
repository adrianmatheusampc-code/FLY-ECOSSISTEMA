// =====================================================================
// FLY · SIMULADOR DE GRUPO
// Aba "🧮 Simulador" na página dos pacotes (Produtos → Dubai Explorer).
// Escolhe um pacote (puxa a lista "Custos do Pacote") ou começa do zero,
// e muda o que quiser: pessoas na viagem, pacotes pagos, preço, mês e,
// em cada custo, o valor, por quantas pessoas ele divide (1 = por pessoa,
// 2 = quarto duplo, 4 = carro, "grupo" = um só para a turma toda) e
// quanto vocês realmente pagam. Em "Ganhos extras" entra o que foi vendido
// a mais na viagem (ex.: aluguel de Lamborghini): soma na receita, e o
// custo dele, se tiver, soma no custo. Mostra receita, custo, economia,
// lucro, lucro por pacote, margem, com quantos pacotes empata e como fica
// com turmas de outros tamanhos.
// O rascunho e as simulações salvas ficam no próprio pacote
// (D.simulador), junto dos outros dados do painel. Nada aqui muda a lista
// de custos do pacote.
// =====================================================================
(function () {
  'use strict';
  if (window.__flySimulador) return;

  const MESES = [['01', 'Janeiro'], ['02', 'Fevereiro'], ['03', 'Março'], ['04', 'Abril'], ['05', 'Maio'], ['06', 'Junho'],
    ['07', 'Julho'], ['08', 'Agosto'], ['09', 'Setembro'], ['10', 'Outubro'], ['11', 'Novembro'], ['12', 'Dezembro']];
  const TAMANHOS = [4, 6, 8, 10, 12, 16, 18, 20, 24, 30];
  const BRANCO = '__branco';

  // ------------------------------------------------------------------
  // números e textos
  // ------------------------------------------------------------------
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function num(v) {
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    let s = String(v == null ? '' : v).replace(/[^0-9,.-]/g, '');
    if (!s) return 0;
    if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    const n = parseFloat(s);
    return isFinite(n) ? n : 0;
  }
  const inteiro = (v) => Math.max(0, Math.floor(num(v)) || 0);
  const dinheiro = (v) => (v < -0.5 ? '−' : '') + 'R$ ' + Math.round(Math.abs(Number(v) || 0)).toLocaleString('pt-BR');
  const campoNum = (v) => (v === '' || v == null) ? '' : (Number(v) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  const pct = (v) => (isFinite(v) ? (v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%' : '—');
  const copia = (o) => JSON.parse(JSON.stringify(o));
  const novoId = () => 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const plural = (n, um, varios) => n + ' ' + (n === 1 ? um : varios);
  const sinal = (v) => (v < -0.5 ? 'neg' : v > 0.5 ? 'pos' : '');

  // ------------------------------------------------------------------
  // cálculo
  // ------------------------------------------------------------------
  // div: 1 = por pessoa; N = uma unidade a cada N pessoas (quarto 2, carro 4,
  // van 16); 'grupo' = uma só para a turma toda.
  function unidades(div, pessoas) {
    if (pessoas <= 0) return 0;
    if (div === 'grupo') return 1;
    const n = Math.max(1, Math.floor(Number(div) || 1));
    return Math.ceil(pessoas / n);
  }
  function temVariacao(c) {
    return !!(c && c.mensal && Object.keys(c.mensal).some((k) => c.mensal[k] !== '' && c.mensal[k] != null && Number(c.mensal[k]) > 0));
  }
  function valorNoMes(c, mes) {
    if (mes && c.mensal && c.mensal[mes] !== undefined && c.mensal[mes] !== null && c.mensal[mes] !== '') {
      const v = Number(c.mensal[mes]);
      if (!isNaN(v) && v >= 0) return v;
    }
    return Number(c.valor) || 0;
  }
  function calcular(sim, pessoasOutro, pagosOutro) {
    const pessoas = Math.max(0, Math.floor(pessoasOutro != null ? pessoasOutro : sim.pessoas) || 0);
    const pagos = Math.max(0, Math.floor(pagosOutro != null ? pagosOutro : sim.pagos) || 0);
    const preco = Math.max(0, Number(sim.preco) || 0);
    let orcado = 0, real = 0, temReal = false;
    const linhas = (sim.itens || []).map((c) => {
      const u = unidades(c.div, pessoas);
      const v = valorNoMes(c, sim.mes);
      const r = (c.real === '' || c.real == null) ? null : Math.max(0, Number(c.real) || 0);
      if (r != null) temReal = true;
      const total = u * v;
      const totalReal = u * (r == null ? v : r);
      orcado += total;
      real += totalReal;
      return { u, v, r, total, totalReal, porPessoa: pessoas ? total / pessoas : 0, economia: total - totalReal };
    });
    // ganhos extras: o que foi vendido a mais (entra na receita; o custo, se tiver, no custo)
    let receitaExtras = 0, custoExtras = 0;
    const ganhos = (sim.extras || []).map((x) => {
      const q = Math.max(0, Math.floor(Number(x.qtd)) || 0);
      const v = Math.max(0, Number(x.valor) || 0);
      const cu = (x.custo === '' || x.custo == null) ? null : Math.max(0, Number(x.custo) || 0);
      const total = q * v, custo = q * (cu || 0);
      receitaExtras += total;
      custoExtras += custo;
      return { q, total, custo, temCusto: cu != null, lucro: total - custo };
    });
    const receitaPacotes = pagos * preco;
    const receita = receitaPacotes + receitaExtras;
    const custoTotal = real + custoExtras;
    const lucro = receita - custoTotal;
    const falta = custoTotal - receitaExtras;
    return {
      pessoas, pagos, cortesias: Math.max(0, pessoas - pagos), preco, linhas, temReal,
      orcado, real, economia: orcado - real,
      ganhos, receitaPacotes, receitaExtras, custoExtras, custoTotal, receita,
      lucroPrevisto: receita - orcado - custoExtras, lucro,
      lucroPorPacote: pagos ? lucro / pagos : 0,
      custoPorPessoa: pessoas ? real / pessoas : 0,
      margem: receita ? lucro / receita : NaN,
      empate: preco > 0 ? (falta <= 0 ? 0 : Math.ceil(falta / preco - 1e-9)) : null
    };
  }

  // ------------------------------------------------------------------
  // simulações
  // ------------------------------------------------------------------
  function itensDoPacote(D) {
    const cp = (D && D.produto && D.produto.custosPacote) || {};
    return (Array.isArray(cp.items) ? cp.items : []).map((c) => {
      const it = { nome: String(c.nome || ''), valor: Number(c.valor) || 0, div: Math.max(1, parseInt(c.divPor, 10) || 1), real: '', obs: String(c.moedaOriginal || '') };
      if (temVariacao(c)) it.mensal = copia(c.mensal);
      return it;
    });
  }
  function precoSugerido(D, pessoas) {
    const pr = (D && D.produto && D.produto.precos) || {};
    const pax = pr.pax || {}, nomes = pr.labels || {};
    const base = { solo: 1, duo: 2, grupo: 6 };
    const tiers = ['solo', 'duo', 'grupo']
      .map((k) => ({ preco: Number(pr[k]) || 0, pax: Math.max(1, Number(pax[k]) || base[k]), nome: nomes[k] || k }))
      .filter((t) => t.preco > 0)
      .sort((a, b) => a.pax - b.pax);
    if (!tiers.length) return null;
    let t = tiers[0];
    tiers.forEach((x) => { if (x.pax <= pessoas) t = x; });
    return t;
  }
  function itemVazio() { return { nome: '', valor: 0, div: 1, real: '', obs: '' }; }
  function extraVazio() { return { nome: '', valor: 0, qtd: 1, custo: '' }; }
  function normalizar(s) {
    s = s && typeof s === 'object' ? s : {};
    const pessoas = Math.max(0, Math.floor(Number(s.pessoas)) || 0);
    return {
      id: s.id || novoId(),
      nome: String(s.nome || ''),
      origem: s.origem && typeof s.origem === 'object' ? { tipo: s.origem.tipo === 'pacote' ? 'pacote' : 'branco', id: String(s.origem.id || ''), nome: String(s.origem.nome || '') } : { tipo: 'branco', id: '', nome: 'Personalizado' },
      pessoas,
      pagos: Math.max(0, Math.floor(Number(s.pagos)) || 0),
      preco: Math.max(0, Number(s.preco) || 0),
      mes: /^(0[1-9]|1[0-2])$/.test(String(s.mes || '')) ? String(s.mes) : '',
      itens: (Array.isArray(s.itens) ? s.itens : []).map((c) => {
        const it = {
          nome: String((c && c.nome) || ''),
          valor: Math.max(0, Number(c && c.valor) || 0),
          div: c && c.div === 'grupo' ? 'grupo' : Math.max(1, Math.floor(Number(c && c.div)) || 1),
          real: (c && c.real !== '' && c.real != null) ? Math.max(0, Number(c.real) || 0) : '',
          obs: String((c && c.obs) || '')
        };
        if (c && temVariacao(c)) it.mensal = copia(c.mensal);
        return it;
      }),
      extras: (Array.isArray(s.extras) ? s.extras : []).map((x) => ({
        nome: String((x && x.nome) || ''),
        valor: Math.max(0, Number(x && x.valor) || 0),
        qtd: (x && x.qtd !== '' && x.qtd != null) ? Math.max(0, Math.floor(Number(x.qtd)) || 0) : 1,
        custo: (x && x.custo !== '' && x.custo != null) ? Math.max(0, Number(x.custo) || 0) : ''
      })),
      salvoEm: s.salvoEm || ''
    };
  }

  // ------------------------------------------------------------------
  // montagem: uma por vez que a aba abre (o painel é trocado pelas outras abas)
  // ------------------------------------------------------------------
  function montar(painel, ctx) {
    if (!painel || !ctx || !ctx.D) return;
    const D = ctx.D;
    if (!D.simulador || typeof D.simulador !== 'object') D.simulador = {};
    if (!Array.isArray(D.simulador.salvas)) D.simulador.salvas = [];
    const st = { painel, ctx, D, raiz: null, sim: null, timer: 0, statusTimer: 0, excluir: null, pagosJunto: true, lista: [], cacheD: {} };
    st.sim = D.simulador.rascunho ? normalizar(D.simulador.rascunho) : simNova(st);
    st.pagosJunto = st.sim.pagos === st.sim.pessoas;
    const raiz = document.createElement('div');
    raiz.className = 'fsim';
    painel.innerHTML = '';
    painel.appendChild(raiz);
    st.raiz = raiz;
    raiz.addEventListener('input', (e) => aoDigitar(st, e));
    raiz.addEventListener('change', (e) => aoMudar(st, e));
    raiz.addEventListener('click', (e) => aoClicar(st, e));
    raiz.addEventListener('focusout', (e) => aoSair(st, e));
    desenhar(st);
  }

  function pacotes(st) {
    let lista = [];
    try { lista = (st.ctx.pacotes && st.ctx.pacotes()) || []; } catch (e) { lista = []; }
    lista = lista.filter((p) => p && p.item);
    if (st.ctx.item && !lista.some((p) => p.item === st.ctx.item)) {
      lista.unshift({ id: st.ctx.item.id, name: st.ctx.item.name, item: st.ctx.item, yearKey: '' });
    }
    const nomes = {};
    lista.forEach((p) => { const k = String(p.name || '').toUpperCase(); nomes[k] = (nomes[k] || 0) + 1; });
    return lista.map((p) => ({
      id: String(p.id || ''),
      nome: String(p.name || 'Pacote'),
      rotulo: String(p.name || 'Pacote') + (nomes[String(p.name || '').toUpperCase()] > 1 && p.yearKey ? ' · ' + p.yearKey : '') + (p.item === st.ctx.item ? ' (este)' : ''),
      item: p.item
    }));
  }
  function dadosDe(st, p) {
    if (!p || p.item === st.ctx.item) return st.D;
    if (st.cacheD[p.id] !== undefined) return st.cacheD[p.id];
    let Dp = null;
    try { Dp = st.ctx.carregar ? st.ctx.carregar(p.item) : null; } catch (e) { Dp = null; }
    st.cacheD[p.id] = Dp;
    return Dp;
  }
  function simNova(st) {
    const atual = pacotes(st).find((p) => p.item === st.ctx.item) || null;
    const D = st.D;
    const pessoas = Math.max(1, Math.floor(Number(D.produto && D.produto.custosPacote && D.produto.custosPacote.turmaGrupo)) || 6);
    const t = precoSugerido(D, pessoas);
    return normalizar({
      id: novoId(),
      origem: atual ? { tipo: 'pacote', id: atual.id, nome: atual.nome } : { tipo: 'branco', nome: 'Personalizado' },
      pessoas, pagos: pessoas, preco: t ? t.preco : 0, mes: '',
      itens: atual ? itensDoPacote(D) : [itemVazio()]
    });
  }

  // ------------------------------------------------------------------
  // desenho
  // ------------------------------------------------------------------
  function desenhar(st) {
    const s = st.sim;
    const lista = st.lista = pacotes(st);
    const escolhido = s.origem.tipo === 'pacote' && lista.some((p) => p.id === s.origem.id) ? s.origem.id : BRANCO;
    const mostrarMes = s.itens.some(temVariacao);
    st.raiz.innerHTML = `
      <div class="dbx-panel-head fsim-cab">
        <h2><span class="ico">🧮</span>SIMULADOR DE GRUPO</h2>
        <div class="fsim-cab__acoes">
          <span class="fsim-status" data-status aria-live="polite"></span>
          <button type="button" class="dbx-btn" data-a="nova" title="Começa de novo com os custos do pacote">Nova simulação</button>
          <button type="button" class="dbx-btn fsim-btn-ouro" data-a="salvar">💾 Salvar simulação</button>
        </div>
      </div>
      <p class="fsim-intro">Escolha o pacote, diga quantas pessoas vão e quantas pagaram, e mexa nos custos à vontade. Nada aqui muda a lista de custos do pacote.</p>

      <div class="dbx-block fsim-cfg">
        <label class="fsim-f fsim-f--largo"><span>Pacote</span>
          <select data-campo="pacote">
            ${lista.map((p) => `<option value="${esc(p.id)}" ${p.id === escolhido ? 'selected' : ''}>${esc(p.rotulo)}</option>`).join('')}
            <option value="${BRANCO}" ${escolhido === BRANCO ? 'selected' : ''}>✏️ Personalizado (começar do zero)</option>
          </select>
          <small>Trocar o pacote recarrega a lista de custos.</small>
        </label>
        <div class="fsim-f"><span>Pessoas na viagem</span>
          <div class="fsim-passo">
            <button type="button" data-a="menos" data-alvo="pessoas" aria-label="Menos uma pessoa">−</button>
            <input data-campo="pessoas" inputmode="numeric" value="${s.pessoas}" aria-label="Pessoas na viagem">
            <button type="button" data-a="mais" data-alvo="pessoas" aria-label="Mais uma pessoa">+</button>
          </div>
          <small>Todo mundo que viaja, inclusive cortesias.</small>
        </div>
        <div class="fsim-f"><span>Pacotes pagos</span>
          <div class="fsim-passo">
            <button type="button" data-a="menos" data-alvo="pagos" aria-label="Menos um pacote pago">−</button>
            <input data-campo="pagos" inputmode="numeric" value="${s.pagos}" aria-label="Pacotes pagos">
            <button type="button" data-a="mais" data-alvo="pagos" aria-label="Mais um pacote pago">+</button>
          </div>
          <small data-dica="pagos"></small>
        </div>
        <label class="fsim-f"><span>Preço de cada pacote (R$)</span>
          <input data-campo="preco" inputmode="decimal" value="${campoNum(s.preco)}" placeholder="ex.: 19.999">
          <small data-dica="preco"></small>
        </label>
        ${mostrarMes ? `<label class="fsim-f"><span>Mês da viagem</span>
          <select data-campo="mes">
            <option value="">Valor base</option>
            ${MESES.map(([k, n]) => `<option value="${k}" ${s.mes === k ? 'selected' : ''}>${n}</option>`).join('')}
          </select>
          <small>Usa o valor do mês nos custos que mudam por mês.</small>
        </label>` : ''}
        <label class="fsim-f fsim-f--largo"><span>Nome da simulação</span>
          <input data-campo="nome" value="${esc(s.nome)}" placeholder="ex.: Turma de fevereiro · 18 pessoas" maxlength="80">
        </label>
      </div>

      <div class="fsim-resumo" data-resumo></div>
      <p class="fsim-linha" data-linha></p>

      <div class="dbx-block">
        <div class="dbx-block-head">
          <h3>💵 Ganhos extras</h3>
          <div class="dbx-block-actions"><button type="button" class="dbx-mini-btn" data-a="add-ext">+ Adicionar ganho</button></div>
        </div>
        <p class="fsim-dica">O que vocês venderam a mais na viagem, como aluguel de Lamborghini, passeio extra ou upgrade de quarto: entra na receita. <b>Custo</b> (opcional) é quanto vocês pagam por cada um: entra no custo, para o lucro sair certo.</p>
        ${s.extras.length ? `<div class="fsim-tab" role="table" aria-label="Ganhos extras">
          <div class="fsim-lin fsim-lin--ext fsim-lin--cab" role="row">
            <span role="columnheader">Item</span><span role="columnheader">Valor (R$)</span><span role="columnheader">Qtd</span>
            <span role="columnheader" class="fsim-num">Total</span><span role="columnheader">Custo (R$)</span><span role="columnheader" class="fsim-num">Lucro</span><span></span>
          </div>
          ${s.extras.map((x, j) => linhaExtHtml(x, j)).join('')}
          <div class="fsim-lin fsim-lin--ext fsim-lin--tot" role="row" data-totext></div>
        </div>` : '<p class="fsim-vazio fsim-vazio--curto">Nenhum ganho extra ainda. Vendeu algo a mais na viagem? Clique em “+ Adicionar ganho”.</p>'}
      </div>

      <div class="dbx-block">
        <div class="dbx-block-head">
          <h3>💰 Custos da viagem</h3>
          <div class="dbx-block-actions"><button type="button" class="dbx-mini-btn" data-a="add">+ Adicionar custo</button></div>
        </div>
        <p class="fsim-dica"><b>Divide por</b> é quantas pessoas usam a mesma unidade: 1 = por pessoa, 2 = quarto duplo, 4 = carro, 16 = van. <b>grupo</b> = um só para a turma toda. <b>Custo real</b> (opcional) é quanto vocês realmente pagam por unidade: a diferença para o valor vira economia.</p>
        <div class="fsim-tab" role="table" aria-label="Custos da viagem">
          <div class="fsim-lin fsim-lin--cab" role="row">
            <span role="columnheader">Item</span><span role="columnheader">Valor (R$)</span><span role="columnheader">Divide por</span>
            <span role="columnheader" class="fsim-num">Qtd</span><span role="columnheader" class="fsim-num">Total</span><span role="columnheader" class="fsim-num">Por pessoa</span>
            <span role="columnheader">Custo real (R$)</span><span role="columnheader" class="fsim-num">Economia</span><span></span>
          </div>
          ${s.itens.map((c, i) => linhaHtml(st, c, i)).join('')}
          ${s.itens.length ? '' : '<div class="fsim-vazio">Nenhum custo ainda. Clique em “+ Adicionar custo”.</div>'}
          <div class="fsim-lin fsim-lin--tot" role="row" data-totais></div>
        </div>
      </div>

      <div class="dbx-block">
        <div class="dbx-block-head"><h3>👥 E se a turma tiver outro tamanho?</h3></div>
        <p class="fsim-dica" data-dica="tamanhos"></p>
        <div class="fsim-tam" data-tamanhos></div>
      </div>

      <div class="dbx-block">
        <div class="dbx-block-head"><h3>📁 Simulações salvas</h3></div>
        <div data-salvas></div>
      </div>`;
    atualizar(st);
    desenharSalvas(st);
  }

  function linhaHtml(st, c, i) {
    const grupo = c.div === 'grupo';
    const s = st.sim;
    const varMes = temVariacao(c);
    const noMes = varMes && s.mes && c.mensal[s.mes] !== undefined && c.mensal[s.mes] !== '' && c.mensal[s.mes] != null;
    const mesNome = s.mes ? (MESES.find((m) => m[0] === s.mes) || ['', ''])[1] : '';
    return `<div class="fsim-lin" role="row" data-i="${i}">
      <span class="fsim-c fsim-c--nome" data-rot="Item"><input data-c="nome" value="${esc(c.nome)}" placeholder="Nome do custo" aria-label="Nome do custo">${c.obs ? `<small class="fsim-obs">${esc(c.obs)}</small>` : ''}${varMes ? `<small class="fsim-obs">📅 ${noMes ? 'em ' + esc(mesNome) + ': ' + dinheiro(valorNoMes(c, s.mes)) : 'muda por mês'}</small>` : ''}</span>
      <span class="fsim-c" data-rot="Valor (R$)"><input data-c="valor" inputmode="decimal" value="${campoNum(c.valor)}" aria-label="Valor"></span>
      <span class="fsim-c fsim-c--div" data-rot="Divide por"><input data-c="div" inputmode="numeric" value="${grupo ? s.pessoas : c.div}" class="${grupo ? 'is-grupo' : ''}" aria-label="Divide por quantas pessoas"><button type="button" class="fsim-chip ${grupo ? 'on' : ''}" data-a="grupo" title="Um só para a turma toda">grupo</button></span>
      <span class="fsim-c fsim-num" data-rot="Qtd" data-qtd></span>
      <span class="fsim-c fsim-num" data-rot="Total" data-total></span>
      <span class="fsim-c fsim-num" data-rot="Por pessoa" data-pp></span>
      <span class="fsim-c" data-rot="Custo real (R$)"><input data-c="real" inputmode="decimal" value="${campoNum(c.real)}" placeholder="—" aria-label="Custo real por unidade"></span>
      <span class="fsim-c fsim-num" data-rot="Economia" data-eco></span>
      <span class="fsim-c fsim-c--x"><button type="button" class="fsim-x" data-a="del" title="Tirar este custo" aria-label="Tirar este custo">×</button></span>
    </div>`;
  }

  function linhaExtHtml(x, j) {
    return `<div class="fsim-lin fsim-lin--ext" role="row" data-e="${j}">
      <span class="fsim-c fsim-c--nome" data-rot="Item"><input data-x="nome" value="${esc(x.nome)}" placeholder="ex.: Lamborghini (1 dia)" aria-label="O que foi vendido"></span>
      <span class="fsim-c" data-rot="Valor (R$)" data-ext="valor"><input data-x="valor" inputmode="decimal" value="${x.valor ? campoNum(x.valor) : ''}" placeholder="0" aria-label="Valor de cada um"></span>
      <span class="fsim-c" data-rot="Qtd" data-ext="qtd"><input data-x="qtd" inputmode="numeric" value="${x.qtd}" aria-label="Quantidade"></span>
      <span class="fsim-c fsim-num" data-rot="Total" data-ext="total" data-etotal></span>
      <span class="fsim-c" data-rot="Custo (R$)" data-ext="custo"><input data-x="custo" inputmode="decimal" value="${campoNum(x.custo)}" placeholder="—" aria-label="Custo de cada um"></span>
      <span class="fsim-c fsim-num" data-rot="Lucro" data-ext="lucro" data-elucro></span>
      <span class="fsim-c fsim-c--x"><button type="button" class="fsim-x" data-a="del-ext" title="Tirar este ganho" aria-label="Tirar este ganho">×</button></span>
    </div>`;
  }

  function textoQtd(c, u, pessoas) {
    if (!pessoas) return 'Sem pessoas na viagem';
    if (c.div === 'grupo') return 'Um só para a turma toda';
    const n = Math.max(1, Math.floor(Number(c.div)) || 1);
    if (n === 1) return plural(u, 'pessoa', 'pessoas') + ' × valor';
    const sobra = pessoas % n;
    return pessoas + ' pessoas ÷ ' + n + ' = ' + plural(u, 'unidade', 'unidades') + (sobra ? ' (a última com ' + plural(sobra, 'pessoa', 'pessoas') + ')' : '');
  }

  function atualizar(st) {
    const s = st.sim, r = calcular(s), R = st.raiz;
    const q = (sel) => R.querySelector(sel);
    // linhas
    R.querySelectorAll('.fsim-lin[data-i]').forEach((el) => {
      const i = Number(el.dataset.i), l = r.linhas[i], c = s.itens[i];
      if (!l || !c) return;
      const qtd = el.querySelector('[data-qtd]');
      qtd.textContent = l.u + '×';
      qtd.title = textoQtd(c, l.u, r.pessoas);
      el.querySelector('[data-total]').textContent = dinheiro(l.total);
      el.querySelector('[data-pp]').textContent = r.pessoas ? dinheiro(l.porPessoa) : '—';
      const eco = el.querySelector('[data-eco]');
      eco.textContent = l.r == null ? '—' : dinheiro(l.economia);
      eco.className = 'fsim-c fsim-num ' + (l.r == null ? 'fsim-apagado' : sinal(l.economia));
      const div = el.querySelector('[data-c="div"]');
      if (c.div === 'grupo' && document.activeElement !== div) div.value = r.pessoas;
    });
    R.querySelectorAll('.fsim-lin[data-e]').forEach((el) => {
      const g = r.ganhos[Number(el.dataset.e)];
      if (!g) return;
      el.querySelector('[data-etotal]').textContent = dinheiro(g.total);
      const lu = el.querySelector('[data-elucro]');
      lu.textContent = dinheiro(g.lucro);
      lu.className = 'fsim-c fsim-num ' + sinal(g.lucro);
    });
    const totExt = q('[data-totext]');
    if (totExt) {
      totExt.innerHTML = `<span class="fsim-c">Total</span><span></span><span></span>
        <span class="fsim-c fsim-num" data-rot="Receita extra">${dinheiro(r.receitaExtras)}</span>
        <span class="fsim-c fsim-num" data-rot="Custo">${r.custoExtras ? dinheiro(r.custoExtras) : '—'}</span>
        <span class="fsim-c fsim-num ${sinal(r.receitaExtras - r.custoExtras)}" data-rot="Lucro">${dinheiro(r.receitaExtras - r.custoExtras)}</span><span></span>`;
    }
    const tot = q('[data-totais]');
    if (tot) {
      tot.innerHTML = `<span class="fsim-c">Total</span><span></span><span></span><span></span>
        <span class="fsim-c fsim-num" data-rot="Total">${dinheiro(r.orcado)}</span>
        <span class="fsim-c fsim-num" data-rot="Por pessoa">${r.pessoas ? dinheiro(r.orcado / r.pessoas) : '—'}</span>
        <span class="fsim-c fsim-num" data-rot="Custo real">${r.temReal ? dinheiro(r.real) : '—'}</span>
        <span class="fsim-c fsim-num ${r.temReal ? sinal(r.economia) : 'fsim-apagado'}" data-rot="Economia">${r.temReal ? dinheiro(r.economia) : '—'}</span><span></span>`;
    }
    // resumo
    const card = (rot, val, sub, cls) => `<div class="fsim-card ${cls || ''}"><div class="fsim-card__rot">${rot}</div><div class="fsim-card__val">${val}</div>${sub ? `<div class="fsim-card__sub">${sub}</div>` : ''}</div>`;
    q('[data-resumo]').innerHTML = [
      card('Receita', dinheiro(r.receita), r.receitaExtras ? 'pacotes ' + dinheiro(r.receitaPacotes) + ' + extras ' + dinheiro(r.receitaExtras) : r.pagos + ' × ' + dinheiro(r.preco)),
      card(r.custoExtras ? 'Custo total' : 'Custo da viagem', dinheiro(r.custoTotal), r.custoExtras ? 'viagem ' + dinheiro(r.real) + ' + extras ' + dinheiro(r.custoExtras) : r.temReal ? 'orçado ' + dinheiro(r.orcado) : 'pelo valor de cada custo'),
      card('Economia', r.temReal ? dinheiro(r.economia) : '—', r.temReal ? 'orçado − custo real' : 'preencha o custo real', r.temReal ? sinal(r.economia) : 'fsim-apagado'),
      card('Lucro', dinheiro(r.lucro), r.temReal && Math.abs(r.economia) > 0.5 ? 'sem a economia: ' + dinheiro(r.lucroPrevisto) : '', 'fsim-card--forte ' + sinal(r.lucro)),
      card('Lucro por pacote pago', r.pagos ? dinheiro(r.lucroPorPacote) : '—', r.pagos ? plural(r.pagos, 'pacote pago', 'pacotes pagos') : 'nenhum pacote pago', sinal(r.lucroPorPacote)),
      card('Margem', pct(r.margem), 'do que entrou', isFinite(r.margem) ? (r.margem < 0 ? 'neg' : r.margem < 0.2 ? 'warn' : 'pos') : 'fsim-apagado')
    ].join('');
    // linha de baixo
    const partes = [];
    partes.push('Custo por pessoa: <b>' + (r.pessoas ? dinheiro(r.custoPorPessoa) : '—') + '</b>');
    if (r.empate != null) {
      if (r.empate <= 0) partes.push(r.custoTotal > 0.5 && r.receitaExtras > 0 ? 'Os ganhos extras já cobrem o custo' : 'A viagem não tem custo');
      else if (r.empate > r.pessoas) partes.push('<span class="neg">Nem com todos pagando cobre o custo: precisaria de ' + plural(r.empate, 'pacote pago', 'pacotes pagos') + '</span>');
      else partes.push('Empata com <b>' + plural(r.empate, 'pacote pago', 'pacotes pagos') + '</b>');
    } else partes.push('Coloque o preço do pacote para ver com quantos pacotes pagos empata');
    if (r.cortesias) partes.push('Cortesias custam <b>' + dinheiro(r.custoPorPessoa * r.cortesias) + '</b>');
    q('[data-linha]').innerHTML = partes.join(' · ');
    // dicas dos campos
    const dPagos = q('[data-dica="pagos"]');
    if (dPagos) dPagos.textContent = r.pagos > r.pessoas ? 'Mais pacotes pagos do que pessoas na viagem.' : r.cortesias ? plural(r.cortesias, 'cortesia', 'cortesias') + ' (viaja sem pagar)' : 'Todo mundo pagou.';
    const dPreco = q('[data-dica="preco"]');
    if (dPreco) {
      const pac = st.lista.find((p) => s.origem.tipo === 'pacote' && p.id === s.origem.id);
      const Dp = pac ? dadosDe(st, pac) : null;
      const t = Dp ? precoSugerido(Dp, r.pessoas) : null;
      dPreco.innerHTML = t ? 'No pacote: ' + esc(t.nome) + ' (' + plural(t.pax, 'pessoa', 'pessoas') + ') ' + dinheiro(t.preco) + (Math.abs(t.preco - r.preco) > 0.5 ? ` <button type="button" class="fsim-link" data-a="usar-preco" data-v="${t.preco}">usar</button>` : '') : 'Preço por pessoa que paga.';
    }
    // tamanhos
    const dTam = q('[data-dica="tamanhos"]');
    if (dTam) dTam.innerHTML = 'Mesmo preço e mesmos custos' + (r.cortesias ? ', com ' + plural(r.cortesias, 'cortesia', 'cortesias') : ', todo mundo pagando') + (r.ganhos.length ? ', e os mesmos ganhos extras' : '') + '. Custos divididos por grupo pesam menos quando a turma cresce.';
    const tams = TAMANHOS.slice();
    if (r.pessoas && tams.indexOf(r.pessoas) < 0) tams.push(r.pessoas);
    tams.sort((a, b) => a - b);
    const tam = q('[data-tamanhos]');
    if (tam) {
      tam.innerHTML = `<div class="fsim-tlin fsim-tlin--cab"><span>Pessoas</span><span>Pagantes</span><span class="fsim-num">Custo por pessoa</span><span class="fsim-num">Lucro</span><span class="fsim-num">Por pacote</span></div>` +
        tams.map((n) => {
          const pg = Math.max(0, n - r.cortesias);
          const x = calcular(s, n, pg);
          return `<div class="fsim-tlin ${n === r.pessoas ? 'is-atual' : ''}"><span>${n}${n === r.pessoas ? ' <small>agora</small>' : ''}</span><span>${pg}</span><span class="fsim-num">${dinheiro(x.custoPorPessoa)}</span><span class="fsim-num ${sinal(x.lucro)}">${r.preco ? dinheiro(x.lucro) : '—'}</span><span class="fsim-num ${sinal(x.lucroPorPacote)}">${r.preco && pg ? dinheiro(x.lucroPorPacote) : '—'}</span></div>`;
        }).join('');
    }
  }

  function desenharSalvas(st) {
    const box = st.raiz.querySelector('[data-salvas]');
    if (!box) return;
    const arr = st.D.simulador.salvas.slice().sort((a, b) => String(b.salvoEm || '').localeCompare(String(a.salvoEm || '')));
    if (!arr.length) {
      box.innerHTML = '<p class="fsim-vazio">Nenhuma simulação salva ainda. Monte a turma e clique em “💾 Salvar simulação”.</p>';
      return;
    }
    box.innerHTML = arr.map((x) => {
      const sx = normalizar(x), r = calcular(sx);
      const quando = sx.salvoEm ? new Date(sx.salvoEm).toLocaleDateString('pt-BR') : '';
      return `<div class="fsim-salva ${sx.id === st.sim.id ? 'is-aberta' : ''}">
        <div class="fsim-salva__info"><b>${esc(sx.nome || 'Sem nome')}</b><small>${esc(sx.origem.tipo === 'pacote' ? sx.origem.nome : 'Personalizado')} · ${plural(sx.pessoas, 'pessoa', 'pessoas')} · ${plural(sx.pagos, 'pago', 'pagos')}${sx.extras.length ? ' · ' + plural(sx.extras.length, 'ganho extra', 'ganhos extras') : ''}${quando ? ' · ' + quando : ''}${sx.id === st.sim.id ? ' · aberta agora' : ''}</small></div>
        <span class="fsim-salva__lucro ${sinal(r.lucro)}">${sx.preco ? 'lucro ' + dinheiro(r.lucro) : 'sem preço'}</span>
        <span class="fsim-salva__acoes">
          <button type="button" class="dbx-mini-btn" data-a="abrir" data-id="${esc(sx.id)}">Abrir</button>
          <button type="button" class="dbx-mini-btn ${st.excluir === sx.id ? 'fsim-perigo' : ''}" data-a="excluir" data-id="${esc(sx.id)}">${st.excluir === sx.id ? 'Confirmar exclusão' : 'Excluir'}</button>
        </span>
      </div>`;
    }).join('');
  }

  // ------------------------------------------------------------------
  // guardar
  // ------------------------------------------------------------------
  function guardarRascunho(st) {
    clearTimeout(st.timer);
    st.timer = setTimeout(() => {
      st.D.simulador.rascunho = copia(st.sim);
      try { st.ctx.salvar && st.ctx.salvar(); } catch (e) { console.warn('[Simulador] não salvou:', e); }
    }, 700);
  }
  function status(st, txt) {
    const el = st.raiz.querySelector('[data-status]');
    if (!el) return;
    el.textContent = txt;
    clearTimeout(st.statusTimer);
    st.statusTimer = setTimeout(() => { el.textContent = ''; }, 3500);
  }
  function salvarSimulacao(st) {
    const s = st.sim;
    if (!s.nome.trim()) {
      s.nome = (s.origem.tipo === 'pacote' ? s.origem.nome : 'Personalizado') + ' · ' + plural(s.pessoas, 'pessoa', 'pessoas') + ' · ' + new Date().toLocaleDateString('pt-BR');
      const campo = st.raiz.querySelector('[data-campo="nome"]');
      if (campo) campo.value = s.nome;
    }
    s.salvoEm = new Date().toISOString();
    const arr = st.D.simulador.salvas;
    const i = arr.findIndex((x) => x && x.id === s.id);
    if (i >= 0) arr[i] = copia(s); else arr.push(copia(s));
    st.D.simulador.rascunho = copia(s);
    clearTimeout(st.timer);
    try { st.ctx.salvar && st.ctx.salvar(); } catch (e) { console.warn('[Simulador] não salvou:', e); }
    st.excluir = null;
    desenharSalvas(st);
    status(st, i >= 0 ? 'Simulação atualizada ✓' : 'Simulação salva ✓');
  }

  // ------------------------------------------------------------------
  // eventos
  // ------------------------------------------------------------------
  function mudouPessoas(st, n) {
    const s = st.sim;
    s.pessoas = Math.max(0, Math.min(999, n));
    if (st.pagosJunto) {
      s.pagos = s.pessoas;
      const pg = st.raiz.querySelector('[data-campo="pagos"]');
      if (pg) pg.value = s.pagos;
    }
  }
  function aoDigitar(st, e) {
    const el = e.target, s = st.sim;
    const campo = el.dataset.campo;
    if (campo === 'pessoas') mudouPessoas(st, inteiro(el.value));
    else if (campo === 'pagos') { s.pagos = Math.min(999, inteiro(el.value)); st.pagosJunto = s.pagos === s.pessoas; }
    else if (campo === 'preco') s.preco = Math.max(0, num(el.value));
    else if (campo === 'nome') { s.nome = el.value.slice(0, 80); guardarRascunho(st); return; }
    else if (el.dataset.c) {
      const lin = el.closest('[data-i]');
      const c = lin && s.itens[Number(lin.dataset.i)];
      if (!c) return;
      if (el.dataset.c === 'nome') { c.nome = el.value; guardarRascunho(st); return; }
      if (el.dataset.c === 'valor') c.valor = Math.max(0, num(el.value));
      else if (el.dataset.c === 'real') c.real = el.value.trim() === '' ? '' : Math.max(0, num(el.value));
      else if (el.dataset.c === 'div') {
        if (el.value.trim() === '') return;
        c.div = Math.max(1, Math.min(999, inteiro(el.value) || 1));
        el.classList.remove('is-grupo');
        const chip = lin.querySelector('[data-a="grupo"]');
        if (chip) chip.classList.remove('on');
      }
    } else if (el.dataset.x) {
      const lin = el.closest('[data-e]');
      const x = lin && s.extras[Number(lin.dataset.e)];
      if (!x) return;
      if (el.dataset.x === 'nome') { x.nome = el.value; guardarRascunho(st); return; }
      if (el.dataset.x === 'valor') x.valor = Math.max(0, num(el.value));
      else if (el.dataset.x === 'qtd') { if (el.value.trim() === '') return; x.qtd = Math.min(999, inteiro(el.value)); }
      else if (el.dataset.x === 'custo') x.custo = el.value.trim() === '' ? '' : Math.max(0, num(el.value));
    } else return;
    atualizar(st);
    guardarRascunho(st);
  }
  function aoMudar(st, e) {
    const el = e.target, s = st.sim;
    if (el.dataset.campo === 'pacote') {
      if (el.value === BRANCO) {
        s.origem = { tipo: 'branco', id: '', nome: 'Personalizado' };
        s.itens = [itemVazio()];
        s.mes = '';
        desenhar(st);
        const primeiro = st.raiz.querySelector('.fsim-lin[data-i="0"] [data-c="nome"]');
        if (primeiro) primeiro.focus();
      } else {
        const p = st.lista.find((x) => x.id === el.value);
        const Dp = dadosDe(st, p);
        s.origem = { tipo: 'pacote', id: p ? p.id : '', nome: p ? p.nome : '' };
        s.itens = itensDoPacote(Dp);
        const t = precoSugerido(Dp, s.pessoas);
        if (t) s.preco = t.preco;
        if (!s.itens.some(temVariacao)) s.mes = '';
        desenhar(st);
        status(st, s.itens.length ? 'Custos de ' + s.origem.nome + ' carregados' : 'Esse pacote ainda não tem custos cadastrados');
      }
      guardarRascunho(st);
    } else if (el.dataset.campo === 'mes') {
      s.mes = el.value;
      desenhar(st);
      guardarRascunho(st);
    }
  }
  function aoSair(st, e) {
    const el = e.target, s = st.sim;
    if (el.dataset.campo === 'pessoas') el.value = s.pessoas;
    else if (el.dataset.campo === 'pagos') el.value = s.pagos;
    else if (el.dataset.campo === 'preco') el.value = campoNum(s.preco);
    else if (el.dataset.c) {
      const lin = el.closest('[data-i]');
      const c = lin && s.itens[Number(lin.dataset.i)];
      if (!c) return;
      if (el.dataset.c === 'valor') el.value = campoNum(c.valor);
      else if (el.dataset.c === 'real') el.value = campoNum(c.real);
      else if (el.dataset.c === 'div') el.value = c.div === 'grupo' ? s.pessoas : c.div;
    } else if (el.dataset.x) {
      const lin = el.closest('[data-e]');
      const x = lin && s.extras[Number(lin.dataset.e)];
      if (!x) return;
      if (el.dataset.x === 'valor') el.value = x.valor ? campoNum(x.valor) : '';
      else if (el.dataset.x === 'qtd') el.value = x.qtd;
      else if (el.dataset.x === 'custo') el.value = campoNum(x.custo);
    }
  }
  function aoClicar(st, e) {
    const el = e.target.closest('[data-a]');
    if (!el || !st.raiz.contains(el)) return;
    const s = st.sim, a = el.dataset.a;
    if (a === 'mais' || a === 'menos') {
      const d = a === 'mais' ? 1 : -1;
      if (el.dataset.alvo === 'pessoas') {
        mudouPessoas(st, s.pessoas + d);
        const inp = st.raiz.querySelector('[data-campo="pessoas"]');
        if (inp) inp.value = s.pessoas;
      } else {
        s.pagos = Math.max(0, Math.min(999, s.pagos + d));
        st.pagosJunto = s.pagos === s.pessoas;
        const inp = st.raiz.querySelector('[data-campo="pagos"]');
        if (inp) inp.value = s.pagos;
      }
      atualizar(st);
      guardarRascunho(st);
    } else if (a === 'grupo') {
      const lin = el.closest('[data-i]');
      const c = lin && s.itens[Number(lin.dataset.i)];
      if (!c) return;
      const inp = lin.querySelector('[data-c="div"]');
      if (c.div === 'grupo') {
        c.div = Math.max(1, s.pessoas || 1);
        el.classList.remove('on');
        if (inp) { inp.classList.remove('is-grupo'); inp.value = c.div; }
      } else {
        c.div = 'grupo';
        el.classList.add('on');
        if (inp) { inp.classList.add('is-grupo'); inp.value = s.pessoas; }
      }
      atualizar(st);
      guardarRascunho(st);
    } else if (a === 'add') {
      s.itens.push(itemVazio());
      desenhar(st);
      const novo = st.raiz.querySelector('.fsim-lin[data-i="' + (s.itens.length - 1) + '"] [data-c="nome"]');
      if (novo) novo.focus();
      guardarRascunho(st);
    } else if (a === 'del') {
      const lin = el.closest('[data-i]');
      if (!lin) return;
      s.itens.splice(Number(lin.dataset.i), 1);
      desenhar(st);
      guardarRascunho(st);
    } else if (a === 'add-ext') {
      s.extras.push(extraVazio());
      desenhar(st);
      const novoG = st.raiz.querySelector('.fsim-lin[data-e="' + (s.extras.length - 1) + '"] [data-x="nome"]');
      if (novoG) novoG.focus();
      guardarRascunho(st);
    } else if (a === 'del-ext') {
      const lin = el.closest('[data-e]');
      if (!lin) return;
      s.extras.splice(Number(lin.dataset.e), 1);
      desenhar(st);
      guardarRascunho(st);
    } else if (a === 'usar-preco') {
      s.preco = Math.max(0, Number(el.dataset.v) || 0);
      const inp = st.raiz.querySelector('[data-campo="preco"]');
      if (inp) inp.value = campoNum(s.preco);
      atualizar(st);
      guardarRascunho(st);
    } else if (a === 'nova') {
      st.sim = simNova(st);
      st.pagosJunto = true;
      st.excluir = null;
      desenhar(st);
      guardarRascunho(st);
      status(st, 'Nova simulação');
    } else if (a === 'salvar') {
      salvarSimulacao(st);
    } else if (a === 'abrir') {
      const x = st.D.simulador.salvas.find((v) => v && v.id === el.dataset.id);
      if (!x) return;
      st.sim = normalizar(copia(x));
      st.pagosJunto = st.sim.pagos === st.sim.pessoas;
      st.excluir = null;
      desenhar(st);
      guardarRascunho(st);
      status(st, 'Simulação aberta');
      const topo = st.raiz.querySelector('.fsim-cab');
      if (topo && topo.scrollIntoView) topo.scrollIntoView({ block: 'start', behavior: 'smooth' });
    } else if (a === 'excluir') {
      const id = el.dataset.id;
      if (st.excluir !== id) { st.excluir = id; desenharSalvas(st); return; }
      const arr = st.D.simulador.salvas;
      const i = arr.findIndex((v) => v && v.id === id);
      if (i >= 0) arr.splice(i, 1);
      st.excluir = null;
      try { st.ctx.salvar && st.ctx.salvar(); } catch (e2) { }
      desenharSalvas(st);
      status(st, 'Simulação excluída');
    }
  }

  window.__flySimulador = { montar, calcular, normalizar };
})();
