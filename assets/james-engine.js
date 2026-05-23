/* =====================================================================
   JAMES ENGINE — FASE 2 + 3
   Orquestrador central: comando → intent → entidades → plano → execução

   window.__jamesEngine = {
     process(command)    → Promise<EngineResult | null>
     confirm()           → Promise<EngineResult>  (executa op pendente)
     cancel()            → cancela op pendente
     correct(updates)    → corrige entidades da op pendente
     onStep(fn)          → subscreve atualizações de steps; retorna unsub()
     getContext()        → contexto operacional atual
     getHistory(n)       → últimos N logs do James
     hasPendingOp()      → boolean
     normalizeProduct(s) → string
     extractEntities(text, parsed) → objeto de entidades
   }

   EngineResult.type:
     'confirmation_request' — pede confirmação antes de executar
     'needs_info'           — falta dado obrigatório, pergunta ao usuário
     'executed'             — executado com sucesso (steps[])
     'cancelled'            — usuário cancelou
   ===================================================================== */
(function jamesEngineBoot() {
  'use strict';

  /* ---------------------------------------------------------------
     UTILS
  --------------------------------------------------------------- */
  function readJSON(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback; }
    catch (e) { return fallback; }
  }
  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (e) { return false; }
  }
  function uuid() {
    return 'jop_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }
  function getMode() { return localStorage.getItem('fly_data_mode') || 'demo'; }
  function modeKey(base) { return `${base}_${getMode()}`; }
  function dispatchUpdate(detail) {
    window.dispatchEvent(new CustomEvent('fly:data-update', { detail }));
  }

  /* ---------------------------------------------------------------
     NORMALIZADOR DE PRODUTOS
     Aliases incluem variações faladas (voz transcreve em lowercase, sem acentos)
  --------------------------------------------------------------- */
  const PRODUCT_ALIASES = {
    // Dubai Explorer (pacote de entrada)
    'dubai explorer': 'Dubai Explorer',
    'dubai explorar': 'Dubai Explorer',
    'dubai explore':  'Dubai Explorer',
    'explorer':       'Dubai Explorer',
    'pacote de entrada': 'Dubai Explorer',
    'pacote basico':  'Dubai Explorer',
    'pacote inicial': 'Dubai Explorer',
    'entrada':        'Dubai Explorer',

    // Dubai GTA (grand tour)
    'dubai gta':      'Dubai GTA',
    'gta dubai':      'Dubai GTA',
    'gta':            'Dubai GTA',
    'grand tour':     'Dubai GTA',
    'grand tour dubai': 'Dubai GTA',
    'gtá':            'Dubai GTA',

    // Dubai in Love (lua de mel / casais)
    'dubai in love':  'Dubai in Love',
    'in love':        'Dubai in Love',
    'dubai love':     'Dubai in Love',
    'lua de mel':     'Dubai in Love',
    'pacote casal':   'Dubai in Love',
    'pacote romantico': 'Dubai in Love',

    // Billionaire (experiência VIP)
    'dubai billionaire': 'Billionaire',
    'dubai bilionario':  'Billionaire',
    'billionaire':    'Billionaire',
    'bilionario':     'Billionaire',
    'experiencia bilionario': 'Billionaire',
    'billionaire experience': 'Billionaire',
    'pacote vip':     'Billionaire',
    'vip dubai':      'Billionaire',
    'experience':     'Billionaire',

    // Outros produtos
    'fly cup':        'Fly Cup',
    'copa fly':       'Fly Cup',
    'cup':            'Fly Cup',
    'plano war':      'Plano WAR',
    'war':            'Plano WAR',
    'plano de guerra': 'Plano WAR',
  };

  function normalizeText(s) {
    return String(s || '').toLowerCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[?!,.;:]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  // Capitaliza primeira letra de cada palavra (para nomes vindos de transcrição de voz)
  function titleCase(s) {
    if (!s) return s;
    return String(s).trim().toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
      .map(w => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }

  function normalizeProduct(raw) {
    if (!raw) return null;
    const n = normalizeText(raw);
    if (PRODUCT_ALIASES[n]) return PRODUCT_ALIASES[n];
    for (const [alias, canonical] of Object.entries(PRODUCT_ALIASES)) {
      if (n.includes(alias) || (alias.length > 4 && alias.includes(n))) return canonical;
    }
    return raw.replace(/\b\w/g, c => c.toUpperCase());
  }

  /* ---------------------------------------------------------------
     EXTRATORES DE ENTIDADES
     IMPORTANTE: a transcrição de voz vem em lowercase sem acentos.
     Todos os matchers operam case-insensitive e usam normalizeText().
  --------------------------------------------------------------- */
  function extractValue(text) {
    const t = normalizeText(text);

    // "20 mil", "vinte mil" (textual ainda não suportado, foco em numérico)
    const milMatch = t.match(/(\d+(?:[.,]\d+)?)\s*mil/);
    if (milMatch) return parseFloat(milMatch[1].replace(',', '.')) * 1000;

    // "20k"
    const kMatch = t.match(/(\d+(?:[.,]\d+)?)\s*k\b/);
    if (kMatch) return parseFloat(kMatch[1].replace(',', '.')) * 1000;

    // "R$ 20.000" ou "R$ 200,50" ou "R$ 20"
    const rMatch = t.match(/r\$\s*(\d[\d.,]*)/);
    if (rMatch) {
      const cleaned = rMatch[1].replace(/\.(?=\d{3})/g, '').replace(',', '.');
      return parseFloat(cleaned) || 0;
    }

    // Valor com contexto: "de 200", "valor 200", "por 500", "no valor de 1500"
    const ctxMatch = t.match(/\b(?:de|por|valor|preco|custo|sinal)\s+(?:r\$\s*)?(\d+(?:[.,]\d+)?)/);
    if (ctxMatch) {
      const cleaned = ctxMatch[1].replace(/\.(?=\d{3})/g, '').replace(',', '.');
      const n = parseFloat(cleaned) || 0;
      if (n >= 10) return n; // evita números pequenos demais (ex: data "2 dias")
    }

    // Números grandes (>= 1000) sem prefixo
    const numMatch = t.match(/\b(\d{4,}|\d+(?:\.\d{3})+)\b/);
    if (numMatch) return parseFloat(numMatch[1].replace(/\./g, '')) || 0;

    return null;
  }

  function extractPaymentMethod(text) {
    const t = normalizeText(text);
    if (/\bpix\b/.test(t)) return 'PIX';
    if (/\bcartao\b|\bcredito\b|\bdebito\b/.test(t)) return 'Cartão';
    if (/\bboleto\b/.test(t)) return 'Boleto';
    if (/\bdinheiro\b|\bespecie\b/.test(t)) return 'Dinheiro';
    if (/\btransferencia\b|\bted\b|\bdoc\b|\btransfer\b/.test(t)) return 'Transferência';
    return null;
  }

  function extractLeadSource(text) {
    const t = normalizeText(text);
    if (/instagram|insta\b/.test(t)) return 'Instagram';
    if (/tiktok|tik[\s-]?tok/.test(t)) return 'TikTok';
    if (/indicacao|indicado|referencia|amigo/.test(t)) return 'Indicação';
    if (/\bsite\b|\bgoogle\b/.test(t)) return 'Site';
    if (/whatsapp|wpp|\bzap\b/.test(t)) return 'WhatsApp';
    if (/youtube|\byt\b/.test(t)) return 'YouTube';
    if (/facebook|\bface\b/.test(t)) return 'Facebook';
    return null;
  }

  // Stop words: palavras que NÃO são nomes de pessoas mesmo capturadas pelas regex
  const NAME_STOP_WORDS_LIST = [
    // Comandos / verbos
    'james','registra','cria','cadastra','adiciona','coloca','muda','atualiza','seta','move',
    'abre','abra','abrir','leva','mostra','mostrar','vai','ver','consulta','consultar',
    'lembra','lembrar','agenda','marca','quero','preciso',
    // Verbos de venda (NÃO podem ser nomes)
    'comprou','compro','comprar','fechou','fechar','pagou','pagar','adquiriu','adquirir',
    'levou','levar','tirou','tirar','vendeu','vendi','vender','vendemos','recebeu','recebi','recebemos',
    'transferiu','transferir','depositou','depositar',
    // Pronomes / conectivos
    'chefe','sim','nao','ok','certo','isso','aqui','ali','la',
    'um','uma','uns','umas','o','a','os','as','de','do','da','dos','das','no','na','nos','nas',
    'para','pra','pro','com','por','em','sem','sobre','que','tem','foi','sao','seu','sua','meu','minha',
    // Entidades não-pessoais
    'cliente','venda','pacote','produto','tarefa','reuniao','contrato','documento',
    'valor','preco','custo','sinal','meta','origem','estagio','status','pipeline','funil','ranking',
    'entrada','saida','despesa','receita','lucro','caixa','saldo','faturamento','financeiro','cofre','aey',
    'relatorio','resumo','report','dashboard','cockpit','expansoes','crm','war','plano',
    'dia','semana','mes','ano','mesmo','passado','proximo','agora','hoje','amanha','ontem','depois',
    // Produtos / negocio
    'dubai','fly','cup','copa','billionaire','bilionario','explorer','gta','grand','tour','love','vip','experience',
    'trafego','pago','marketing','onboarding','contrato','proposta','ligar','enviar','mandar',
    'grupo','individual','casal','familia','sozinho','romantico',
    // Pagamentos / origens
    'instagram','insta','tiktok','whatsapp','wpp','zap','facebook','face','youtube','yt','site','google',
    'pix','cartao','credito','debito','boleto','dinheiro','especie','transferencia','ted','doc','transfer',
    // Frações de tempo
    'segundo','minuto','hora','manha','tarde','noite','final','semana',
  ];
  const NAME_STOP_WORDS = new Set(NAME_STOP_WORDS_LIST);

  function isValidName(candidate) {
    if (!candidate) return false;
    const words = candidate.trim().split(/\s+/);
    if (!words.length) return false;
    const first = normalizeText(words[0]);
    if (!first || first.length < 2) return false;
    if (NAME_STOP_WORDS.has(first)) return false;
    // Nome não pode ter mais de 3 palavras (Adrian Silva Junior é o limite)
    if (words.length > 3) return false;
    // Filtra qualquer palavra que seja stop-word
    for (const w of words) {
      if (NAME_STOP_WORDS.has(normalizeText(w))) return false;
    }
    return true;
  }

  // Captura UMA palavra após uma marca. Permite até 1 sobrenome se ambas válidas.
  function pickName(raw) {
    if (!raw) return null;
    // Primeiro: limpa conectivos no início ("o adrian", "a maria")
    let cleaned = raw.trim().replace(/^(o|a|os|as|um|uma|de|do|da|para|pra|pro)\s+/i, '').trim();
    if (!cleaned) return null;
    const words = cleaned.split(/\s+/);
    // Pega no máximo 2 palavras (nome + sobrenome) e descarta no primeiro stop-word
    const accepted = [];
    for (const w of words) {
      if (NAME_STOP_WORDS.has(normalizeText(w))) break;
      if (w.length < 2) break;
      accepted.push(w);
      if (accepted.length >= 2) break;
    }
    if (!accepted.length) return null;
    const candidate = accepted.join(' ');
    return isValidName(candidate) ? titleCase(candidate) : null;
  }

  function extractClientName(text) {
    const t = String(text || '');
    // Aceita lowercase (voz) e Capitalized (texto manual). Patterns ordenados por especificidade.
    const patterns = [
      // "o cliente chamado Adrian Silva" / "cliente adrian"
      /(?:o\s+)?cliente\s+(?:chamado\s+)?([a-zà-úA-ZÀ-Ú]{2,}(?:\s+[a-zà-úA-ZÀ-Ú]{2,})?)\b/i,
      // "Adrian comprou X" / "lucas fechou" — capitura a palavra ANTES do verbo
      /\b([a-zà-úA-ZÀ-Ú]{2,}(?:\s+[a-zà-úA-ZÀ-Ú]{2,})?)\s+(?:comprou|compro|fechou|pagou|adquiriu|levou|tirou)\b/i,
      // "vendi X para Adrian" — captura palavra após "para/pro/pra"
      /(?:para|pro|pra)\s+(?:o\s+|a\s+)?([a-zà-úA-ZÀ-Ú]{2,}(?:\s+[a-zà-úA-ZÀ-Ú]{2,})?)/i,
      // "cadastra cliente Adrian"
      /(?:cria|cadastra|registra|adiciona)\s+(?:o\s+|a\s+)?cliente\s+(?:chamado\s+)?([a-zà-úA-ZÀ-Ú]{2,}(?:\s+[a-zà-úA-ZÀ-Ú]{2,})?)\b/i,
      // "coloca Adrian como..."
      /(?:coloca|atualiza|muda|move|seta)\s+(?:o\s+|a\s+)?([a-zà-úA-ZÀ-Ú]{2,}(?:\s+[a-zà-úA-ZÀ-Ú]{2,})?)\s+(?:como|para|no|em)/i,
      // "ligar pro/para João" — captura SÓ a palavra logo após
      /\b(?:liga|ligar|chama|chamar|fala|falar)\s+(?:com\s+)?(?:o\s+|a\s+|pro\s+|pra\s+|para\s+)?([a-zà-úA-ZÀ-Ú]{2,}(?:\s+[a-zà-úA-ZÀ-Ú]{2,})?)\b/i,
    ];
    for (const re of patterns) {
      const m = t.match(re);
      if (!m) continue;
      const name = pickName(m[1]);
      if (name) return name;
    }
    return null;
  }

  function extractProduct(text) {
    const tn = normalizeText(text);

    // 1) Busca por aliases — aliases ambíguos exigem contexto de produto
    const AMBIGUOUS_ALIASES = new Set(['entrada','war','gta','cup','vip','experience','love']);
    const aliases = Object.keys(PRODUCT_ALIASES).sort((a, b) => b.length - a.length);

    for (const alias of aliases) {
      // ORDEM CORRETA: primeiro escapa metachars regex, DEPOIS substitui espaços por \s+
      // (se invertido, o \\ de \\s+ é re-escapado virando \\\\s\\+)
      const escaped = alias
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\s+/g, '\\s+');

      if (AMBIGUOUS_ALIASES.has(alias)) {
        // Contexto: trigger + opcional artigo/quantificador + alias
        // Ex: "vendeu um gta", "comprou o war", "abre fly cup", "pacote vip"
        const re = new RegExp(
          `\\b(?:dubai|pacote|produto|comprou|fechou|vendeu|vendi|adquiriu|abre|abra|abrir|ver|venda\\s+de|fly)\\s+(?:um\\s+|uma\\s+|o\\s+|a\\s+|de\\s+)?${escaped}\\b`,
          'i'
        );
        if (re.test(tn)) return PRODUCT_ALIASES[alias];
      } else {
        // Aliases não-ambíguos batem por boundary
        const re = new RegExp(`\\b${escaped}\\b`, 'i');
        if (re.test(tn)) return PRODUCT_ALIASES[alias];
      }
    }

    return null;
  }

  function extractPackageType(text) {
    const t = normalizeText(text);
    if (/\bgrupo\b/.test(t)) return 'Grupo';
    if (/\bindividual\b|\bsozinho\b/.test(t)) return 'Individual';
    if (/\bcasal\b/.test(t)) return 'Casal';
    if (/\bfamilia\b/.test(t)) return 'Família';
    return null;
  }

  function extractDate(text) {
    const t = normalizeText(text);
    const today = new Date();
    if (/\bhoje\b/.test(t)) return today.toISOString().slice(0, 10);
    if (/\bamanha\b/.test(t)) {
      const d = new Date(today); d.setDate(d.getDate() + 1);
      return d.toISOString().slice(0, 10);
    }
    const dmMatch = t.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
    if (dmMatch) {
      const y = dmMatch[3] ? (dmMatch[3].length === 2 ? '20' + dmMatch[3] : dmMatch[3]) : today.getFullYear();
      return `${y}-${String(dmMatch[2]).padStart(2, '0')}-${String(dmMatch[1]).padStart(2, '0')}`;
    }
    return null;
  }

  function extractPeriod(text) {
    const t = normalizeText(text);
    if (/\bdia\b|\bhoje\b/.test(t)) return 'today';
    if (/\bsemana\b/.test(t)) return 'week';
    if (/\bano\b|\banual\b/.test(t)) return 'year';
    return 'month'; // padrão
  }

  function extractEntities(text, parsed) {
    const entities = {};
    const client = extractClientName(text);
    if (client) entities.client_name = client;
    const product = extractProduct(text);
    if (product) entities.product_name = product;
    const value = extractValue(text);
    if (value) entities.sale_value = value;
    const payment = extractPaymentMethod(text);
    if (payment) entities.payment_method = payment;
    const source = extractLeadSource(text);
    if (source) entities.lead_source = source;
    const pkg = extractPackageType(text);
    if (pkg) entities.package_type = pkg;
    const date = extractDate(text);
    if (date) entities.date = date;
    const period = extractPeriod(text);
    if (period) entities.period = period;
    // Para queries de Connection Registry: nome do painel referenciado
    // ("o que vendedores afeta?" → panel_name='sellers')
    if (parsed && (parsed.type === 'connection' || parsed.subtype?.startsWith?.('query_panel'))) {
      const panel = extractPanelName(text);
      if (panel) entities.panel_name = panel;
    }
    // Para metas: nome da meta ou escopo referenciado
    if (parsed && parsed.type === 'metas') {
      // Tenta capturar nome da meta após "meta de [X]" ou "meta [X]"
      const m = String(text || '').match(/\bmeta(?:\s+de)?\s+([a-zà-úA-ZÀ-Ú\s]{3,30}?)(?=\s+(?:pra|para|em|de\s+\d|$|,|\.))/i);
      if (m) entities.meta_name = m[1].trim();
    }
    // ── Atrações: extrai nome, categoria, cidade, valores AED/R$, fornecedor ──
    if (parsed && parsed.type === 'atracao') {
      const txt = String(text || '');
      const norm = txt.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

      // Nome — captura texto após "atração" (até vírgula, "com", "custo", "preço", "fornecedor" ou fim)
      const nomeRe = /(?:atra[cç][ãa]o|attra[cç][ãa]o)\s+(?:chamad[ao]\s+)?[""“]?(.+?)[""”]?\s*(?:,|$|\bcom\b|\bcusto\b|\bpre[cç]o\b|\bfornecedor\b|\bstatus\b|\bcategoria\b|\bcidade\b|\bde\s+(?:custo|pre[cç]o)|por\s+\d)/i;
      const nm = txt.match(nomeRe);
      if (nm) entities.atr_nome = titleCase(nm[1].replace(/\s+/g, ' ').trim());
      // Fallback: nome no fim da frase
      if (!entities.atr_nome) {
        const nm2 = txt.match(/(?:atra[cç][ãa]o|attra[cç][ãa]o)\s+[""“]?([^,.""”\n]{2,40})[""”]?\s*$/i);
        if (nm2) entities.atr_nome = titleCase(nm2[1].trim());
      }

      // Categoria
      const CATS = ['aquático','deserto','aventura','esporte','parque','luxo','família','casal','noturno','gratuito'];
      const catM = norm.match(/\b(aquat|deser|avent|esport|parqu|lux|famil|casal|noturn|gratuit)\w*/);
      if (catM) { const c = CATS.find(x => x.normalize('NFD').replace(/[̀-ͯ]/g,'').startsWith(catM[1])); if (c) entities.atr_categoria = titleCase(c); }

      // Cidade
      const cidM = txt.match(/(?:em\s+|cidade\s+|de\s+)?(Dubai|Abu\s*Dhabi|Sharjah)/i);
      if (cidM) entities.atr_cidade = titleCase(cidM[1].replace(/\s+/g,' '));

      // Valores AED — "custo 200 AED", "vende a 500 AED", "mercado 300 AED"
      const cAed = txt.match(/custo\s+(?:(?:B2B|fly)\s+)?(?:de\s+)?(\d[\d.,]*)\s*AED/i);
      if (cAed) entities.atr_custoB2BAed = parseFloat(cAed[1].replace(',','.'));
      const vAed = txt.match(/(?:vend[ae]|pre[cç]o(?:\s+de\s+venda)?)\s+(?:de\s+|a\s+|por\s+)?(\d[\d.,]*)\s*AED/i);
      if (vAed) entities.atr_precoVendaAed = parseFloat(vAed[1].replace(',','.'));
      const mAed = txt.match(/(?:mercado|B2C)\s+(?:de\s+)?(\d[\d.,]*)\s*AED/i);
      if (mAed) entities.atr_precoMercadoAed = parseFloat(mAed[1].replace(',','.'));

      // Valores R$ — "custo R$300", "vende a R$1.200"
      const cBrl = txt.match(/custo\s+(?:de\s+)?R?\$\s*(\d[\d.,]*)/i);
      if (cBrl) entities.atr_custoB2B = parseFloat(cBrl[1].replace(/\./g,'').replace(',','.'));
      const vBrl = txt.match(/(?:vend[ae]|pre[cç]o)\s+(?:de\s+|a\s+|por\s+)?R?\$\s*(\d[\d.,]*)/i);
      if (vBrl) entities.atr_precoVenda = parseFloat(vBrl[1].replace(/\./g,'').replace(',','.'));

      // Fallback: dois valores AED genéricos → custo + venda
      if (!entities.atr_custoB2BAed && !entities.atr_precoVendaAed) {
        const gens = [...txt.matchAll(/(\d[\d.,]*)\s*AED/gi)];
        if (gens.length >= 2) {
          entities.atr_custoB2BAed = parseFloat(gens[0][1].replace(',','.'));
          entities.atr_precoVendaAed = parseFloat(gens[1][1].replace(',','.'));
        } else if (gens.length === 1) {
          entities.atr_precoVendaAed = parseFloat(gens[0][1].replace(',','.'));
        }
      }

      // Fornecedor
      const fornM = txt.match(/fornecedor\s+(?:[eé]\s+|:?\s*)?[""]?(.+?)[""]?\s*(?:,|$)/i);
      if (fornM) entities.atr_fornecedor = fornM[1].trim();

      // Status
      const stM = txt.match(/status\s+(?:para\s+|pra\s+)?[""]?(ativa|pausada|negociacao|preco-pendente|fornecedor-pendente|midia-pendente|contrato-pendente|alta-demanda|margem-baixa|premium|problema|arquivada)[""]?/i);
      if (stM) entities.atr_status = stM[1].toLowerCase();

      // Pacote (pra vincular)
      const pacM = txt.match(/(?:no\s+|ao\s+|do\s+|pacote\s+)(Dubai\s+\w+|Fly\s+\w+|Maldivas|Customizado)/i);
      if (pacM) entities.atr_pacote = titleCase(pacM[1]);

      // Valor genérico (pra editar preço: "muda o custo do buggy pra 500 AED")
      if (!entities.atr_custoB2BAed && !entities.atr_precoVendaAed) {
        const valM = txt.match(/(?:pra|para|por)\s+(\d[\d.,]*)\s*(?:AED)?/i);
        if (valM) {
          const v = parseFloat(valM[1].replace(',','.'));
          if (/custo/i.test(txt)) entities.atr_custoB2BAed = v;
          else entities.atr_precoVendaAed = v;
        }
      }
    }

    // ── Hospedagem: extrai nome do hotel, cidade, categoria, valores ──
    if (parsed && parsed.type === 'hotel') {
      const txt = String(text || '');
      const norm = txt.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

      // Nome — captura texto após "hotel/pousada/resort"
      const nomeRe = /(?:hotel|h[oó]tel|pousada|resort|hostel)\s+(?:chamad[ao]\s+)?["""]?(.+?)["""]?\s*(?:,|$|\bcom\b|\bcusto\b|\bpre[cç]o\b|\bdi[áa]ria\b|\bstatus\b|\bcategoria\b|\bcidade\b|\bno\s+pacote\b)/i;
      const nm = txt.match(nomeRe);
      if (nm) entities.hotel_nome = nm[1].replace(/\s+/g, ' ').trim();
      // Fallback: nome no fim
      if (!entities.hotel_nome) {
        const nm2 = txt.match(/(?:hotel|h[oó]tel|pousada|resort|hostel)\s+["""]?([^,."""\n]{2,40})["""]?\s*$/i);
        if (nm2) entities.hotel_nome = nm2[1].trim();
      }

      // Cidade
      const cidM = txt.match(/(?:em\s+|cidade\s+|de\s+)?(Dubai|Abu\s*Dhabi|Sharjah|S[ãa]o\s+Paulo|Rio(?:\s+de\s+Janeiro)?|Miami|Maldivas|Paris)/i);
      if (cidM) entities.hotel_cidade = cidM[1].replace(/\s+/g,' ').trim();

      // Categoria/estrelas
      const estM = txt.match(/(\d)\s*(?:estrelas?|stars?)/i);
      if (estM) entities.hotel_estrelas = parseInt(estM[1]);
      const catM = norm.match(/\b(luxo|econom|standard|premium|boutique|resort)\w*/);
      if (catM) entities.hotel_categoria = catM[1];

      // Diária B2B — "diária b2b 300 AED" / "custo b2b R$500"
      const db2b = txt.match(/(?:di[áa]ria|custo)\s+(?:b2b|fly)\s+(?:de\s+)?(?:R?\$\s*)?(\d[\d.,]*)\s*(?:AED|R\$|reais)?/i);
      if (db2b) entities.hotel_diaria_b2b = parseFloat(db2b[1].replace(/\./g,'').replace(',','.'));

      // Diária pública
      const dpub = txt.match(/(?:di[áa]ria|pre[cç]o)\s+(?:p[úu]blic[ao]|venda)\s+(?:de\s+)?(?:R?\$\s*)?(\d[\d.,]*)\s*(?:AED|R\$|reais)?/i);
      if (dpub) entities.hotel_diaria_pub = parseFloat(dpub[1].replace(/\./g,'').replace(',','.'));

      // Fallback: valor genérico como diária
      if (!entities.hotel_diaria_b2b && !entities.hotel_diaria_pub) {
        const valM = txt.match(/(?:pra|para|por|de)\s+(?:R?\$\s*)?(\d[\d.,]*)\s*(?:AED|R\$|reais|por\s+noite)?/i);
        if (valM) entities.hotel_diaria_b2b = parseFloat(valM[1].replace(/\./g,'').replace(',','.'));
      }

      // Campo a editar
      const campoM = txt.match(/(?:muda|atualiza|altera|seta|define)\s+(?:o\s+|a\s+)?(\w[\w\s]*?)\s+(?:d[aoe]\s+|d[aoe]s?\s+)?(?:hotel|pousada|resort)/i);
      if (campoM) entities.hotel_campo = campoM[1].trim().toLowerCase();

      // Valor para edição
      const valorM = txt.match(/(?:pra|para|por)\s+["""]?(.+?)["""]?\s*$/i);
      if (valorM && !entities.hotel_nome) entities.hotel_valor = valorM[1].trim();

      // Hóspede (pra reserva)
      const hospM = txt.match(/(?:para|pra|do|da|hospede)\s+(?:o\s+|a\s+)?([A-ZÀ-Ú][a-zà-ú]+(?:\s+[A-ZÀ-Ú][a-zà-ú]+)*)/);
      if (hospM) entities.hotel_hospede = hospM[1].trim();
    }

    // ── Comunidade: extrai nome, tipo, categoria, seguidores, nível, cidade ──
    if (parsed && parsed.type === 'comunidade') {
      const txt = String(text || '');
      const norm = txt.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

      // Tipo — detecta o tipo de perfil pelo keyword
      const tipoMap = {artista:'pessoa',atleta:'pessoa',influenciador:'pessoa',empresario:'pessoa',comunicador:'pessoa',celebridade:'pessoa',investidor:'pessoa',jogador:'pessoa','cliente vip':'pessoa',marca:'marca',fornecedor:'fornecedor',fotografo:'fornecedor',filmmaker:'fornecedor',buffet:'fornecedor',instituicao:'instituicao',federacao:'instituicao',governo:'instituicao',hotel:'local',restaurante:'local','beach club':'local',arena:'local',ct:'local',clube:'local'};
      const catMap = {artista:'Artista',atleta:'Atleta',influenciador:'Influenciador',empresario:'Empresario',comunicador:'Comunicador',celebridade:'Celebridade',investidor:'Investidor',jogador:'Jogador','cliente vip':'Cliente VIP',marca:'',fornecedor:'',fotografo:'Fotografo',filmmaker:'Filmmaker',buffet:'Buffet',instituicao:'',federacao:'Federacao',governo:'Governo',hotel:'Hotel',restaurante:'Restaurante','beach club':'Beach Club',arena:'Arena',ct:'CT',clube:'Clube'};
      for (const [kw, tp] of Object.entries(tipoMap)) {
        if (norm.includes(kw)) { entities.com_tipo = tp; entities.com_categoria = catMap[kw] || ''; break; }
      }
      if (!entities.com_tipo) entities.com_tipo = 'pessoa';

      // Nome — captura texto após keyword ou "chamado/a"
      const nomeKws = 'perfil|contato|pessoa|artista|atleta|influenciador|empres[áa]rio|comunicador|marca|fornecedor|institui[cç][ãa]o|hotel|restaurante';
      const nRe = new RegExp('(?:' + nomeKws + ')\\s+(?:chamad[ao]\\s+)?["""]?(.+?)["""]?\\s*(?:,|$|\\bcom\\b|\\bcomo\\b|\\bde\\b|\\bstatus\\b|\\bn[íi]vel\\b|\\bcidade\\b|\\bseguidores\\b)', 'i');
      const nm = txt.match(nRe);
      if (nm) entities.com_nome = nm[1].replace(/\s+/g, ' ').trim();
      // Fallback: nome no fim
      if (!entities.com_nome) {
        const nm2 = new RegExp('(?:' + nomeKws + ')\\s+["""]?([^,."""\\n]{2,50})["""]?\\s*$', 'i');
        const m2 = txt.match(nm2);
        if (m2) entities.com_nome = m2[1].trim();
      }

      // Cidade
      const cidM = txt.match(/(?:em\s+|cidade\s+|de\s+)(Dubai|Abu\s*Dhabi|S[ãa]o\s+Paulo|Rio(?:\s+de\s+Janeiro)?|Miami|Maldivas|Paris|Londres|Nova\s+York|Florian[óo]polis)/i);
      if (cidM) entities.com_cidade = cidM[1].replace(/\s+/g,' ').trim();

      // Seguidores — "com 5 milhões de seguidores" / "5M seguidores" / "500k seguidores"
      const segM = norm.match(/(\d[\d.,]*)\s*(?:milh[õo](?:es)?|m(?:ilh)?)\s*(?:de\s+)?seguidores/);
      if (segM) entities.com_seguidores = parseFloat(segM[1].replace(',','.')) * 1e6;
      const segK = norm.match(/(\d[\d.,]*)\s*(?:mil|k)\s*(?:de\s+)?seguidores/);
      if (!entities.com_seguidores && segK) entities.com_seguidores = parseFloat(segK[1].replace(',','.')) * 1e3;
      const segN = norm.match(/(\d[\d.,]+)\s+seguidores/);
      if (!entities.com_seguidores && segN) entities.com_seguidores = parseFloat(segN[1].replace(/\./g,'').replace(',','.'));

      // Nível de relacionamento
      const nivelM = norm.match(/\b(frio|morno|quente|parceiro|fechado)\b/);
      if (nivelM) entities.com_nivel = nivelM[1];

      // Status
      const statusM = norm.match(/\b(prospect|negocia[cç][ãa]o|confirmado|ativo|pausado)\b/);
      if (statusM) entities.com_status = statusM[1].replace('ç','c').replace('ã','a');

      // Potencial — "potencial midia" / "para evento"
      const potenciais = [];
      ['midia','venda','autoridade','patrocinio','evento','dubai'].forEach(pot => {
        if (norm.includes(pot)) potenciais.push(pot);
      });
      if (potenciais.length) entities.com_potencial = potenciais;

      // Tipo de interação (pra comunidade_interaction)
      const intTipoM = norm.match(/\b(whatsapp|email|reuniao|ligacao|proposta)\b/);
      if (intTipoM) entities.com_int_tipo = intTipoM[1];

      // Texto da interação
      const intTextoM = txt.match(/(?:dizendo|sobre|que)\s+["""]?(.+?)["""]?\s*$/i);
      if (intTextoM) entities.com_int_texto = intTextoM[1].trim();
    }

    // ── Alimentação: extrai cliente, prato, hotel, pacote, restaurante, status ──
    if (parsed && parsed.type === 'alimentacao') {
      const txt = String(text || '');
      const norm = txt.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

      // Cliente
      const cliM = txt.match(/(?:cliente|para|do|da)\s+["""]?([A-ZÀ-Ú][a-zà-ú]+(?:\s+[A-ZÀ-Ú][a-zà-ú]+)*)["""]?/);
      if (cliM) entities.alim_cliente = cliM[1].trim();

      // Prato
      const pratoM = txt.match(/(?:prato|comida|refei[cç][ãa]o|pedido\s+de)\s+["""]?(.+?)["""]?\s*(?:,|$|\bpara\b|\bno\b|\bàs\b|\bas\b)/i);
      if (pratoM) entities.alim_prato = pratoM[1].trim();

      // Hotel
      const hotelM = txt.match(/(?:no|hotel|em)\s+(?:hotel\s+)?["""]?([A-ZÀ-Ú][^,"""\n]{2,40}?)["""]?\s*(?:,|$|\bàs\b|\bas\b|\bquarto\b)/i);
      if (hotelM) entities.alim_hotel = hotelM[1].replace(/\s+/g,' ').trim();

      // Pacote
      const pkgs = ['dubai explorer','dubai family','dubai in love','dubai gta','dubai billionaire','fly network'];
      for (const pk of pkgs) { if (norm.includes(pk)) { entities.alim_pacote = pk.split(' ').map(w=>w[0].toUpperCase()+w.slice(1)).join(' '); break; } }

      // Horário
      const horaM = txt.match(/(?:às|as|horario|hora)\s*(\d{1,2}[h:]?\d{0,2})/i);
      if (horaM) entities.alim_horario = horaM[1];

      // Data
      if (norm.includes('hoje')) entities.alim_data = new Date().toISOString().slice(0,10);
      if (norm.includes('amanha') || norm.includes('amanhã')) { const d = new Date(); d.setDate(d.getDate()+1); entities.alim_data = d.toISOString().slice(0,10); }

      // Status
      const stM = norm.match(/\b(solicitado|confirmado|em.producao|pronto|saiu.entrega|entregue|atrasado|cancelado|problema)\b/);
      if (stM) entities.alim_status = stM[1].replace(/\./g,'-');

      // Restaurante
      const restM = txt.match(/restaurante\s+["""]?(.+?)["""]?\s*(?:,|$|\bcomo\b|\bcom\b|\bstatus\b)/i);
      if (restM) entities.alim_restaurante = restM[1].trim();

      // Upsell item
      const upM = txt.match(/(?:upsell|extra|adicional|adiciona)\s+["""]?(.+?)["""]?\s*(?:,|$|\bnesse\b|\bno\b)/i);
      if (upM) entities.alim_upsell = upM[1].trim();

      // Valor
      const valM = txt.match(/(?:R\$|valor|custo)\s*(\d[\d.,]*)/i);
      if (valM) entities.alim_valor = parseFloat(valM[1].replace(/\./g,'').replace(',','.'));
    }

    // ── TRANSPORTE entities ──
    if (cat === 'transporte' || norm.includes('taxi') || norm.includes('corrida') || norm.includes('carro') || norm.includes('supercarro') || norm.includes('transporte')) {
      // Cliente
      const tcliM = txt.match(/(?:cliente|para|do|da)\s+["""]?([A-ZÀ-Ú][a-zà-ú]+(?:\s+[A-ZÀ-Ú][a-zà-ú]+)*)["""]?/);
      if (tcliM) entities.transp_cliente = tcliM[1].trim();
      // Hotel
      const thotelM = txt.match(/(?:no|hotel|em)\s+(?:hotel\s+)?["""]?([A-ZÀ-Ú][^,"""\n]{2,40}?)["""]?\s*(?:,|$|\bàs\b|\bas\b)/i);
      if (thotelM) entities.transp_hotel = thotelM[1].replace(/\s+/g,' ').trim();
      // Origem / Destino
      const origM = txt.match(/(?:de|do|da|sair?\s+(?:do|da))\s+(?:hotel\s+)?["""]?(.+?)["""]?\s+(?:para|ate|até|→|->)/i);
      if (origM) entities.transp_origem = origM[1].trim();
      const destM = txt.match(/(?:para|até|ate|→|->)\s+(?:o\s+)?["""]?(.+?)["""]?\s*(?:,|$|\bamanha\b|\bhoje\b|\bàs\b|\bas\b)/i);
      if (destM) entities.transp_destino = destM[1].trim();
      // Pacote
      const tpkgs = ['dubai explorer','dubai family','dubai in love','dubai gta','dubai billionaire','fly network'];
      for (const pk of tpkgs) { if (norm.includes(pk)) { entities.transp_pacote = pk.split(' ').map(w=>w[0].toUpperCase()+w.slice(1)).join(' '); break; } }
      // Horário / Data
      const thoraM = txt.match(/(?:às|as|horario|hora)\s*(\d{1,2}[h:]?\d{0,2})/i);
      if (thoraM) entities.transp_horario = thoraM[1];
      if (norm.includes('hoje')) entities.transp_data = new Date().toISOString().slice(0,10);
      if (norm.includes('amanha') || norm.includes('amanhã')) { const d = new Date(); d.setDate(d.getDate()+1); entities.transp_data = d.toISOString().slice(0,10); }
      entities.transp_periodo = norm.includes('hoje')?'hoje':norm.includes('amanha')?'amanha':norm.includes('semana')?'semana':norm.includes('mes')?'mes':'';
      // Modelo / Marca
      const modM = txt.match(/(?:carro|modelo|veiculo|supercarro)\s+["""]?([A-ZÀ-Ú][a-zà-ú]+(?:\s+[A-ZÀ-Ú0-9][a-zà-ú0-9]*)*)["""]?/i);
      if (modM) entities.transp_modelo = modM[1].trim();
      const marcas = ['lamborghini','ferrari','mclaren','porsche','rolls-royce','rolls royce','g-wagon','mercedes','bmw','toyota','nissan','land rover'];
      for (const m of marcas) { if (norm.includes(m)) { entities.transp_marca = m.split(/[\s-]/).map(w=>w[0].toUpperCase()+w.slice(1)).join(' '); break; } }
      // Dias
      const diasM = txt.match(/(\d+)\s*dias?/i);
      if (diasM) entities.transp_dias = parseInt(diasM[1]);
    }

    // ── WELCOME EVENT entities ──
    if (cat === 'welcome_event' || norm.includes('welcome') || norm.includes('evento pre') || norm.includes('evento pré')) {
      // Cliente
      const wecliM = txt.match(/(?:cliente|para|do|da)\s+[""]?([A-ZÀ-Ú][a-zà-ú]+(?:\s+[A-ZÀ-Ú][a-zà-ú]+)*)[""]?/);
      if (wecliM) entities.we_cliente = wecliM[1].trim();
      // Pacote
      const wepkgs = ['dubai explorer','dubai family','dubai in love','dubai gta','dubai billionaire','fly network'];
      for (const pk of wepkgs) { if (norm.includes(pk)) { entities.we_pacote = pk.split(' ').map(w=>w[0].toUpperCase()+w.slice(1)).join(' '); break; } }
      // Data
      if (norm.includes('hoje')) entities.we_data = new Date().toISOString().slice(0,10);
      if (norm.includes('amanha') || norm.includes('amanhã')) { const d = new Date(); d.setDate(d.getDate()+1); entities.we_data = d.toISOString().slice(0,10); }
      // Cidade
      const cidadeM = txt.match(/(?:em|na|cidade)\s+[""]?([A-ZÀ-Ú][a-zà-ú]+(?:\s+[A-ZÀ-Ú][a-zà-ú]*)*)[""]?/);
      if (cidadeM) entities.we_cidade = cidadeM[1].trim();
      // Produto upsell
      const prodLoja = ['mala premium','koondora','lenço fly','supercarro','seguro','dubaipass','billionaire'];
      for (const p of prodLoja) { if (norm.includes(p)) { entities.we_produto = p.split(' ').map(w=>w[0].toUpperCase()+w.slice(1)).join(' '); break; } }
    }

    entities.raw = text;
    return entities;
  }

  /* ---------------------------------------------------------------
     CONTEXTO OPERACIONAL (memória entre comandos)
     Persiste em localStorage para sobreviver a refreshes (TTL: 30 min)
  --------------------------------------------------------------- */
  const CTX_KEY = 'fly_james_context_v1';
  const CTX_TTL_MS = 30 * 60 * 1000; // 30 minutos

  let _ctx = (function loadCtx() {
    const stored = readJSON(CTX_KEY, null);
    if (!stored || !stored._updated) return {};
    if (Date.now() - stored._updated > CTX_TTL_MS) return {};
    return stored;
  })();

  function mergeContext(entities) {
    // Não armazena `raw` (campo descartável) no contexto
    const clean = { ...entities };
    delete clean.raw;
    Object.assign(_ctx, clean);
    _ctx._updated = Date.now();
    writeJSON(CTX_KEY, _ctx);
  }

  function resolveWithContext(entities) {
    const fresh = Date.now() - (_ctx._updated || 0) < CTX_TTL_MS;
    if (!fresh) return entities;
    // Herda do contexto o que não foi fornecido explicitamente
    if (!entities.client_name && _ctx.client_name) entities.client_name = _ctx.client_name;
    if (!entities.product_name && _ctx.product_name) entities.product_name = _ctx.product_name;
    return entities;
  }

  function clearContext() {
    _ctx = {};
    try { localStorage.removeItem(CTX_KEY); } catch (e) {}
  }

  /* ---------------------------------------------------------------
     PLANOS DE AÇÃO POR INTENÇÃO
  --------------------------------------------------------------- */
  const PLANS = {
    create_sale: {
      requiresConfirmation: true,
      riskLevel: 'medium',
      getSteps(e) {
        const steps = [
          {
            id: 'upsert_client', label: 'Identificando cliente',
            action: 'add_customer',
            getParams: (e) => ({ name: e.client_name, origin: e.lead_source, stage: 'fechado' }),
            skip: (e) => !e.client_name,
          },
          {
            id: 'create_sale', label: 'Criando venda',
            action: 'add_sale',
            getParams: (e) => ({
              name: e.client_name || 'Cliente', product: e.product_name || '',
              amount: e.sale_value || 0, payment_method: e.payment_method || '',
              origin: e.lead_source || '', travel_date: e.date || null,
            }),
          },
          {
            id: 'update_product', label: 'Atualizando produto',
            action: 'update_product_metrics',
            getParams: (e) => ({ product: e.product_name, sale_value: e.sale_value }),
            skip: (e) => !e.product_name,
          },
          {
            id: 'update_cockpit', label: 'Atualizando Cockpit',
            action: 'update_cockpit_metrics',
            getParams: (e) => ({ revenue_delta: e.sale_value || 0, sales_delta: 1 }),
          },
          {
            id: 'create_tasks', label: 'Criando tarefas de onboarding',
            action: 'create_task',
            getParams: (e) => ({
              title: `Enviar contrato para ${e.client_name || 'cliente'}`,
              client: e.client_name, product: e.product_name, type: 'contract',
            }),
            skip: (e) => !e.client_name,
          },
          {
            id: 'create_log', label: 'Salvando histórico',
            action: 'create_james_log',
            getParams: (e, cmd) => ({
              command: cmd,
              summary: `Venda ${e.product_name || ''} para ${e.client_name || 'cliente'} — R$ ${(e.sale_value || 0).toLocaleString('pt-BR')}`,
            }),
          },
        ];
        return steps.filter(s => !s.skip || !s.skip(e));
      },
    },

    create_customer: {
      requiresConfirmation: false,
      riskLevel: 'safe',
      getSteps(e) {
        return [
          {
            id: 'upsert_client', label: 'Criando cliente no CRM',
            action: 'add_customer',
            getParams: (e) => ({ name: e.client_name, origin: e.lead_source, stage: 'lead_frio' }),
          },
          {
            id: 'create_log', label: 'Salvando histórico',
            action: 'create_james_log',
            getParams: (e, cmd) => ({ command: cmd, summary: `Cliente criado: ${e.client_name}` }),
          },
        ];
      },
    },

    update_customer_stage: {
      requiresConfirmation: false,
      riskLevel: 'safe',
      getSteps(e) {
        return [
          {
            id: 'update_stage', label: 'Atualizando CRM',
            action: 'update_customer_stage',
            getParams: (e) => ({ name: e.client_name, stage: e.stage || 'cliente_ativo' }),
          },
          {
            id: 'create_log', label: 'Salvando histórico',
            action: 'create_james_log',
            getParams: (e, cmd) => ({ command: cmd, summary: `CRM atualizado: ${e.client_name}` }),
          },
        ];
      },
    },

    update_customer_field: {
      requiresConfirmation: false,
      riskLevel: 'safe',
      getSteps(e) {
        return [
          {
            id: 'update_field', label: 'Atualizando dados do cliente',
            action: 'update_customer_field',
            getParams: (e) => ({ name: e.client_name, field: e.field, value: e.field_value }),
          },
          {
            id: 'create_log', label: 'Salvando histórico',
            action: 'create_james_log',
            getParams: (e, cmd) => ({ command: cmd, summary: `Campo atualizado: ${e.client_name}` }),
          },
        ];
      },
    },

    create_expense: {
      requiresConfirmation: true,
      riskLevel: 'medium',
      getSteps(e) {
        return [
          {
            id: 'add_expense', label: 'Registrando despesa',
            action: 'add_movement',
            getParams: (e) => ({
              type: 'expense', amount: e.sale_value || 0,
              description: e.description || 'Despesa', category: e.category || 'outros',
            }),
          },
          {
            id: 'update_cockpit', label: 'Atualizando Cockpit',
            action: 'update_cockpit_metrics',
            getParams: (e) => ({ expense_delta: e.sale_value || 0 }),
          },
          {
            id: 'create_log', label: 'Salvando histórico',
            action: 'create_james_log',
            getParams: (e, cmd) => ({ command: cmd, summary: `Despesa: R$ ${(e.sale_value || 0).toLocaleString('pt-BR')}` }),
          },
        ];
      },
    },

    create_income: {
      requiresConfirmation: true,
      riskLevel: 'medium',
      getSteps(e) {
        return [
          {
            id: 'add_income', label: 'Registrando entrada',
            action: 'add_movement',
            getParams: (e) => ({
              type: 'income', amount: e.sale_value || 0,
              description: e.description || 'Entrada', category: e.category || 'receita',
              payment_method: e.payment_method,
            }),
          },
          {
            id: 'update_cockpit', label: 'Atualizando Cockpit',
            action: 'update_cockpit_metrics',
            getParams: (e) => ({ revenue_delta: e.sale_value || 0 }),
          },
          {
            id: 'create_log', label: 'Salvando histórico',
            action: 'create_james_log',
            getParams: (e, cmd) => ({ command: cmd, summary: `Entrada: R$ ${(e.sale_value || 0).toLocaleString('pt-BR')}` }),
          },
        ];
      },
    },

    create_transfer: {
      requiresConfirmation: true,
      riskLevel: 'medium',
      getSteps(e) {
        return [
          {
            id: 'add_transfer', label: 'Registrando transferência',
            action: 'add_movement',
            getParams: (e) => ({
              type: 'internal_transfer', amount: e.sale_value || 0,
              description: e.description || 'Transferência', category: 'transferencia',
            }),
          },
          {
            id: 'create_log', label: 'Salvando histórico',
            action: 'create_james_log',
            getParams: (e, cmd) => ({ command: cmd, summary: `Transferência: R$ ${(e.sale_value || 0).toLocaleString('pt-BR')}` }),
          },
        ];
      },
    },

    open_module: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [
          { id: 'navigate', label: 'Navegando', action: '__navigate', getParams: (e) => ({ module: e.raw }) },
        ];
      },
    },

    create_task: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [
          {
            id: 'create_task', label: 'Criando tarefa',
            action: 'create_task',
            getParams: (e) => ({ title: e.task_title || e.raw, client: e.client_name, date: e.date }),
          },
        ];
      },
    },

    create_reminder: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [
          {
            id: 'create_task', label: 'Criando lembrete',
            action: 'create_task',
            getParams: (e) => ({ title: e.raw, client: e.client_name, date: e.date, type: 'reminder' }),
          },
        ];
      },
    },

    create_followup: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [
          {
            id: 'create_task', label: 'Criando follow-up',
            action: 'create_task',
            getParams: (e) => ({
              title: `Follow-up: ${e.client_name || 'cliente'}`,
              client: e.client_name, date: e.date, type: 'followup',
            }),
          },
        ];
      },
    },

    query_financial: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [
          { id: 'query', label: 'Consultando financeiro', action: '__query_financial', getParams: (e) => ({ period: e.period }) },
        ];
      },
    },

    query_count: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps() {
        return [
          { id: 'query', label: 'Consultando dados', action: '__query_count', getParams: () => ({}) },
        ];
      },
    },

    query_top_product: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps() {
        return [
          { id: 'query', label: 'Consultando produtos', action: '__query_top_product', getParams: () => ({}) },
        ];
      },
    },

    query_who: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [
          { id: 'query', label: 'Buscando clientes', action: 'list_customers', getParams: (e) => ({ stage: 'fechado' }) },
        ];
      },
    },

    generate_report: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [
          { id: 'report', label: 'Gerando relatório', action: '__generate_report', getParams: (e) => ({ period: e.period, type: e.report_type || 'summary' }) },
        ];
      },
    },

    summarize: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [
          { id: 'report', label: 'Gerando resumo', action: '__generate_report', getParams: (e) => ({ period: e.period || 'today', type: 'summary' }) },
        ];
      },
    },

    delete: {
      requiresConfirmation: true, riskLevel: 'critical',
      getSteps() { return []; },
    },

    /* ── Connection Registry queries ── */
    query_panel_outgoing: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id: 'q', label: 'Consultando conexões de saída', action: '__query_panel_outgoing', getParams: (e) => ({ panel: e.panel_name }) }];
      },
    },
    query_panel_incoming: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id: 'q', label: 'Consultando conexões de entrada', action: '__query_panel_incoming', getParams: (e) => ({ panel: e.panel_name }) }];
      },
    },
    query_panel_connections: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id: 'q', label: 'Mapeando conexões', action: '__query_panel_connections', getParams: (e) => ({ panel: e.panel_name }) }];
      },
    },
    query_panel_suggestions: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id: 'q', label: 'Sugerindo painéis combinados', action: '__query_panel_suggestions', getParams: (e) => ({ panel: e.panel_name }) }];
      },
    },

    /* ── Manipulação de Metas ── */
    update_meta: {
      requiresConfirmation: true, riskLevel: 'medium',
      getSteps(e) {
        return [{ id: 'u', label: 'Atualizando meta', action: '__update_meta', getParams: (e) => ({ name: e.meta_name, alvo: e.sale_value, escopo_nome: e.product_name || e.client_name }) }];
      },
    },
    adjust_meta: {
      requiresConfirmation: true, riskLevel: 'medium',
      getSteps(e) {
        return [{ id: 'a', label: 'Ajustando meta', action: '__adjust_meta', getParams: (e) => ({ name: e.meta_name, delta_pct: e.delta_pct, delta_value: e.sale_value, direction: e.direction, escopo_nome: e.product_name || e.client_name }) }];
      },
    },
    pause_meta: {
      requiresConfirmation: true, riskLevel: 'medium',
      getSteps(e) {
        return [{ id: 'p', label: 'Pausando/arquivando meta', action: '__pause_meta', getParams: (e) => ({ name: e.meta_name, action: e.meta_action }) }];
      },
    },
    project_meta: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id: 'p', label: 'Projetando meta (run rate)', action: '__project_meta', getParams: (e) => ({ name: e.meta_name }) }];
      },
    },
    query_meta_progress: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id: 'q', label: 'Consultando progresso', action: '__query_meta_progress', getParams: (e) => ({ name: e.meta_name }) }];
      },
    },

    /* ── Voz / teste ── */
    test_voice: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps() {
        return [{ id: 't', label: 'Testando voz oficial', action: '__test_voice', getParams: () => ({}) }];
      },
    },

    /* ── Reconcile ── */
    preview_reconcile: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps() {
        return [{ id: 'pr', label: 'Simulando reconciliação (dry run)', action: '__preview_reconcile', getParams: () => ({}) }];
      },
    },
    reconcile_all: {
      requiresConfirmation: true, riskLevel: 'medium',
      getSteps() {
        return [
          { id: 'r1', label: 'Importando produtos legados',           action: '__reconcile_legacy',     getParams: () => ({}) },
          { id: 'r2', label: 'Atribuindo vendas a vendedores',        action: '__reconcile_sellers',    getParams: () => ({}) },
          { id: 'r3', label: 'Atribuindo vendas a influencers',       action: '__reconcile_influencers',getParams: () => ({}) },
          { id: 'r4', label: 'Recalculando metas',                    action: '__reconcile_metas',      getParams: () => ({}) },
        ];
      },
    },
    reconcile_sales: {
      requiresConfirmation: true, riskLevel: 'medium',
      getSteps() {
        return [
          { id: 'r1', label: 'Atribuindo vendas a vendedores',        action: '__reconcile_sellers',    getParams: () => ({}) },
          { id: 'r2', label: 'Atribuindo vendas a influencers',       action: '__reconcile_influencers',getParams: () => ({}) },
          { id: 'r3', label: 'Recalculando metas',                    action: '__reconcile_metas',      getParams: () => ({}) },
        ];
      },
    },

    /* ── Atrações · Central de Atrações Fly ── */
    atracao_add: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{
          id: 'add', label: 'Criando atração',
          action: 'atracao_add',
          getParams: (e) => {
            const p = { nome: e.atr_nome, cidade: e.atr_cidade || 'Dubai', status: e.atr_status || 'ativa' };
            if (e.atr_categoria) p.categoria = e.atr_categoria;
            if (e.atr_custoB2BAed) p.custoB2BAed = e.atr_custoB2BAed;
            if (e.atr_precoVendaAed) p.precoVendaAed = e.atr_precoVendaAed;
            if (e.atr_precoMercadoAed) p.precoMercadoAed = e.atr_precoMercadoAed;
            if (e.atr_custoB2B) p.custoB2B = e.atr_custoB2B;
            if (e.atr_precoVenda) p.precoVenda = e.atr_precoVenda;
            if (e.atr_fornecedor) p.fornecedor = e.atr_fornecedor;
            if (e.atr_pacote) p.pacotes = [e.atr_pacote];
            return p;
          },
        }];
      },
    },
    atracao_edit: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{
          id: 'edit', label: 'Editando atração',
          action: 'atracao_edit',
          getParams: (e) => {
            const p = { nome_busca: e.atr_nome };
            if (e.atr_categoria) p.categoria = e.atr_categoria;
            if (e.atr_cidade) p.cidade = e.atr_cidade;
            if (e.atr_custoB2BAed) p.custoB2BAed = e.atr_custoB2BAed;
            if (e.atr_precoVendaAed) p.precoVendaAed = e.atr_precoVendaAed;
            if (e.atr_precoMercadoAed) p.precoMercadoAed = e.atr_precoMercadoAed;
            if (e.atr_custoB2B) p.custoB2B = e.atr_custoB2B;
            if (e.atr_precoVenda) p.precoVenda = e.atr_precoVenda;
            if (e.atr_fornecedor) p.fornecedor = e.atr_fornecedor;
            if (e.atr_status) p.status = e.atr_status;
            if (e.atr_pacote) p.pacotes = [e.atr_pacote];
            return p;
          },
        }];
      },
    },
    atracao_delete: {
      requiresConfirmation: true, riskLevel: 'critical',
      getSteps(e) {
        return [{
          id: 'delete', label: 'Removendo atração',
          action: 'atracao_delete',
          getParams: (e) => ({ nome: e.atr_nome }),
        }];
      },
    },
    atracao_list: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{
          id: 'list', label: 'Listando atrações',
          action: 'atracao_list',
          getParams: (e) => {
            const p = {};
            if (e.atr_categoria) p.categoria = e.atr_categoria;
            if (e.atr_cidade) p.cidade = e.atr_cidade;
            if (e.atr_pacote) p.pacote = e.atr_pacote;
            return p;
          },
        }];
      },
    },
    atracao_query: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{
          id: 'query', label: 'Consultando atrações',
          action: 'atracao_query',
          getParams: (e) => ({ nome: e.atr_nome }),
        }];
      },
    },
    atracao_find: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{
          id: 'find', label: 'Buscando atração',
          action: 'atracao_find',
          getParams: (e) => ({ q: e.atr_nome || e.raw }),
        }];
      },
    },
    atracao_sell: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{
          id: 'sell', label: 'Registrando venda',
          action: 'atracao_sell',
          getParams: (e) => ({
            nome: e.atr_nome,
            valor: e.atr_precoVendaAed || e.sale_value,
            cliente: e.client_name,
            pacote: e.atr_pacote,
          }),
        }];
      },
    },

    /* === HOSPEDAGEM === */
    hotel_add: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{
          id: 'add', label: 'Cadastrando hotel',
          action: 'hotel_add',
          getParams: (e) => ({
            nome: e.hotel_nome || e.raw,
            cidade: e.hotel_cidade,
            categoria: e.hotel_categoria,
            estrelas: e.hotel_estrelas,
            diaria_b2b: e.hotel_diaria_b2b,
            diaria_pub: e.hotel_diaria_pub,
          }),
        }];
      },
    },
    hotel_edit: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{
          id: 'edit', label: 'Editando hotel',
          action: 'hotel_edit',
          getParams: (e) => ({
            nome: e.hotel_nome || e.raw,
            campo: e.hotel_campo,
            valor: e.hotel_valor,
          }),
        }];
      },
    },
    hotel_delete: {
      requiresConfirmation: true, riskLevel: 'medium',
      getSteps(e) {
        return [{
          id: 'delete', label: 'Removendo hotel',
          action: 'hotel_delete',
          getParams: (e) => ({ nome: e.hotel_nome || e.raw }),
        }];
      },
    },
    hotel_list: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{
          id: 'list', label: 'Listando hotéis',
          action: 'hotel_list',
          getParams: () => ({}),
        }];
      },
    },
    hotel_query: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{
          id: 'query', label: 'Consultando hotéis',
          action: 'hotel_query',
          getParams: (e) => ({ q: e.hotel_nome || e.raw }),
        }];
      },
    },
    hotel_reserva: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{
          id: 'reserva', label: 'Criando reserva',
          action: 'hotel_reserva',
          getParams: (e) => ({
            hotel: e.hotel_nome,
            checkin: e.hotel_checkin,
            checkout: e.hotel_checkout,
            hospede: e.client_name || e.hotel_hospede,
            quartos: e.hotel_quartos || 1,
          }),
        }];
      },
    },

    /* === COMUNIDADE FLY === */
    comunidade_add: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{
          id: 'add', label: 'Cadastrando na comunidade',
          action: 'comunidade_add',
          getParams: (e) => ({
            nome: e.com_nome || e.raw,
            tipo: e.com_tipo || 'pessoa',
            categoria: e.com_categoria || '',
            cidade: e.com_cidade,
            seguidores: e.com_seguidores,
            nivel: e.com_nivel,
            status: e.com_status,
            potencial: e.com_potencial,
          }),
        }];
      },
    },
    comunidade_edit: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{
          id: 'edit', label: 'Editando perfil',
          action: 'comunidade_edit',
          getParams: (e) => ({
            nome: e.com_nome || e.raw,
            tipo: e.com_tipo,
            categoria: e.com_categoria,
            cidade: e.com_cidade,
            nivel: e.com_nivel,
            status: e.com_status,
            seguidores: e.com_seguidores,
            potencial: e.com_potencial,
          }),
        }];
      },
    },
    comunidade_delete: {
      requiresConfirmation: true, riskLevel: 'medium',
      getSteps(e) {
        return [{
          id: 'delete', label: 'Removendo perfil',
          action: 'comunidade_delete',
          getParams: (e) => ({ nome: e.com_nome || e.raw }),
        }];
      },
    },
    comunidade_list: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{
          id: 'list', label: 'Listando comunidade',
          action: 'comunidade_list',
          getParams: (e) => ({
            tipo: e.com_tipo !== 'pessoa' ? e.com_tipo : undefined,
            categoria: e.com_categoria,
          }),
        }];
      },
    },
    comunidade_query: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{
          id: 'query', label: 'Consultando comunidade',
          action: 'comunidade_query',
          getParams: (e) => ({}),
        }];
      },
    },

    /* === ALIMENTAÇÃO / BRAZILIAN MEAL / RESTAURANTES === */
    pedido_add: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'add', label:'Criando pedido', action:'pedido_add',
          getParams:(e)=>({cliente:e.alim_cliente||e.raw, prato:e.alim_prato, hotel:e.alim_hotel, pacote:e.alim_pacote, horario:e.alim_horario, dataRefeicao:e.alim_data}),
        }];
      },
    },
    pedido_edit: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'edit', label:'Editando pedido', action:'pedido_edit',
          getParams:(e)=>({status:e.alim_status, cliente:e.alim_cliente}),
        }];
      },
    },
    pedido_delete: {
      requiresConfirmation: true, riskLevel: 'medium',
      getSteps(e) {
        return [{ id:'delete', label:'Cancelando pedido', action:'pedido_delete',
          getParams:(e)=>({cliente:e.alim_cliente}),
        }];
      },
    },
    pedido_list: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'list', label:'Listando pedidos', action:'pedido_list',
          getParams:(e)=>({pacote:e.alim_pacote, data:e.alim_data}),
        }];
      },
    },
    pedido_query: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'query', label:'Consultando pedidos', action:'pedido_query',
          getParams:(e)=>({status:e.alim_status, pacote:e.alim_pacote}),
        }];
      },
    },
    pedido_upsell: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'upsell', label:'Adicionando upsell', action:'pedido_upsell',
          getParams:(e)=>({item:e.alim_upsell, valor:e.alim_valor, cliente:e.alim_cliente}),
        }];
      },
    },
    prato_add: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'add', label:'Adicionando prato ao cardápio', action:'prato_add',
          getParams:(e)=>({nome:e.alim_prato||e.raw}),
        }];
      },
    },
    prato_query: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'query', label:'Consultando cardápio', action:'prato_query',
          getParams:(e)=>({}),
        }];
      },
    },
    restaurante_add: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'add', label:'Cadastrando restaurante', action:'restaurante_add',
          getParams:(e)=>({nome:e.alim_restaurante||e.raw}),
        }];
      },
    },
    restaurante_query: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'query', label:'Buscando restaurantes', action:'restaurante_query',
          getParams:(e)=>({q:e.alim_restaurante||e.raw}),
        }];
      },
    },
    restaurante_filter: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'filter', label:'Filtrando restaurantes', action:'restaurante_filter',
          getParams:(e)=>({}),
        }];
      },
    },
    alimentacao_custo: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'custo', label:'Calculando custos de alimentação', action:'alimentacao_custo',
          getParams:(e)=>({pacote:e.alim_pacote}),
        }];
      },
    },
    logistica_query: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'logistica', label:'Consultando logística de entrega', action:'logistica_query',
          getParams:(e)=>({}),
        }];
      },
    },
    producao_query: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'producao', label:'Gerando lista de produção', action:'producao_query',
          getParams:(e)=>({data:e.alim_data}),
        }];
      },
    },
    /* ── TRANSPORTE action plans ── */
    corrida_add: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'add', label:'Criando corrida/táxi', action:'transporte_corrida_add',
          getParams:(e)=>({cliente:e.transp_cliente,pacote:e.transp_pacote,hotel:e.transp_hotel,origem:e.transp_origem,destino:e.transp_destino,data:e.transp_data,horario:e.transp_horario}),
        }];
      },
    },
    corrida_list: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'list', label:'Listando corridas', action:'transporte_corrida_list',
          getParams:(e)=>({periodo:e.transp_periodo,pacote:e.transp_pacote}),
        }];
      },
    },
    transporte_custo: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'custo', label:'Calculando custos de transporte', action:'transporte_custo',
          getParams:(e)=>({pacote:e.transp_pacote}),
        }];
      },
    },
    carro_add: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'add', label:'Adicionando carro', action:'transporte_carro_add',
          getParams:(e)=>({modelo:e.transp_modelo,marca:e.transp_marca,pacote:e.transp_pacote}),
        }];
      },
    },
    carro_query: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'query', label:'Consultando carros', action:'transporte_carro_query',
          getParams:(e)=>({pacote:e.transp_pacote,status:e.transp_status}),
        }];
      },
    },
    supercarro_add: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'add', label:'Adicionando supercarro', action:'transporte_supercarro_add',
          getParams:(e)=>({modelo:e.transp_modelo,marca:e.transp_marca,pacote:e.transp_pacote}),
        }];
      },
    },
    supercarro_query: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'query', label:'Consultando supercarros', action:'transporte_supercarro_query',
          getParams:(e)=>({pacote:e.transp_pacote}),
        }];
      },
    },
    transporte_comparar: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'compare', label:'Comparando veículos/locadoras', action:'transporte_comparar',
          getParams:(e)=>({}),
        }];
      },
    },
    corrida_comprovante: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'comprov', label:'Buscando corridas sem comprovante', action:'transporte_comprovante',
          getParams:(e)=>({}),
        }];
      },
    },
    gasolina_calc: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'gas', label:'Calculando gasolina', action:'transporte_gasolina',
          getParams:(e)=>({modelo:e.transp_modelo,dias:e.transp_dias}),
        }];
      },
    },
    corrida_fora_regra: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'fora', label:'Buscando corridas fora da regra', action:'transporte_fora_regra',
          getParams:(e)=>({}),
        }];
      },
    },
    rota_query: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'rota', label:'Consultando rotas', action:'transporte_rota_query',
          getParams:(e)=>({}),
        }];
      },
    },
    fornecedor_transporte: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'forn', label:'Consultando fornecedores de transporte', action:'transporte_fornecedor',
          getParams:(e)=>({}),
        }];
      },
    },
    transporte_pacote: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'pacote', label:'Analisando transporte por pacote', action:'transporte_por_pacote',
          getParams:(e)=>({pacote:e.transp_pacote}),
        }];
      },
    },

    /* ── WELCOME EVENT action plans ── */
    welcome_event_criar: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'criar', label:'Criando evento welcome', action:'welcome_event_criar',
          getParams:(e)=>({nome:e.we_nome,data:e.we_data,cidade:e.we_cidade,pacote:e.we_pacote}),
        }];
      },
    },
    welcome_event_clientes: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'clientes', label:'Consultando clientes do evento', action:'welcome_event_clientes',
          getParams:(e)=>({pacote:e.we_pacote}),
        }];
      },
    },
    welcome_event_kits: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'kits', label:'Verificando kits necessários', action:'welcome_event_kits',
          getParams:(e)=>({}),
        }];
      },
    },
    welcome_event_checklist: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'checklist', label:'Consultando checklist de montagem', action:'welcome_event_checklist',
          getParams:(e)=>({}),
        }];
      },
    },
    welcome_event_fornecedores: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'forn', label:'Consultando fornecedores do evento', action:'welcome_event_fornecedores',
          getParams:(e)=>({}),
        }];
      },
    },
    welcome_event_custo: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'custo', label:'Calculando custos do evento', action:'welcome_event_custo',
          getParams:(e)=>({}),
        }];
      },
    },
    welcome_event_upsell: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'upsell', label:'Consultando upsells do evento', action:'welcome_event_upsell',
          getParams:(e)=>({produto:e.we_produto}),
        }];
      },
    },
    welcome_event_relatorio: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{ id:'relatorio', label:'Gerando relatório do welcome event', action:'welcome_event_relatorio',
          getParams:(e)=>({}),
        }];
      },
    },

    comunidade_find: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{
          id: 'find', label: 'Buscando perfil',
          action: 'comunidade_find',
          getParams: (e) => ({ q: e.com_nome || e.raw }),
        }];
      },
    },
    comunidade_filter: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{
          id: 'filter', label: 'Filtrando comunidade',
          action: 'comunidade_filter',
          getParams: (e) => ({
            tipo: e.com_tipo,
            categoria: e.com_categoria,
            minSeguidores: e.com_seguidores,
            nivel: e.com_nivel,
          }),
        }];
      },
    },
    comunidade_interaction: {
      requiresConfirmation: false, riskLevel: 'safe',
      getSteps(e) {
        return [{
          id: 'interaction', label: 'Registrando interacao',
          action: 'comunidade_interaction',
          getParams: (e) => ({
            nome: e.com_nome || e.raw,
            tipo_interacao: e.com_int_tipo || 'outro',
            texto: e.com_int_texto || '',
          }),
        }];
      },
    },
  };

  function planActions(parsed, entities) {
    const subtype = parsed.subtype || 'unknown';
    const plan = PLANS[subtype];
    if (!plan) return { subtype, steps: [], requiresConfirmation: false, riskLevel: 'safe' };
    return {
      subtype,
      steps: plan.getSteps(entities),
      requiresConfirmation: plan.requiresConfirmation,
      riskLevel: plan.riskLevel,
    };
  }

  /* ---------------------------------------------------------------
     DADOS OBRIGATÓRIOS FALTANDO
  --------------------------------------------------------------- */
  function getMissingRequired(subtype, entities) {
    const missing = [];
    if (subtype === 'create_sale') {
      if (!entities.client_name) missing.push({ key: 'client_name', question: 'Chefe, qual o nome do cliente?' });
      if (!entities.sale_value) missing.push({ key: 'sale_value', question: 'Chefe, qual foi o valor da venda?' });
      if (!entities.product_name) missing.push({ key: 'product_name', question: 'Chefe, qual produto o cliente comprou?' });
    }
    if (subtype === 'create_customer') {
      if (!entities.client_name) missing.push({ key: 'client_name', question: 'Chefe, qual o nome do cliente?' });
    }
    if (['create_expense', 'create_income'].includes(subtype)) {
      if (!entities.sale_value) missing.push({ key: 'sale_value', question: 'Chefe, qual o valor?' });
    }
    // Atrações
    if (subtype === 'atracao_add') {
      if (!entities.atr_nome) missing.push({ key: 'atr_nome', question: 'Chefe, qual o nome da atração?' });
    }
    if (subtype === 'atracao_edit') {
      if (!entities.atr_nome) missing.push({ key: 'atr_nome', question: 'Chefe, qual atração você quer editar?' });
    }
    if (subtype === 'atracao_delete') {
      if (!entities.atr_nome) missing.push({ key: 'atr_nome', question: 'Chefe, qual atração quer remover?' });
    }
    if (subtype === 'atracao_find') {
      if (!entities.atr_nome) missing.push({ key: 'atr_nome', question: 'Chefe, qual atração está procurando?' });
    }
    if (subtype === 'atracao_sell') {
      if (!entities.atr_nome) missing.push({ key: 'atr_nome', question: 'Chefe, qual atração foi vendida?' });
    }
    // Hospedagem
    if (subtype === 'hotel_add') {
      if (!entities.hotel_nome) missing.push({ key: 'hotel_nome', question: 'Chefe, qual o nome do hotel?' });
    }
    if (subtype === 'hotel_edit') {
      if (!entities.hotel_nome) missing.push({ key: 'hotel_nome', question: 'Chefe, qual hotel você quer editar?' });
    }
    if (subtype === 'hotel_delete') {
      if (!entities.hotel_nome) missing.push({ key: 'hotel_nome', question: 'Chefe, qual hotel quer remover?' });
    }
    if (subtype === 'hotel_reserva') {
      if (!entities.hotel_nome) missing.push({ key: 'hotel_nome', question: 'Chefe, reserva em qual hotel?' });
    }
    // Alimentação
    if (subtype === 'pedido_add') {
      if (!entities.alim_cliente) missing.push({ key: 'alim_cliente', question: 'Chefe, qual o nome do cliente?' });
      if (!entities.alim_prato) missing.push({ key: 'alim_prato', question: 'Chefe, qual prato o cliente quer?' });
    }
    if (subtype === 'prato_add') {
      if (!entities.alim_prato && !entities.raw) missing.push({ key: 'alim_prato', question: 'Chefe, qual o nome do prato?' });
    }
    if (subtype === 'restaurante_add') {
      if (!entities.alim_restaurante && !entities.raw) missing.push({ key: 'alim_restaurante', question: 'Chefe, qual o nome do restaurante?' });
    }
    return missing;
  }

  /* ---------------------------------------------------------------
     TEXTO DE CONFIRMAÇÃO
  --------------------------------------------------------------- */
  function buildConfirmationText(subtype, entities) {
    const e = entities;
    const val = e.sale_value ? `R$ ${e.sale_value.toLocaleString('pt-BR')}` : '';

    if (subtype === 'create_sale') {
      const parts = [];
      if (e.client_name) parts.push(`cliente ${e.client_name}`);
      if (e.product_name) parts.push(e.product_name);
      if (e.package_type) parts.push(`em ${e.package_type}`);
      if (val) parts.push(val);
      if (e.payment_method) parts.push(e.payment_method);
      if (e.lead_source) parts.push(`origem: ${e.lead_source}`);
      return `Chefe, vou registrar uma venda — ${parts.join(', ')}. Isso vai atualizar o CRM, o produto, o faturamento e o Cockpit. Posso confirmar?`;
    }
    if (subtype === 'create_expense') {
      return `Chefe, vou registrar uma despesa de ${val}${e.description ? ` — "${e.description}"` : ''}. Posso confirmar?`;
    }
    if (subtype === 'create_income') {
      return `Chefe, vou registrar uma entrada de ${val}. Posso confirmar?`;
    }
    if (subtype === 'create_transfer') {
      return `Chefe, vou registrar uma transferência de ${val}. Posso confirmar?`;
    }
    if (subtype === 'delete') {
      return `Chefe, essa ação vai excluir dados permanentemente. Confirma que deseja continuar?`;
    }
    if (subtype === 'atracao_delete') {
      return `Chefe, vou remover a atração "${e.atr_nome || '?'}". Ela será desvinculada de qualquer pacote. Confirma?`;
    }
    return `Chefe, vou executar essa operação. Posso confirmar?`;
  }

  /* ---------------------------------------------------------------
     SUGESTÕES PÓS-AÇÃO
  --------------------------------------------------------------- */
  function generateSuggestions(subtype, entities) {
    const s = [];
    if (subtype === 'create_sale') {
      if (entities.client_name) {
        s.push(`Criar follow-up de onboarding para ${entities.client_name}`);
        s.push(`Solicitar documentos de ${entities.client_name}`);
      }
      if (entities.product_name) s.push(`Ver métricas de ${entities.product_name}`);
      s.push('Gerar resumo do dia');
    }
    if (subtype === 'create_customer') {
      s.push('Registrar uma venda para este cliente');
      s.push('Adicionar ao funil do CRM');
    }
    if (['create_expense', 'create_income'].includes(subtype)) {
      s.push('Ver resumo financeiro do mês');
      s.push('Consultar saldo do Cofre');
    }
    if (subtype === 'atracao_add') {
      s.push('Lista as atrações');
      if (entities.atr_nome) s.push(`Edita a atração ${entities.atr_nome}`);
      s.push('Quantas atrações temos');
    }
    if (subtype === 'atracao_edit') {
      s.push('Lista as atrações');
      s.push('Quantas atrações temos');
    }
    if (subtype === 'atracao_list' || subtype === 'atracao_query') {
      s.push('Cria uma nova atração');
      s.push('Quais atrações têm maior margem');
    }
    if (subtype === 'atracao_sell') {
      s.push('Lista as vendas do mês');
      s.push('Quantas atrações vendemos esse mês');
      if (entities.atr_nome) s.push(`Detalhes de ${entities.atr_nome}`);
    }
    // Hospedagem
    if (subtype === 'hotel_add') {
      s.push('Lista os hotéis');
      if (entities.hotel_nome) s.push(`Edita o hotel ${entities.hotel_nome}`);
      s.push('Quantos hotéis temos');
    }
    if (subtype === 'hotel_edit' || subtype === 'hotel_delete') {
      s.push('Lista os hotéis');
      s.push('Quantos hotéis temos');
    }
    if (subtype === 'hotel_list' || subtype === 'hotel_query') {
      s.push('Adiciona hotel novo');
      s.push('Cria uma reserva');
    }
    if (subtype === 'hotel_reserva') {
      s.push('Lista os hotéis');
      s.push('Quantos hotéis temos');
    }
    // Alimentação
    if (subtype === 'pedido_add') {
      s.push('Mostra pedidos de hoje');
      s.push('Custo de alimentação');
      s.push('Lista de produção da cozinha');
    }
    if (subtype === 'pedido_list' || subtype === 'pedido_query') {
      s.push('Cria um pedido');
      s.push('Pedidos atrasados');
      s.push('Custo de alimentação');
    }
    if (subtype === 'prato_add' || subtype === 'prato_query') {
      s.push('Prato mais pedido');
      s.push('Cria um pedido');
    }
    if (subtype === 'restaurante_add' || subtype === 'restaurante_query' || subtype === 'restaurante_filter') {
      s.push('Restaurantes parceiros');
      s.push('Restaurantes brasileiros');
      s.push('Qual restaurante dá mais comissão');
    }
    if (subtype === 'alimentacao_custo') {
      s.push('Mostra pedidos de hoje');
      s.push('Prato mais pedido');
    }
    if (subtype === 'logistica_query' || subtype === 'producao_query') {
      s.push('Hotéis com entrega hoje');
      s.push('Pedidos pendentes');
    }
    // Transporte suggestions
    if (cat === 'transporte' || subtype?.startsWith('corrida') || subtype?.startsWith('carro') || subtype?.startsWith('supercarro') || subtype?.startsWith('transporte')) {
      s.push('Mostra os táxis de hoje');
      s.push('Custo de transporte do Dubai Explorer');
      s.push('Corridas sem comprovante');
      s.push('Supercarros disponíveis para o Billionaire');
    }
    // Welcome Event suggestions
    if (cat === 'welcome_event' || subtype?.startsWith('welcome_event')) {
      s.push('Clientes confirmados no evento');
      s.push('Quantos kits preciso montar');
      s.push('Custo do evento');
      s.push('Fornecedores pendentes do evento');
      s.push('Upsells vendidos no evento');
      s.push('Checklist de montagem');
    }
    return s;
  }

  /* ---------------------------------------------------------------
     TEXTO DE RESPOSTA (sem IA)
  --------------------------------------------------------------- */
  function buildResponseText(subtype, entities, results) {
    const ok = results.every(r => r?.ok !== false);
    const e = entities;
    const val = e.sale_value ? `R$ ${e.sale_value.toLocaleString('pt-BR')}` : '';

    if (!ok) {
      const err = results.find(r => r?.ok === false);
      return `Chefe, houve um problema: ${err?.msg || 'erro desconhecido'}.`;
    }

    if (subtype === 'create_sale') {
      const parts = [e.client_name, e.product_name, val].filter(Boolean);
      return `Venda registrada, Chefe. ${parts.join(' · ')}. CRM, produto, faturamento e Cockpit atualizados. Tudo sincronizado.`;
    }
    if (subtype === 'create_customer') return `Cliente ${e.client_name || ''} cadastrado no CRM, Chefe.`;
    if (subtype === 'create_expense') return `Despesa de ${val} registrada, Chefe. Cockpit atualizado.`;
    if (subtype === 'create_income') return `Entrada de ${val} registrada, Chefe. Cockpit atualizado.`;
    if (subtype === 'create_transfer') return `Transferência de ${val} registrada, Chefe.`;
    if (subtype === 'create_task' || subtype === 'create_reminder' || subtype === 'create_followup') {
      return `Criado, Chefe. Anotado na lista de tarefas.`;
    }
    // Atrações — usa o msg retornado pela action (já formatado)
    if (subtype?.startsWith?.('atracao_')) {
      const r = results.find(r => r?.msg);
      if (r?.msg) return 'Chefe, ' + (r.ok !== false ? '✅ ' : '⚠️ ') + r.msg;
      return r?.ok !== false ? 'Operação na Central de Atrações concluída, Chefe.' : 'Houve um problema na operação, Chefe.';
    }
    const queryResult = results.find(r => r?.msg);
    if (queryResult?.msg) return queryResult.msg;
    return `Operação concluída, Chefe.`;
  }

  /* ---------------------------------------------------------------
     AÇÕES INTERNAS DO ENGINE
  --------------------------------------------------------------- */

  // Navegação modular
  const NAV_MAP = [
    { keys: ['plano war', 'war'], fn() { document.querySelector('[data-id="fly"]')?.click() || document.querySelector('.timeline-planet')?.click(); } },
    { keys: ['cofre', 'financeiro', 'caixa', 'aey'], fn() { (document.getElementById('cofreTriggerBtn') || document.querySelector('.cofre-trigger'))?.click(); } },
    { keys: ['dashboard', 'cockpit', 'supremo'], fn() { document.getElementById('dashboardSupremoTrigger')?.click(); } },
    { keys: ['expansoes', 'expansões'], fn() { (typeof window.__flyExpansoesOpen === 'function') ? window.__flyExpansoesOpen() : document.getElementById('flyExpTrigger')?.click(); } },
    { keys: ['crm', 'clientes', 'vendas'], fn() { window.__flyExpansoesOpen?.('crm'); } },
    { keys: ['fly cup', 'flycup', 'copa'], fn() { window.__flyExpansoesOpen?.('flycup'); } },
    { keys: ['relatorio', 'relatório', 'relatorios', 'reports'], fn() { window.__flyExpansoesOpen?.('relatorios'); } },
    { keys: ['projetos', 'projeto'], fn() { window.__flyExpansoesOpen?.('projetos'); } },
    { keys: ['ranking'], fn() { window.__flyExpansoesOpen?.('ranking'); } },
    { keys: ['james'], fn() { window.__james?.open?.(); } },
  ];

  function navigateTo(rawText) {
    if (!rawText) return false;
    const n = normalizeText(rawText);
    for (const entry of NAV_MAP) {
      if (entry.keys.some(k => n.includes(k))) {
        try { entry.fn(); return true; } catch (e) { return false; }
      }
    }
    return false;
  }

  function updateProductMetrics(productName, saleValue) {
    if (!productName) return { ok: true, msg: 'Produto não identificado, métricas não atualizadas.' };
    const key = modeKey('fly_product_metrics_v1');
    const metrics = readJSON(key, {});
    if (!metrics[productName]) metrics[productName] = { sales: 0, revenue: 0, updated_at: null };
    metrics[productName].sales += 1;
    metrics[productName].revenue += (saleValue || 0);
    metrics[productName].updated_at = new Date().toISOString();
    writeJSON(key, metrics);
    dispatchUpdate({ entity: 'product_metrics', product: productName });
    return { ok: true, msg: `Produto ${productName} atualizado.` };
  }

  function updateCockpitMetrics(params) {
    const key = modeKey('fly_cockpit_metrics_v1');
    const c = readJSON(key, { total_revenue: 0, total_expenses: 0, sales_count: 0 });
    if (params.revenue_delta) c.total_revenue += params.revenue_delta;
    if (params.expense_delta) c.total_expenses += params.expense_delta;
    if (params.sales_delta) c.sales_count += params.sales_delta;
    c.total_profit = c.total_revenue - c.total_expenses;
    c.updated_at = new Date().toISOString();
    writeJSON(key, c);
    dispatchUpdate({ entity: 'cockpit' });
    window.dispatchEvent(new CustomEvent('fly:cockpit-update', { detail: c }));
    return { ok: true, msg: 'Cockpit atualizado.' };
  }

  function createTask(params) {
    const key = modeKey('fly_tasks_v1');
    const tasks = readJSON(key, []);
    const task = {
      id: uuid(), title: params.title || 'Tarefa',
      client: params.client || null, product: params.product || null,
      date: params.date || new Date().toISOString().slice(0, 10),
      type: params.type || 'task', status: 'pending',
      created_at: new Date().toISOString(), created_by: 'james',
    };
    tasks.unshift(task);
    if (tasks.length > 200) tasks.splice(200);
    writeJSON(key, tasks);
    dispatchUpdate({ entity: 'task', action: 'add', data: task });
    return { ok: true, msg: `Tarefa "${task.title}" criada.` };
  }

  function updateCustomerStage(params) {
    if (!params.name) return { ok: false, msg: 'Nome necessário.' };
    const key = modeKey('fly_customers_v1');
    const customers = readJSON(key, []);
    const n = params.name.toLowerCase();
    const idx = customers.findIndex(c => c.name?.toLowerCase().includes(n));
    if (idx >= 0) {
      customers[idx].stage = params.stage || 'cliente_ativo';
      customers[idx].updated_at = new Date().toISOString();
      writeJSON(key, customers);
      dispatchUpdate({ entity: 'customer', action: 'update' });
      return { ok: true, msg: `${params.name} → estágio "${params.stage}".` };
    }
    return { ok: false, msg: `Cliente "${params.name}" não encontrado.` };
  }

  function updateCustomerField(params) {
    if (!params.name || !params.field) return { ok: false, msg: 'Nome e campo necessários.' };
    const key = modeKey('fly_customers_v1');
    const customers = readJSON(key, []);
    const n = params.name.toLowerCase();
    const idx = customers.findIndex(c => c.name?.toLowerCase().includes(n));
    if (idx >= 0) {
      customers[idx][params.field] = params.value;
      customers[idx].updated_at = new Date().toISOString();
      writeJSON(key, customers);
      dispatchUpdate({ entity: 'customer', action: 'update' });
      return { ok: true, msg: `"${params.field}" de ${params.name} atualizado.` };
    }
    return { ok: false, msg: `Cliente "${params.name}" não encontrado.` };
  }

  function queryFinancial(period) {
    const key = modeKey('fly_moves_v1');
    const moves = readJSON(key, []);
    const now = new Date();
    function inPeriod(m) {
      const d = new Date(m.date || m.created_at || 0);
      if (period === 'today') return d.toDateString() === now.toDateString();
      if (period === 'week') { const w = new Date(now); w.setDate(w.getDate() - 7); return d >= w; }
      if (period === 'year') return d.getFullYear() === now.getFullYear();
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    }
    const filtered = moves.filter(inPeriod);
    const revenue = filtered.filter(m => m.movement_type === 'income').reduce((s, m) => s + (m.amount || 0), 0);
    const expenses = filtered.filter(m => m.movement_type === 'expense').reduce((s, m) => s + (m.amount || 0), 0);
    const profit = revenue - expenses;

    // Também olha para métricas do cockpit
    const cockpit = readJSON(modeKey('fly_cockpit_metrics_v1'), null);
    const fmtBR = (n) => n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const periodLabel = { today: 'hoje', week: 'esta semana', month: 'este mês', year: 'este ano' }[period] || period;

    let msg;
    if (filtered.length === 0 && cockpit?.total_revenue > 0) {
      msg = `Chefe, receita total acumulada: R$ ${fmtBR(cockpit.total_revenue)}. Despesas: R$ ${fmtBR(cockpit.total_expenses || 0)}. Lucro estimado: R$ ${fmtBR(cockpit.total_profit || 0)}.`;
    } else {
      msg = `Chefe, ${periodLabel}: faturamento R$ ${fmtBR(revenue)}, despesas R$ ${fmtBR(expenses)}, lucro estimado R$ ${fmtBR(profit)}.`;
    }
    return { ok: true, msg, data: { revenue, expenses, profit, period, count: filtered.length } };
  }

  function queryCount() {
    const sales = readJSON(modeKey('fly_sales_v1'), []);
    const customers = readJSON(modeKey('fly_customers_v1'), []);
    const polos = readJSON(modeKey('fly_cup_polos_v1'), []);
    const atletas = readJSON(modeKey('fly_cup_atletas_v1'), []);
    return {
      ok: true,
      msg: `Chefe, temos ${sales.length} vendas, ${customers.length} clientes, ${polos.length} polos e ${atletas.length} atletas cadastrados.`,
      data: { sales: sales.length, customers: customers.length, polos: polos.length, atletas: atletas.length },
    };
  }

  function queryTopProduct() {
    const sales = readJSON(modeKey('fly_sales_v1'), []);
    const metrics = readJSON(modeKey('fly_product_metrics_v1'), {});
    const combined = {};
    for (const s of sales) {
      const p = s.product || 'Desconhecido';
      if (!combined[p]) combined[p] = { sales: 0, revenue: 0 };
      combined[p].sales++;
      combined[p].revenue += (s.amount || 0);
    }
    for (const [p, m] of Object.entries(metrics)) {
      if (!combined[p]) combined[p] = { sales: 0, revenue: 0 };
      combined[p].revenue = Math.max(combined[p].revenue, m.revenue || 0);
    }
    const entries = Object.entries(combined).sort((a, b) => b[1].revenue - a[1].revenue);
    if (!entries.length) return { ok: true, msg: 'Chefe, ainda não há dados de produtos no sistema.', data: {} };
    const [top, topData] = entries[0];
    return {
      ok: true,
      msg: `Chefe, o produto que mais faturou foi ${top} — R$ ${topData.revenue.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} em ${topData.sales} venda(s).`,
      data: { top, products: combined },
    };
  }

  function generateReport(params) {
    const period = params.period || 'month';
    const fin = queryFinancial(period);
    const counts = queryCount();
    const topProd = queryTopProduct();
    const periodLabel = { today: 'HOJE', week: 'SEMANA', month: 'MÊS', year: 'ANO' }[period] || 'PERÍODO';
    const fmtBR = (n) => (n || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 });
    const lines = [
      `📊 RELATÓRIO FLY — ${periodLabel}`,
      `💰 Faturamento: R$ ${fmtBR(fin.data?.revenue)}`,
      `📉 Despesas: R$ ${fmtBR(fin.data?.expenses)}`,
      `📈 Lucro estimado: R$ ${fmtBR(fin.data?.profit)}`,
      `🛒 Vendas: ${counts.data?.sales || 0}`,
      `👥 Clientes: ${counts.data?.customers || 0}`,
      topProd.data?.top ? `🏆 Produto top: ${topProd.data.top}` : null,
    ].filter(Boolean).join('\n');

    const shortMsg = `Chefe, ${fin.data?.revenue > 0 ? `faturamos R$ ${fmtBR(fin.data.revenue)} este mês` : 'sem faturamento registrado'}. ${counts.data?.sales || 0} vendas, ${counts.data?.customers || 0} clientes.${topProd.data?.top ? ` Top produto: ${topProd.data.top}.` : ''}`;

    return { ok: true, msg: shortMsg, data: { summary: lines, period, financial: fin.data, counts: counts.data, topProduct: topProd.data } };
  }

  function createLog(command, parsed, entities, plan, results, finalStatus) {
    const log = {
      id: uuid(),
      command: String(command || '').slice(0, 200),
      intent: `${parsed.type || '?'}/${parsed.subtype || '?'}`,
      entities: { ...entities },
      steps_planned: plan?.steps?.length || 0,
      steps_executed: results?.filter(r => r?.ok !== false).length || 0,
      status: finalStatus || 'completed',
      timestamp: new Date().toISOString(),
    };
    const logs = readJSON('fly_james_logs_v1', []);
    logs.unshift(log);
    if (logs.length > 150) logs.splice(150);
    writeJSON('fly_james_logs_v1', logs);
    dispatchUpdate({ entity: 'james_log', action: 'add', data: log });
    return log;
  }

  /* ---------------------------------------------------------------
     CONNECTION REGISTRY · queries
  --------------------------------------------------------------- */
  // Mapa de aliases pra traduzir o que o usuário fala → panel id do Registry
  const PANEL_ALIASES = {
    cockpit: 'cockpit', cockpits: 'cockpit', dashboard: 'cockpit',
    cofre: 'cofre', financeiro: 'cofre', caixa: 'cofre', aey: 'cofre',
    war: 'war', territorio: 'war', territorios: 'war', 'plano war': 'war',
    cup: 'flycup', flycup: 'flycup', 'fly cup': 'flycup', copa: 'flycup',
    crm: 'crm', clientes: 'customers', cliente: 'customers',
    venda: 'sales', vendas: 'sales',
    produto: 'products', produtos: 'products', pacote: 'products', pacotes: 'products',
    hierarquia: 'hierarchy', funcionario: 'hierarchy', funcionarios: 'hierarchy',
    base: 'bases', bases: 'bases',
    vendedor: 'sellers', vendedores: 'sellers', sellers: 'sellers',
    influencer: 'influencers', influenciador: 'influencers', influenciadores: 'influencers',
    meta: 'metas', metas: 'metas',
    tarefa: 'tasks', tarefas: 'tasks',
    projeto: 'projects', projetos: 'projects',
    marketing: 'marketing', campanha: 'marketing', campanhas: 'marketing',
  };

  function extractPanelName(text) {
    const t = normalizeText(text || '');
    // Tenta achar palavra-chave conhecida
    for (const [alias, panelId] of Object.entries(PANEL_ALIASES).sort((a, b) => b[0].length - a[0].length)) {
      if (new RegExp(`\\b${alias}\\b`, 'i').test(t)) return panelId;
    }
    return null;
  }

  function _conMeta(id) {
    return window.__flyConnections?.panelMeta?.[id] || { name: id, icon: '📋' };
  }

  function describeOutgoing(panelId) {
    if (!panelId) return { ok: false, msg: 'Chefe, qual painel você quer consultar? Ex: vendas, cofre, vendedores.' };
    const meta = _conMeta(panelId);
    const out = window.__flyConnections?.getOutgoing?.(panelId) || [];
    if (!out.length) return { ok: true, msg: `Chefe, ${meta.name} ${meta.icon} não tem conexões de saída registradas (ainda).` };
    const linhas = out.map(c => {
      const targetMeta = _conMeta(c.to);
      return `→ ${targetMeta.icon} ${targetMeta.name}: ${c.hint}`;
    }).join('\n');
    return {
      ok: true,
      msg: `Chefe, ${meta.icon} ${meta.name} afeta ${out.length} painel(éis):\n${linhas}`,
      data: { panelId, outgoing: out },
    };
  }

  function describeIncoming(panelId) {
    if (!panelId) return { ok: false, msg: 'Chefe, qual painel?' };
    const meta = _conMeta(panelId);
    const inc = window.__flyConnections?.getIncoming?.(panelId) || [];
    if (!inc.length) return { ok: true, msg: `Chefe, ${meta.name} ${meta.icon} não recebe dados de outros painéis (ainda).` };
    const linhas = inc.map(c => {
      const fromMeta = _conMeta(c.from);
      return `← ${fromMeta.icon} ${fromMeta.name}: ${c.hint}`;
    }).join('\n');
    return {
      ok: true,
      msg: `Chefe, ${meta.icon} ${meta.name} recebe dados de ${inc.length} painel(éis):\n${linhas}`,
      data: { panelId, incoming: inc },
    };
  }

  function describeConnections(panelId) {
    if (!panelId) return { ok: false, msg: 'Chefe, qual painel?' };
    const meta = _conMeta(panelId);
    const out = window.__flyConnections?.getOutgoing?.(panelId) || [];
    const inc = window.__flyConnections?.getIncoming?.(panelId) || [];
    if (!out.length && !inc.length) return { ok: true, msg: `Chefe, ${meta.name} ainda não tem conexões registradas.` };
    return {
      ok: true,
      msg: `Chefe, ${meta.icon} ${meta.name}: ${inc.length} entrada(s), ${out.length} saída(s). Use "o que ${meta.name} afeta" pra ver detalhes.`,
      data: { panelId, incoming: inc, outgoing: out },
    };
  }

  function describeSuggestions(panelId) {
    if (!panelId) return { ok: false, msg: 'Chefe, qual painel?' };
    const meta = _conMeta(panelId);
    const sugg = window.__flyConnections?.suggestPanelsFor?.(panelId) || [];
    if (!sugg.length) return { ok: true, msg: `Chefe, sem sugestões registradas pra ${meta.name}.` };
    return {
      ok: true,
      msg: `Chefe, painéis que combinam com ${meta.icon} ${meta.name}: ${sugg.map(s => `${s.meta.icon} ${s.meta.name}`).join(', ')}.`,
      data: { panelId, suggestions: sugg },
    };
  }

  /* ---------------------------------------------------------------
     METAS · alterar, ajustar, pausar, projetar
  --------------------------------------------------------------- */
  function _findMeta(name, escopo_nome) {
    const list = readJSON(modeKey('fly_metas_v1'), []);
    const n = normalizeText(name || escopo_nome || '');
    if (!n) return list[0] || null; // se não especificou, pega a primeira ativa
    return list.find(m =>
      normalizeText(m.nome).includes(n) ||
      normalizeText(m.escopo_nome || '').includes(n)
    ) || list.find(m => m.status === 'ativa') || null;
  }

  function _saveMetas(arr) {
    writeJSON(modeKey('fly_metas_v1'), arr);
    dispatchUpdate({ entity: 'meta', action: 'update' });
  }

  function updateMeta(params, entities) {
    const list = readJSON(modeKey('fly_metas_v1'), []);
    const meta = _findMeta(params.name, params.escopo_nome);
    if (!meta) return { ok: false, msg: 'Chefe, não encontrei a meta. Crie uma primeiro.' };
    const novoAlvo = Number(params.alvo);
    if (!novoAlvo || novoAlvo <= 0) return { ok: false, msg: 'Chefe, qual o novo valor da meta?' };
    const idx = list.findIndex(m => m.id === meta.id);
    const oldAlvo = list[idx].alvo;
    list[idx].alvo = novoAlvo;
    list[idx].updated_at = new Date().toISOString();
    // Re-checa se ficou batida com novo alvo
    if (novoAlvo > 0 && list[idx].realizado >= novoAlvo && list[idx].status === 'ativa') {
      list[idx].status = 'batida';
    }
    _saveMetas(list);
    const fmt = list[idx].unidade === 'BRL' ? `R$ ${novoAlvo.toLocaleString('pt-BR')}` : novoAlvo;
    return { ok: true, msg: `Meta "${list[idx].nome}" ajustada de ${list[idx].unidade === 'BRL' ? 'R$ ' + oldAlvo.toLocaleString('pt-BR') : oldAlvo} → ${fmt}.`, data: list[idx] };
  }

  function adjustMeta(params, entities) {
    const list = readJSON(modeKey('fly_metas_v1'), []);
    const meta = _findMeta(params.name, params.escopo_nome);
    if (!meta) return { ok: false, msg: 'Chefe, não encontrei a meta.' };
    const idx = list.findIndex(m => m.id === meta.id);

    // Detecta direção pelo comando (entities.raw)
    const raw = normalizeText(entities.raw || '');
    const isUp   = /\b(aumenta|sobe|cresce|incrementa)\b/.test(raw);
    const isDown = /\b(diminui|reduz|baixa|corta)\b/.test(raw);
    const direction = params.direction || (isUp ? 'up' : (isDown ? 'down' : 'up'));

    // Detecta % no texto cru
    const pctMatch = raw.match(/(\d+(?:[.,]\d+)?)\s*%/);
    const valorMatch = raw.match(/(?:em|por|de|pra)\s+(\d+(?:[.,]\d{3})*(?:[.,]\d+)?)\s*(?:mil|k\b)?/);

    let novoAlvo;
    if (pctMatch) {
      const pct = parseFloat(pctMatch[1].replace(',', '.')) / 100;
      novoAlvo = direction === 'up' ? meta.alvo * (1 + pct) : meta.alvo * (1 - pct);
    } else if (params.sale_value) {
      novoAlvo = direction === 'up' ? meta.alvo + params.sale_value : meta.alvo - params.sale_value;
    } else {
      return { ok: false, msg: 'Chefe, em quanto ajustar? (Ex: "aumenta em 20%" ou "aumenta em 100 mil")' };
    }
    novoAlvo = Math.max(0, Math.round(novoAlvo));
    const oldAlvo = list[idx].alvo;
    list[idx].alvo = novoAlvo;
    list[idx].updated_at = new Date().toISOString();
    if (novoAlvo > 0 && list[idx].realizado >= novoAlvo && list[idx].status === 'ativa') list[idx].status = 'batida';
    _saveMetas(list);
    const fmt = list[idx].unidade === 'BRL' ? `R$ ${novoAlvo.toLocaleString('pt-BR')}` : novoAlvo;
    const oldFmt = list[idx].unidade === 'BRL' ? `R$ ${oldAlvo.toLocaleString('pt-BR')}` : oldAlvo;
    return { ok: true, msg: `Meta "${list[idx].nome}" ${direction === 'up' ? 'aumentada' : 'reduzida'}: ${oldFmt} → ${fmt}.`, data: list[idx] };
  }

  function pauseMeta(params, entities) {
    const list = readJSON(modeKey('fly_metas_v1'), []);
    const raw = normalizeText(entities.raw || '');
    // Special case: "arquiva metas batidas"
    if (/arquiv.*batida|batidas.*arquiv/.test(raw)) {
      let count = 0;
      list.forEach(m => { if (m.status === 'batida') { m.status = 'arquivada'; count++; } });
      _saveMetas(list);
      return { ok: true, msg: `${count} meta(s) batida(s) arquivada(s), Chefe.`, data: { count } };
    }
    const meta = _findMeta(params.name, params.escopo_nome);
    if (!meta) return { ok: false, msg: 'Chefe, qual meta?' };
    const idx = list.findIndex(m => m.id === meta.id);
    const novoStatus = /arquiv|encerr|finaliz/.test(raw) ? 'arquivada' : 'pausada';
    list[idx].status = novoStatus;
    list[idx].updated_at = new Date().toISOString();
    _saveMetas(list);
    return { ok: true, msg: `Meta "${list[idx].nome}" → status "${novoStatus}".`, data: list[idx] };
  }

  function projectMeta(params, entities) {
    const list = readJSON(modeKey('fly_metas_v1'), []);
    const meta = _findMeta(params.name, params.escopo_nome) || list.find(m => m.status === 'ativa');
    if (!meta || !meta.alvo) return { ok: false, msg: 'Chefe, sem meta ativa pra projetar.' };
    const inicio = new Date(meta.data_inicio || Date.now());
    const fim    = new Date(meta.data_fim    || Date.now());
    const hoje   = new Date();
    const totalDias    = Math.max(1, Math.round((fim - inicio) / (1000*60*60*24)));
    const diasPassados = Math.max(1, Math.round((hoje - inicio) / (1000*60*60*24)));
    const diasRestantes = Math.max(0, Math.round((fim - hoje) / (1000*60*60*24)));
    const realizado = meta.realizado || 0;
    const runRate = realizado / diasPassados; // por dia
    const projetado = realizado + (runRate * diasRestantes);
    const pctAtual = Math.round((realizado / meta.alvo) * 100);
    const pctProjetado = Math.round((projetado / meta.alvo) * 100);
    const fmt = (v) => meta.unidade === 'BRL' ? `R$ ${Math.round(v).toLocaleString('pt-BR')}` : Math.round(v);

    let recomendacao = '';
    if (pctProjetado >= 110) recomendacao = ` Vai bater com folga — considere AUMENTAR a meta em ${Math.round(pctProjetado - 100)}%.`;
    else if (pctProjetado >= 100) recomendacao = ` No ritmo certo pra bater no prazo. 🎯`;
    else if (pctProjetado >= 80) recomendacao = ` Quase lá. Acelera um pouco que bate.`;
    else if (pctProjetado >= 50) recomendacao = ` Em risco. Faltam ${diasRestantes}d e o ritmo atual leva só a ${pctProjetado}%.`;
    else recomendacao = ` ALERTA: ritmo muito baixo. Considere REDUZIR a meta ou plano de recuperação urgente.`;

    return {
      ok: true,
      msg: `Chefe, "${meta.nome}": ${fmt(realizado)} de ${fmt(meta.alvo)} (${pctAtual}%). Run rate: ${fmt(runRate)}/dia. Projeção em ${diasRestantes}d: ${fmt(projetado)} (${pctProjetado}%).${recomendacao}`,
      data: { meta, runRate, projetado, pctAtual, pctProjetado, diasRestantes },
    };
  }

  function queryMetaProgress(params, entities) {
    const list = readJSON(modeKey('fly_metas_v1'), []).filter(m => m.status === 'ativa');
    if (!list.length) return { ok: true, msg: 'Chefe, sem metas ativas no momento.' };
    const meta = params.name || params.escopo_nome ? _findMeta(params.name, params.escopo_nome) : null;
    if (meta) {
      const pct = meta.alvo ? Math.round((meta.realizado || 0) / meta.alvo * 100) : 0;
      const falta = Math.max(0, meta.alvo - (meta.realizado || 0));
      const fmt = meta.unidade === 'BRL' ? `R$ ${falta.toLocaleString('pt-BR')}` : falta;
      return { ok: true, msg: `Chefe, "${meta.nome}": ${pct}% atingido. Falta ${fmt} pra bater.`, data: meta };
    }
    const linhas = list.slice(0, 5).map(m => {
      const pct = m.alvo ? Math.round((m.realizado || 0) / m.alvo * 100) : 0;
      return `${m.nome}: ${pct}%`;
    }).join(' · ');
    return { ok: true, msg: `Chefe, ${list.length} meta(s) ativa(s) — ${linhas}`, data: { metas: list } };
  }

  /* ---------------------------------------------------------------
     STEP SYSTEM
  --------------------------------------------------------------- */
  const _stepListeners = [];

  function onStep(fn) {
    _stepListeners.push(fn);
    return () => { const i = _stepListeners.indexOf(fn); if (i >= 0) _stepListeners.splice(i, 1); };
  }

  function emitStep(step, status, detail) {
    for (const fn of _stepListeners) {
      try { fn({ step, status, detail }); } catch (e) {}
    }
  }

  /* ---------------------------------------------------------------
     EXECUTOR DE STEPS
  --------------------------------------------------------------- */
  async function runStep(step, entities, command) {
    emitStep(step, 'running', null);
    await new Promise(r => setTimeout(r, 180 + Math.random() * 120));

    const params = step.getParams(entities, command);
    const action = step.action;
    let result;

    // Ações internas do engine
    if (action === '__navigate') {
      const ok = navigateTo(params.module || entities.raw);
      result = { ok, msg: ok ? 'Navegação concluída.' : 'Módulo não encontrado. Tente: WAR, Cofre, Dashboard, CRM, Fly Cup.' };
    } else if (action === '__query_financial') {
      result = queryFinancial(params.period || 'month');
    } else if (action === '__query_count') {
      result = queryCount();
    } else if (action === '__query_top_product') {
      result = queryTopProduct();
    } else if (action === '__generate_report') {
      result = generateReport(params);
    } else if (action === 'update_product_metrics') {
      result = updateProductMetrics(params.product, params.sale_value);
    } else if (action === 'update_cockpit_metrics') {
      result = updateCockpitMetrics(params);
    } else if (action === 'create_task') {
      result = createTask(params);
    } else if (action === 'update_customer_stage') {
      result = updateCustomerStage(params);
    } else if (action === 'update_customer_field') {
      result = updateCustomerField(params);
    } else if (action === 'create_james_log') {
      // Log é criado ao final da operação completa — skip aqui
      result = { ok: true, msg: 'Log registrado.' };

    /* ── Connection Registry queries ── */
    } else if (action === '__query_panel_outgoing') {
      result = describeOutgoing(params.panel || extractPanelName(entities.raw));
    } else if (action === '__query_panel_incoming') {
      result = describeIncoming(params.panel || extractPanelName(entities.raw));
    } else if (action === '__query_panel_connections') {
      result = describeConnections(params.panel || extractPanelName(entities.raw));
    } else if (action === '__query_panel_suggestions') {
      result = describeSuggestions(params.panel || extractPanelName(entities.raw));

    /* ── Metas (alterar, ajustar, pausar, projetar) ── */
    } else if (action === '__update_meta') {
      result = updateMeta(params, entities);
    } else if (action === '__adjust_meta') {
      result = adjustMeta(params, entities);
    } else if (action === '__pause_meta') {
      result = pauseMeta(params, entities);
    } else if (action === '__project_meta') {
      result = projectMeta(params, entities);
    } else if (action === '__query_meta_progress') {
      result = queryMetaProgress(params, entities);

    /* ── Voz teste ── */
    } else if (action === '__test_voice') {
      const provider = window.__jamesVoiceEleven ? 'ElevenLabs (voz oficial)' : 'navegador (fallback)';
      result = { ok: true, msg: `Fale comigo, Chefe. James está online. Voz: ${provider}.` };

    /* ── Reconcile handlers ── */
    } else if (action === '__preview_reconcile') {
      const dry = window.__flyReconcile?.reconcileEverything?.({ dryRun: true });
      const legacy = dry?.legacy || { products_scanned: 0 };
      const sel = dry?.sellers || {}, inf = dry?.influencers || {};
      result = { ok: true, msg: `Chefe, simulação: ${legacy.products_scanned} produto(s) varridos. Importaria ${legacy.sellers_created || 0} vendedor(es), ${legacy.influencers_created || 0} influencer(s), ${legacy.customers_created || 0} cliente(s), ${legacy.metas_created || 0} meta(s). Reconciliação atribuiria ${sel.matched || 0} vendas a vendedores e ${inf.matched || 0} vendas a influencers. Quer que eu execute? Diga "reconcilia tudo".`, data: dry };
    } else if (action === '__reconcile_legacy') {
      result = window.__flyReconcile?.reconcileLegacyProducts?.() || { ok: false, msg: 'Reconciliador não disponível.' };
      if (!result.ok && !result.products_scanned) {
        result = { ok: true, msg: 'Sem dados legados pra importar.' };
      } else {
        result = { ok: true, msg: `Importação: +${result.sellers_created || 0} vendedor(es), +${result.influencers_created || 0} influencer(s), +${result.customers_created || 0} cliente(s), +${result.metas_created || 0} meta(s).`, data: result };
      }
    } else if (action === '__reconcile_sellers') {
      const r = window.__flyReconcile?.reconcileSellers?.() || {};
      result = { ok: true, msg: `${r.matched || 0} venda(s) atribuída(s) a ${r.sellersUpdated || 0} vendedor(es).`, data: r };
    } else if (action === '__reconcile_influencers') {
      const r = window.__flyReconcile?.reconcileInfluencers?.() || {};
      result = { ok: true, msg: `${r.matched || 0} venda(s) atribuída(s) a ${r.influencersUpdated || 0} influencer(s).`, data: r };
    } else if (action === '__reconcile_metas') {
      const r = window.__flyReconcile?.reconcileMetas?.() || {};
      result = { ok: true, msg: `${r.metasUpdated || 0} meta(s) recalculada(s).`, data: r };

    /* ── Alimentação / Brazilian Meal / Restaurantes ── */
    } else if (action === 'pedido_add') {
      const api = window.__flyAlimentacao;
      if (api) { result = api.createPedido({cliente:params.cliente,prato:params.prato,hotel:params.hotel,pacote:params.pacote,horario:params.horario,dataRefeicao:params.dataRefeicao}); }
      else result = {ok:false,msg:'Módulo de alimentação não disponível.'};
    } else if (action === 'pedido_list' || action === 'pedido_query') {
      const api = window.__flyAlimentacao;
      if (api) {
        let list = api.pedidos();
        if (params.pacote) list = list.filter(p=>p.pacote===params.pacote);
        if (params.data) list = list.filter(p=>(p.dataRefeicao||'').slice(0,10)===params.data);
        if (params.status) list = list.filter(p=>p.statusPedido===params.status);
        const today = new Date().toISOString().slice(0,10);
        if (!params.data && !params.pacote && !params.status) list = list.filter(p=>(p.dataRefeicao||'').slice(0,10)===today);
        result = {ok:true,msg:`Chefe, encontrei ${list.length} pedido(s).${list.slice(0,5).map(p=>`\n• ${p.cliente||'?'} → ${p.prato||'?'} (${p.statusPedido||'?'})`).join('')}${list.length>5?'\n…e mais '+(list.length-5):''}`,data:list};
      } else result = {ok:false,msg:'Módulo de alimentação não disponível.'};
    } else if (action === 'pedido_edit') {
      result = {ok:true,msg:'Chefe, use o painel da Central de Alimentação para editar o pedido diretamente.'};
    } else if (action === 'pedido_delete') {
      result = {ok:true,msg:'Chefe, para cancelar um pedido, acesse a Central de Alimentação e altere o status para "Cancelado".'};
    } else if (action === 'pedido_upsell') {
      result = {ok:true,msg:`Chefe, upsell "${params.item||'?'}" anotado. Edite o pedido na Central de Alimentação para registrar o valor.`};
    } else if (action === 'prato_add') {
      const api = window.__flyAlimentacao;
      if (api) { result = api.createPrato({nome:params.nome}); }
      else result = {ok:false,msg:'Módulo de alimentação não disponível.'};
    } else if (action === 'prato_query') {
      const api = window.__flyAlimentacao;
      if (api) {
        const list = api.pratos();
        const disp = list.filter(p=>p.status==='disponivel');
        result = {ok:true,msg:`Chefe, temos ${list.length} prato(s) no cardápio (${disp.length} disponíveis).${list.slice(0,5).map(p=>`\n• ${p.nome||'?'} — ${p.categoria||'?'} (${p.status||'?'})`).join('')}`};
      } else result = {ok:false,msg:'Módulo de alimentação não disponível.'};
    } else if (action === 'restaurante_add') {
      const api = window.__flyAlimentacao;
      if (api) { result = api.createRestaurante({nome:params.nome}); }
      else result = {ok:false,msg:'Módulo de alimentação não disponível.'};
    } else if (action === 'restaurante_query' || action === 'restaurante_filter') {
      const api = window.__flyAlimentacao;
      if (api) {
        let list = api.restaurantes();
        if (params.q) { const q=params.q.toLowerCase(); list = list.filter(r=>(r.nome+r.tipoCozinha+r.regiao).toLowerCase().includes(q)); }
        result = {ok:true,msg:`Chefe, encontrei ${list.length} restaurante(s).${list.slice(0,5).map(r=>`\n• ${r.nome||'?'} — ${r.tipoCozinha||'?'} (${r.faixaPreco||'?'}) ${r.isParceiro?'⭐ Parceiro':''}`).join('')}${list.length>5?'\n…e mais '+(list.length-5):''}`,data:list};
      } else result = {ok:false,msg:'Módulo de alimentação não disponível.'};
    } else if (action === 'alimentacao_custo') {
      const api = window.__flyAlimentacao;
      if (api) {
        const s = api.summary();
        let list = api.pedidos();
        if (params.pacote) list = list.filter(p=>p.pacote===params.pacote);
        const custo = list.reduce((s,p)=>s+(Number(p.custoBase)||0),0);
        const upsell = list.reduce((s,p)=>s+(Number(p.valorUpsell)||0),0);
        result = {ok:true,msg:`Chefe, custo de alimentação${params.pacote?' do '+params.pacote:' total'}: R$ ${custo.toLocaleString('pt-BR')}.\nUpsell gerado: R$ ${upsell.toLocaleString('pt-BR')}.\nTotal pedidos: ${list.length}.`};
      } else result = {ok:false,msg:'Módulo de alimentação não disponível.'};
    } else if (action === 'logistica_query') {
      result = {ok:true,msg:'Chefe, acesse a aba Logística de Entrega na Central de Alimentação pra ver rotas, tempos e hotéis atendidos.'};
    } else if (action === 'producao_query') {
      const api = window.__flyAlimentacao;
      if (api) {
        const data = params.data || new Date(Date.now()+86400000).toISOString().slice(0,10);
        const list = api.pedidos().filter(p=>(p.dataRefeicao||'').slice(0,10)===data && !['entregue','cancelado'].includes(p.statusPedido));
        const pratos = {};
        list.forEach(p=>{ if(p.prato) pratos[p.prato]=(pratos[p.prato]||0)+(Number(p.quantidade)||1); });
        result = {ok:true,msg:`Chefe, lista de produção para ${data}:\n${Object.entries(pratos).map(([k,v])=>`• ${k}: ${v} unidade(s)`).join('\n')||'Nenhum pedido pendente.'}\nTotal: ${list.length} pedido(s).`};
      } else result = {ok:false,msg:'Módulo de alimentação não disponível.'};

    /* ── TRANSPORTE execution handlers ── */
    } else if (action === 'transporte_corrida_add') {
      const api = window.__flyTransporte;
      if (api) {
        const r = api.createCorrida(params);
        result = r;
      } else result = {ok:false,msg:'Módulo de transporte não disponível.'};
    } else if (action === 'transporte_corrida_list') {
      const api = window.__flyTransporte;
      if (api) {
        let list = api.corridas();
        if (params.periodo === 'hoje') { const h=new Date().toISOString().slice(0,10); list=list.filter(c=>c.data===h); }
        else if (params.periodo === 'amanha') { const d=new Date();d.setDate(d.getDate()+1);const a=d.toISOString().slice(0,10);list=list.filter(c=>c.data===a);}
        if (params.pacote) list=list.filter(c=>c.pacote===params.pacote);
        result = {ok:true,msg:`Chefe, ${list.length} corrida(s) encontrada(s).\n${list.slice(0,5).map(c=>`• ${c.cliente||'—'} → ${c.destino||'—'} (${c.data||'—'} ${c.horario||''}) — ${c.custeadoFly!==false?'Fly paga':'Cliente paga'}`).join('\n')}`};
      } else result = {ok:false,msg:'Módulo de transporte não disponível.'};
    } else if (action === 'transporte_custo') {
      const api = window.__flyTransporte;
      if (api) {
        const s = api.summary();
        let msg = `Chefe, resumo de custos de transporte:\n• Táxis: R$ ${s.custoTotalCorridas}\n• Carros: R$ ${s.custoTotalCarros}\n• Supercarros: R$ ${s.custoTotalSupercarros}\n• Total: R$ ${s.custoTotalCorridas+s.custoTotalCarros+s.custoTotalSupercarros}`;
        if (params.pacote) msg += `\n\nFiltro por pacote "${params.pacote}" — acesse a aba Custos e Performance pra ver detalhamento.`;
        result = {ok:true,msg};
      } else result = {ok:false,msg:'Módulo de transporte não disponível.'};
    } else if (action === 'transporte_carro_add') {
      result = {ok:true,msg:`Chefe, para adicionar o carro ${params.modelo||''} ${params.marca||''}, use o botão "+ Adicionar Carro" na Central de Transporte. Vou te levar lá.`};
    } else if (action === 'transporte_carro_query') {
      const api = window.__flyTransporte;
      if (api) {
        let list = api.carros();
        if (params.pacote) list=list.filter(c=>c.pacote===params.pacote);
        if (params.status) list=list.filter(c=>c.status===params.status);
        result = {ok:true,msg:`Chefe, ${list.length} carro(s):\n${list.slice(0,5).map(c=>`• ${c.marca||''} ${c.modelo||'—'} — ${c.locadora||'—'} — ${c.pacote||'—'} — R$ ${c.custoTotal||0}/total`).join('\n')||'Nenhum carro cadastrado.'}`};
      } else result = {ok:false,msg:'Módulo de transporte não disponível.'};
    } else if (action === 'transporte_supercarro_add') {
      result = {ok:true,msg:`Chefe, para adicionar o supercarro ${params.marca||''} ${params.modelo||''}, use o botão "+ Adicionar Supercarro" na Central de Transporte.`};
    } else if (action === 'transporte_supercarro_query') {
      const api = window.__flyTransporte;
      if (api) {
        let list = api.supercarros();
        if (params.pacote) list=list.filter(c=>c.pacote===params.pacote);
        result = {ok:true,msg:`Chefe, ${list.length} supercarro(s):\n${list.slice(0,5).map(c=>`• ${c.marca||''} ${c.modelo||'—'} — ${c.locadora||'—'} — R$ ${c.diaria||0}/dia — ${c.status||'—'}`).join('\n')||'Nenhum supercarro cadastrado.'}`};
      } else result = {ok:false,msg:'Módulo de transporte não disponível.'};
    } else if (action === 'transporte_comparar') {
      const api = window.__flyTransporte;
      if (api) {
        const supers = api.supercarros();
        if (supers.length >= 2) {
          result = {ok:true,msg:`Chefe, comparação de supercarros:\n${supers.map(c=>`• ${c.marca||''} ${c.modelo||'—'}: diária R$ ${c.diaria||0}, caução R$ ${c.caucao||0}, total R$ ${c.custoTotal||0}`).join('\n')}`};
        } else result = {ok:true,msg:'Chefe, preciso de pelo menos 2 supercarros cadastrados para comparar.'};
      } else result = {ok:false,msg:'Módulo de transporte não disponível.'};
    } else if (action === 'transporte_comprovante') {
      const api = window.__flyTransporte;
      if (api) {
        const sem = api.corridas().filter(c=>!c.comprovante&&['concluido','pago','comprovante-pendente'].includes(c.status));
        result = {ok:true,msg:`Chefe, ${sem.length} corrida(s) sem comprovante:\n${sem.slice(0,5).map(c=>`• ${c.cliente||'—'} — ${c.data||'—'} — ${c.destino||'—'}`).join('\n')||'Todas as corridas têm comprovante!'}`};
      } else result = {ok:false,msg:'Módulo de transporte não disponível.'};
    } else if (action === 'transporte_gasolina') {
      result = {ok:true,msg:`Chefe, para calcular gasolina de ${params.modelo||'um carro'} por ${params.dias||7} dias, acesse o carro na aba Carros > Gasolina e Custos.`};
    } else if (action === 'transporte_fora_regra') {
      const api = window.__flyTransporte;
      if (api) {
        const fora = api.corridas().filter(c=>c.status==='fora-da-regra'||c.custeadoFly===false);
        result = {ok:true,msg:`Chefe, ${fora.length} corrida(s) fora da regra Fly:\n${fora.slice(0,5).map(c=>`• ${c.cliente||'—'} → ${c.destino||'—'} (${c.regraAplicada||'sem regra definida'})`).join('\n')||'Nenhuma corrida fora da regra!'}`};
      } else result = {ok:false,msg:'Módulo de transporte não disponível.'};
    } else if (action === 'transporte_rota_query') {
      result = {ok:true,msg:'Chefe, acesse a aba Rotas na Central de Transporte pra ver todas as rotas cadastradas.'};
    } else if (action === 'transporte_fornecedor') {
      result = {ok:true,msg:'Chefe, acesse a aba Fornecedores na Central de Transporte pra ver locadoras, motoristas e parceiros.'};
    } else if (action === 'transporte_por_pacote') {
      result = {ok:true,msg:`Chefe, acesse a aba "Transporte por Pacote" na Central de Transporte pra ver custos e veículos de ${params.pacote||'cada pacote'}.`};

    /* ── WELCOME EVENT execution handlers ── */
    } else if (action === 'welcome_event_criar') {
      result = {ok:true,msg:`Chefe, para criar um Welcome Event${params.cidade?' em '+params.cidade:''}${params.data?' no dia '+params.data:''}, use o botão "+ Novo Evento" no módulo Welcome Event. Vou te levar lá.`};
    } else if (action === 'welcome_event_clientes') {
      const api = window.__flyWelcomeEvent;
      if (api) {
        const clientes = api.clientes;
        const confirmados = clientes.filter(c=>c.status==='confirmado'||c.status==='compareceu');
        let msg = `Chefe, ${clientes.length} cliente(s) no evento, ${confirmados.length} confirmado(s).\n`;
        if (params.pacote) { const filtro = clientes.filter(c=>c.pacote===params.pacote); msg += `Pacote "${params.pacote}": ${filtro.length} cliente(s).\n`; }
        msg += clientes.slice(0,5).map(c=>`• ${c.nome||'—'} — ${c.pacote||'—'} — ${c.status||'—'}`).join('\n');
        result = {ok:true,msg};
      } else result = {ok:false,msg:'Módulo Welcome Event não disponível.'};
    } else if (action === 'welcome_event_kits') {
      const api = window.__flyWelcomeEvent;
      if (api) {
        const clientes = api.clientes;
        const precisam = clientes.filter(c=>c.status!=='nao-compareceu'&&c.status!=='cancelado'&&!c.kitEntregue);
        const entregues = clientes.filter(c=>c.kitEntregue);
        result = {ok:true,msg:`Chefe, kits do Welcome Event:\n• Necessários: ${precisam.length}\n• Já entregues: ${entregues.length}\n• Total de clientes: ${clientes.length}`};
      } else result = {ok:false,msg:'Módulo Welcome Event não disponível.'};
    } else if (action === 'welcome_event_checklist') {
      const api = window.__flyWelcomeEvent;
      if (api && api.summary) {
        const s = api.summary();
        result = {ok:true,msg:`Chefe, acesse a aba "Montagem" no Welcome Event pra ver o checklist completo de montagem do evento.`};
      } else result = {ok:false,msg:'Módulo Welcome Event não disponível.'};
    } else if (action === 'welcome_event_fornecedores') {
      const api = window.__flyWelcomeEvent;
      if (api && api.summary) {
        result = {ok:true,msg:'Chefe, acesse a aba "Fornecedores" no Welcome Event pra ver todos os fornecedores do evento e seus status.'};
      } else result = {ok:false,msg:'Módulo Welcome Event não disponível.'};
    } else if (action === 'welcome_event_custo') {
      const api = window.__flyWelcomeEvent;
      if (api && api.summary) {
        const s = api.summary();
        result = {ok:true,msg:`Chefe, resumo de custos do Welcome Event:\n• Custo total: R$ ${(s.custoTotal||0).toLocaleString('pt-BR')}\n• Receita upsells: R$ ${(s.receitaUpsell||0).toLocaleString('pt-BR')}\n• Clientes confirmados: ${s.clientesConfirmados}`};
      } else result = {ok:false,msg:'Módulo Welcome Event não disponível.'};
    } else if (action === 'welcome_event_upsell') {
      const api = window.__flyWelcomeEvent;
      if (api) {
        const ups = api.upsells;
        const vendidos = ups.filter(u=>u.statusPgto==='comprou'||u.statusPgto==='pago');
        const receita = vendidos.reduce((s,u)=>s+Number(u.valor||0),0);
        let msg = `Chefe, upsells do Welcome Event:\n• Total: ${ups.length}\n• Vendidos: ${vendidos.length}\n• Receita: R$ ${receita.toLocaleString('pt-BR')}`;
        if (params.produto) { const filtro = ups.filter(u=>u.produto===params.produto); msg += `\n\nProduto "${params.produto}": ${filtro.length} registros.`; }
        result = {ok:true,msg};
      } else result = {ok:false,msg:'Módulo Welcome Event não disponível.'};
    } else if (action === 'welcome_event_relatorio') {
      const api = window.__flyWelcomeEvent;
      if (api && api.summary) {
        const s = api.summary();
        result = {ok:true,msg:`Chefe, relatório Welcome Event:\n• Eventos: ${s.totalEventos}\n• Clientes confirmados: ${s.clientesConfirmados}\n• Custo total: R$ ${(s.custoTotal||0).toLocaleString('pt-BR')}\n• Receita upsells: R$ ${(s.receitaUpsell||0).toLocaleString('pt-BR')}\n• ROI: ${s.custoTotal?Math.round((s.receitaUpsell-s.custoTotal)/s.custoTotal*100):0}%`};
      } else result = {ok:false,msg:'Módulo Welcome Event não disponível.'};

    } else if (window.__jamesActions?.execute) {
      result = window.__jamesActions.execute(action, params);
    } else {
      result = { ok: false, msg: `Ação "${action}" não disponível.` };
    }

    const status = result?.ok !== false ? 'success' : 'error';
    emitStep(step, status, result?.msg);
    return { ...result, stepId: step.id };
  }

  /* ---------------------------------------------------------------
     FALLBACK LOCAL (sem IA) — responde com contexto do ecossistema
  --------------------------------------------------------------- */
  function _buildLocalFallback(command) {
    const norm = (command || '').toLowerCase().trim();
    const sug = [
      'Cria uma atração nova',
      'Lista as atrações',
      'Adiciona hotel novo',
      'Lista os hotéis',
      'Registra venda da atração',
    ];

    // Saudações
    if (/^(oi|ol[áa]|e a[ií]|fala|salve|bom dia|boa tarde|boa noite|hey|hi)\b/.test(norm)) {
      return {
        type: 'executed',
        text: 'Fala, Chefe! 🎯 Tô online e pronto. Posso criar atrações, registrar vendas, listar pacotes, consultar margens e muito mais. O que precisa?',
        suggestions: sug,
      };
    }

    // Ajuda / o que faz
    if (/\b(ajuda|help|o que (voc[eê]|vc|tu) faz|como funciona|comandos|menu)\b/.test(norm)) {
      return {
        type: 'executed',
        text: 'Chefe, aqui vai o que sei fazer agora:\n\n'
          + '🎯 **Atrações**: "cria atração Jet Ski", "edita atração X", "remove atração Y", "lista atrações"\n'
          + '🏨 **Hospedagem**: "adiciona hotel Atlantis", "lista hotéis", "cria reserva no hotel X", "quantos hotéis temos"\n'
          + '💰 **Vendas**: "registra venda da atração Z", "quantas vendas esse mês"\n'
          + '📊 **Consultas**: "quantas atrações temos", "quais atrações de deserto", "maior margem"\n'
          + '📦 **Pacotes**: "vincula atração ao pacote Dubai Explorer"\n\n'
          + 'Manda ver! 💪',
        suggestions: sug,
      };
    }

    // Referência a vendas genéricas
    if (/\b(venda|vendas|faturamento|receita|lucro)\b/.test(norm) && !/atra[cç]/.test(norm)) {
      const api = window.__flyAtracoes;
      if (api) {
        const s = api.summary();
        return {
          type: 'executed',
          text: `Chefe, no portfólio de atrações temos ${s.total} cadastrada${s.total!==1?'s':''}, ${s.ativas} ativa${s.ativas!==1?'s':''}. Use "registra venda da atração [nome]" pra lançar uma venda, ou "lista atrações" pra ver o portfólio.`,
          suggestions: ['Registra venda da atração', 'Lista as atrações', 'Quantas atrações temos'],
        };
      }
    }

    // Referência a margem / preço
    if (/\b(margem|pre[cç]o|custo|markup|lucro)\b/.test(norm)) {
      return {
        type: 'executed',
        text: 'Chefe, pra consultar margens, use "quais atrações têm maior margem" ou "lista atrações". Cada card mostra custo, venda, mercado e margem em R$ e %. Quer que eu liste?',
        suggestions: ['Lista as atrações', 'Quais atrações têm maior margem', 'Quantas atrações temos'],
      };
    }

    // Referência a fornecedor
    if (/\b(fornecedor|parceiro|supplier|contato|whatsapp)\b/.test(norm)) {
      return {
        type: 'executed',
        text: 'Chefe, os fornecedores estão na aba "Fornecedores" do painel de atrações. Cada atração tem fornecedor, contato, WhatsApp, e-mail e status da parceria. Quer que eu liste as atrações?',
        suggestions: ['Lista as atrações', 'Cria uma atração nova'],
      };
    }

    // Referência a pacote
    if (/\b(pacote|dubai|explorer|family|gta|maldivas)\b/.test(norm) && !/atra[cç]/.test(norm)) {
      return {
        type: 'executed',
        text: 'Chefe, os pacotes estão na aba "Por Pacote" do painel de atrações. Posso vincular uma atração a um pacote — ex: "vincula jet ski ao pacote Dubai Explorer". O que precisa?',
        suggestions: ['Lista as atrações', 'Vincula atração ao pacote'],
      };
    }

    // Status / como está
    if (/\b(status|como (est[áa]|tamo)|resumo|overview|dashboard)\b/.test(norm)) {
      const api = window.__flyAtracoes;
      if (api) {
        const s = api.summary();
        const alerts = api.alerts();
        return {
          type: 'executed',
          text: `Chefe, resumo rápido:\n🎯 ${s.total} atrações (${s.ativas} ativas)\n📦 ${s.emPacotes} em pacotes\n📸 ${s.conteudos} com mídia\n🚨 ${alerts.length} alertas pendentes\n${s.topLucro ? '🏆 Top lucro: ' + s.topLucro.nome : ''}\n\nQuer mais detalhes?`,
          suggestions: sug,
        };
      }
    }

    // Referência a alimentação / comida / restaurante / pedido
    if (/\b(comida|refei[cç][ãa]o|pedido|brazilian\s*meal|card[áa]pio|prato|restaurante|alimenta[cç][ãa]o|entrega|cozinha|upsell|logistica)\b/.test(norm) && !/atra[cç]/.test(norm) && !/hotel/.test(norm)) {
      const api = window.__flyAlimentacao;
      if (api) {
        const s = api.summary();
        return {
          type: 'executed',
          text: `Chefe, na Central de Alimentação temos ${s.totalPedidos} pedido(s), ${s.totalPratos} prato(s) no cardápio e ${s.totalRestaurantes} restaurante(s) cadastrado(s) (${s.parceiros} parceiro(s)). Pedidos hoje: ${s.pedidosHoje}. Use "cria pedido" ou "mostra pedidos de hoje" pra começar.`,
          suggestions: ['Cria um pedido', 'Mostra pedidos de hoje', 'Mostra o cardápio', 'Restaurantes parceiros', 'Custo de alimentação'],
        };
      }
      return {
        type: 'executed',
        text: 'Chefe, a Central de Alimentação está disponível! Posso criar pedidos, gerenciar cardápio, cadastrar restaurantes e controlar logística de entrega. Use "cria pedido" pra começar.',
        suggestions: ['Cria um pedido', 'Adiciona prato', 'Adiciona restaurante'],
      };
    }

    // Referência a hotel / hospedagem
    if (/\b(hotel|hot[ée]is|pousada|resort|hostel|hospedagem|di[áa]ria|reserva)\b/.test(norm) && !/atra[cç]/.test(norm)) {
      const api = window.__flyHospedagem;
      if (api) {
        const s = api.summary();
        return {
          type: 'executed',
          text: `Chefe, no módulo de hospedagem temos ${s.total} hot${s.total!==1?'éis':'el'} cadastrado${s.total!==1?'s':''}, ${s.ativos} ativo${s.ativos!==1?'s':''}. Diária média B2B: R$ ${(s.mediaB2B||0).toFixed(0)}. Use "adiciona hotel [nome]" pra cadastrar, ou "lista hotéis" pra ver todos.`,
          suggestions: ['Adiciona hotel novo', 'Lista os hotéis', 'Cria uma reserva', 'Quantos hotéis temos'],
        };
      }
      return {
        type: 'executed',
        text: 'Chefe, o módulo de hospedagem está disponível! Posso cadastrar hotéis, criar reservas, consultar diárias e vincular a pacotes. Use "adiciona hotel [nome]" pra começar.',
        suggestions: ['Adiciona hotel novo', 'Lista os hotéis', 'Ajuda'],
      };
    }

    // Genérico — resposta útil ao invés de "modo simulado"
    return {
      type: 'executed',
      text: 'Chefe, não entendi bem esse comando, mas estou 100% operacional! 🎯 Posso criar/editar/remover atrações, gerenciar hotéis/hospedagem, registrar vendas, consultar margens e muito mais. Diz "ajuda" pra ver os comandos disponíveis.',
      suggestions: sug,
    };
  }

  /* ---------------------------------------------------------------
     PROCESSADOR PRINCIPAL
  --------------------------------------------------------------- */
  let _pendingOp = null;

  async function process(command) {
    if (!command || !command.trim()) return null;

    const parser = window.__jamesIntentParser;

    // ── Operação pendente: confirmação, cancelamento, correção, ou preenchimento de info ──
    if (_pendingOp) {
      const norm = normalizeText(command);

      // Sim → executa
      if (/\b(sim|confirma|confirmar|pode|vai|ok|certo|isso|feito|executa|bora|manda|tamo)\b/.test(norm)
          && _pendingOp.parsed?.subtype // não confirma se ainda está no needs_info inicial
          && !_pendingOp.awaitingInfo) {
        return await executeConfirmed();
      }

      // Não → cancela
      if (/^\s*(nao|n[aã]o|cancela|cancelar|para|desiste|errado|esquece|ignora)\b/.test(norm)) {
        _pendingOp = null;
        return { type: 'cancelled', text: 'Certo, Chefe. Operação cancelada.' };
      }

      // Extrai correções/dados novos da resposta
      const correction = extractEntities(command, {});
      const correctionKeys = Object.keys(correction).filter(
        k => k !== 'raw' && k !== 'period' && correction[k] !== null && correction[k] !== undefined
      );

      // Se o usuário deu uma resposta crua (ex: "Adrian", "Dubai Explorer"), tenta inferir pelo contexto
      // Quando estamos aguardando info de uma chave específica (awaitingInfo), interpretamos o input bruto
      if (_pendingOp.awaitingInfo && correctionKeys.length === 0) {
        const trimmed = command.trim();
        if (trimmed && trimmed.length > 1) {
          const key = _pendingOp.awaitingInfo;
          if (key === 'client_name') _pendingOp.entities.client_name = titleCase(trimmed);
          else if (key === 'product_name') _pendingOp.entities.product_name = normalizeProduct(trimmed) || titleCase(trimmed);
          else if (key === 'sale_value') {
            const v = extractValue(trimmed) || parseFloat(trimmed.replace(/[^\d.,]/g, '').replace(',', '.'));
            if (v) _pendingOp.entities.sale_value = v;
          }
          else if (key === 'atr_nome') _pendingOp.entities.atr_nome = titleCase(trimmed);
          mergeContext(_pendingOp.entities);
        }
      } else if (correctionKeys.length > 0) {
        Object.assign(_pendingOp.entities, correction);
        mergeContext(_pendingOp.entities);
      }

      // Re-checa se ainda faltam entidades obrigatórias
      const stillMissing = getMissingRequired(_pendingOp.parsed.subtype, _pendingOp.entities);
      if (stillMissing.length > 0) {
        _pendingOp.awaitingInfo = stillMissing[0].key;
        return {
          type: 'needs_info',
          text: stillMissing[0].question,
          missingKey: stillMissing[0].key,
          entities: _pendingOp.entities,
        };
      }

      // Tudo preenchido — re-planeja e pede confirmação (se a intenção requerer)
      _pendingOp.plan = planActions(_pendingOp.parsed, _pendingOp.entities);
      _pendingOp.awaitingInfo = null;
      if (_pendingOp.plan.requiresConfirmation) {
        return {
          type: 'confirmation_request',
          text: buildConfirmationText(_pendingOp.parsed.subtype, _pendingOp.entities),
          entities: _pendingOp.entities,
          plan: _pendingOp.plan,
        };
      }
      // Não requer confirmação → executa direto
      return await executeConfirmed();
    }

    // ── Parse de intenção ──
    const parsed = parser
      ? parser.parseIntent(command)
      : { type: 'unknown', subtype: null, confidence: 0, category: 'unknown', requiresConfirmation: false };

    // Intenção desconhecida ou pergunta livre → resposta local inteligente
    // NUNCA retorna null — garante que James NUNCA cai em "modo simulado"
    if (!parsed.subtype || parsed.type === 'unknown' || (parsed.type === 'query' && parsed.subtype === 'free_question')) {
      return _buildLocalFallback(command);
    }

    // ── Extração de entidades ──
    let entities = extractEntities(command, parsed);
    entities = resolveWithContext(entities);
    mergeContext(entities);

    // ── Entidades obrigatórias faltando? ──
    const missing = getMissingRequired(parsed.subtype, entities);
    if (missing.length > 0) {
      _pendingOp = {
        command, parsed, entities,
        plan: planActions(parsed, entities),
        awaitingInfo: missing[0].key,
      };
      return { type: 'needs_info', text: missing[0].question, missingKey: missing[0].key, entities };
    }

    // Plano de ação
    const plan = planActions(parsed, entities);

    // NAVEGAÇÃO: executa direto, sem confirmação
    if (parsed.subtype === 'open_module') {
      const ok = navigateTo(command.replace(/^(james[,\s]+)?/i, '')
        .replace(/^(abre|abra|abrir|vai|ir|leva|mostra|mostrar)\s+(?:o\s+|a\s+|pro?\s+|pra\s+|para\s+)?/i, '').trim());
      createLog(command, parsed, entities, plan, [{ ok }], 'completed');
      return {
        type: 'executed',
        text: ok ? 'Abrindo, Chefe.' : 'Chefe, não encontrei esse módulo. Tente: WAR, Cofre, Dashboard, CRM, Fly Cup.',
        steps: [],
        suggestions: [],
      };
    }

    // QUERIES / RELATÓRIOS: executa direto
    if (['query', 'report'].includes(parsed.type)) {
      const results = [];
      for (const step of plan.steps) {
        const r = await runStep(step, entities, command);
        results.push(r);
      }
      const responseText = results.find(r => r?.msg)?.msg || buildResponseText(parsed.subtype, entities, results);
      createLog(command, parsed, entities, plan, results, 'completed');
      return {
        type: 'executed',
        text: responseText,
        steps: plan.steps.map((s, i) => ({ ...s, status: results[i]?.ok !== false ? 'success' : 'error' })),
        suggestions: generateSuggestions(parsed.subtype, entities),
        data: results[0]?.data,
      };
    }

    // ATRAÇÕES: executa direto (add/edit/list/query/find sem confirmação, delete com)
    if (parsed.type === 'atracao') {
      // Delete requer confirmação
      if (plan.requiresConfirmation) {
        _pendingOp = { command, parsed, entities, plan };
        return {
          type: 'confirmation_request',
          text: buildConfirmationText(parsed.subtype, entities),
          entities, plan,
        };
      }
      const results = [];
      for (const step of plan.steps) {
        const r = await runStep(step, entities, command);
        results.push(r);
      }
      createLog(command, parsed, entities, plan, results, 'completed');
      return {
        type: 'executed',
        text: buildResponseText(parsed.subtype, entities, results),
        steps: plan.steps.map((s, i) => ({ ...s, status: results[i]?.ok !== false ? 'success' : 'error' })),
        suggestions: generateSuggestions(parsed.subtype, entities),
        data: results[0]?.data,
      };
    }

    // TAREFAS: executa direto
    if (parsed.type === 'task') {
      const results = [];
      for (const step of plan.steps) {
        const r = await runStep(step, entities, command);
        results.push(r);
      }
      createLog(command, parsed, entities, plan, results, 'completed');
      return {
        type: 'executed',
        text: buildResponseText(parsed.subtype, entities, results),
        steps: plan.steps.map((s, i) => ({ ...s, status: results[i]?.ok !== false ? 'success' : 'error' })),
        suggestions: [],
      };
    }

    // AÇÕES QUE PRECISAM DE CONFIRMAÇÃO
    if (plan.requiresConfirmation) {
      _pendingOp = { command, parsed, entities, plan };
      return {
        type: 'confirmation_request',
        text: buildConfirmationText(parsed.subtype, entities),
        entities,
        plan,
      };
    }

    // AÇÕES SEGURAS: executa direto
    const results = [];
    for (const step of plan.steps) {
      const r = await runStep(step, entities, command);
      results.push(r);
    }
    createLog(command, parsed, entities, plan, results, 'completed');
    return {
      type: 'executed',
      text: buildResponseText(parsed.subtype, entities, results),
      steps: plan.steps.map((s, i) => ({ ...s, status: results[i]?.ok !== false ? 'success' : 'error' })),
      suggestions: generateSuggestions(parsed.subtype, entities),
    };
  }

  async function executeConfirmed() {
    if (!_pendingOp) return null;
    const { command, parsed, entities, plan } = _pendingOp;
    _pendingOp = null;

    // Emite estado inicial de todos os steps
    for (const step of plan.steps) emitStep(step, 'pending', null);

    const results = [];
    for (const step of plan.steps) {
      const r = await runStep(step, entities, command);
      results.push(r);
    }

    createLog(command, parsed, entities, plan, results, 'completed');
    return {
      type: 'executed',
      text: buildResponseText(plan.subtype || parsed.subtype, entities, results),
      steps: plan.steps.map((s, i) => ({ ...s, status: results[i]?.ok !== false ? 'success' : 'error' })),
      suggestions: generateSuggestions(plan.subtype || parsed.subtype, entities),
    };
  }

  /* ---------------------------------------------------------------
     API PÚBLICA
  --------------------------------------------------------------- */
  window.__jamesEngine = {
    process,
    confirm: executeConfirmed,
    cancel() { _pendingOp = null; },
    correct(updates) {
      if (_pendingOp) { Object.assign(_pendingOp.entities, updates); mergeContext(_pendingOp.entities); }
    },
    onStep,
    getContext: () => ({ ..._ctx }),
    clearContext,
    getHistory: (limit) => readJSON('fly_james_logs_v1', []).slice(0, limit || 20),
    clearHistory() { try { localStorage.removeItem('fly_james_logs_v1'); } catch (e) {} },
    hasPendingOp: () => !!_pendingOp,
    getPendingOp: () => _pendingOp ? {
      subtype: _pendingOp.parsed?.subtype,
      entities: { ..._pendingOp.entities },
      awaitingInfo: _pendingOp.awaitingInfo,
    } : null,
    titleCase,
    normalizeProduct,
    extractEntities,
    generateReport,
    queryFinancial,
    queryTopProduct,
    queryCount,
  };

  console.log('[JAMES Engine] Fase 2+3 online. Pronto.');
})();
