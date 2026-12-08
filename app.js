/* Relatório de Recebimento · Alicerce
   Checklist offline com geração de PDF no próprio aparelho. Nenhum dado sai do dispositivo. */
{
// ---------- Configuração do checklist ----------
// Para mudar a nota, altere o "peso" de cada item. Com todos em 0, o relatório mostra só "Conformes X de Y".
const ITENS = [
  { id: 'transportadora', titulo: 'Nome da Transportadora', tipo: 'texto', peso: 0, anexar: true, comentar: false },
  { id: 'qtd_nfs', titulo: 'Quantidade de NFs', tipo: 'numero', peso: 0, anexar: false, comentar: false },
  { id: 'manuseio', titulo: 'Manuseio de Volumes', tipo: 'simnao', peso: 0, anexar: true, comentar: true },
  { id: 'integridade', titulo: 'Integridade das Embalagens', tipo: 'simnao', peso: 0, anexar: true, comentar: true },
  { id: 'processos', titulo: 'Transportadora de Acordo com os Processos', tipo: 'simnao', peso: 0, anexar: true, comentar: true },
  { id: 'avaliacao', titulo: 'Avaliação da Transportadora', tipo: 'avaliacao', peso: 0, anexar: false, comentar: true },
];
const UNIDADE = 'CL Alicerce'; // unidade padrão, sem campo na tela
const AVAL = { ruim: { t: 'Ruim', f: 0 }, regular: { t: 'Regular', f: 0.5 }, bom: { t: 'Bom', f: 1 } };
const MAX_COMENT = 500, MAX_HIST = 30, MAX_FOTO = 1600;
const COR = { verde: [49, 65, 52], laranja: [234, 91, 12], paper: [237, 228, 217], branco: [255, 255, 255], mudo: [116, 124, 113], linha: [203, 207, 199] };

// ---------- Utilitários ----------
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const hojeISO = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const horaAgora = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const brData = iso => (iso ? iso.split('-').reverse().join('/') : '');
const brDataHora = ts => { const d = new Date(ts); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${horaAgora(d)}`; };
const slug = s => String(s || 'Transportadora').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'Transportadora';
const uid = () => Math.random().toString(36).slice(2, 10);
const ico = (id, w = 24) => `<svg width="${w}" height="${w}" aria-hidden="true"><use href="#${id}"/></svg>`;

// ---------- Armazenamento (IndexedDB, com memória como reserva) ----------
const mem = {};
let dbP = null;
function abrirDB() {
  if (!dbP) dbP = new Promise((ok, er) => {
    try {
      const r = indexedDB.open('rr-checklist', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => er(r.error);
    } catch (e) { er(e); }
  });
  return dbP;
}
async function lerKV(k) {
  try {
    const db = await abrirDB();
    return await new Promise((ok, er) => { const r = db.transaction('kv').objectStore('kv').get(k); r.onsuccess = () => ok(r.result); r.onerror = () => er(r.error); });
  } catch (e) { return mem[k]; }
}
async function gravarKV(k, v) {
  mem[k] = v;
  try {
    const db = await abrirDB();
    await new Promise((ok, er) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = ok; t.onerror = () => er(t.error); });
  } catch (e) { /* sem armazenamento: segue só em memória */ }
}
function lerTransp() { try { return JSON.parse(localStorage.getItem('rr.transportadoras') || '[]'); } catch (e) { return []; } }
function lembrarTransp(nome) {
  nome = (nome || '').trim(); if (!nome) return;
  const l = [nome, ...lerTransp().filter(x => x.toLowerCase() !== nome.toLowerCase())].slice(0, 40);
  try { localStorage.setItem('rr.transportadoras', JSON.stringify(l)); } catch (e) {}
  montarDatalist();
}

// ---------- Estado ----------
function novoRegistro() {
  const d = hojeISO(), h = horaAgora();
  return { id: 'rr' + Date.now(), numero: `RR-${d.replace(/-/g, '')}-${h.replace(':', '')}`, criadoEm: Date.now(),
    meta: { data: d, hora: h, unidade: UNIDADE, unidadeOutra: '', responsavel: '' },
    resp: {}, assinatura: null, concluido: false, concluidoEm: null, exemplo: false };
}
let reg = novoRegistro();
let tentou = false; // já tentou concluir: passa a mostrar os avisos
const R = id => (reg.resp[id] ||= { v: '', c: '', fotos: [], aberto: false });

let tSalvar = 0;
function salvar() { clearTimeout(tSalvar); tSalvar = setTimeout(() => gravarKV('rascunho', reg), 350); }

// ---------- Regras ----------
const respondido = it => { const v = R(it.id).v; return it.tipo === 'numero' ? Number(v) >= 1 && Number.isInteger(Number(v)) : !!String(v).trim(); };
const pedeComentario = it => (it.tipo === 'simnao' && R(it.id).v === 'nao') || (it.tipo === 'avaliacao' && R(it.id).v === 'ruim');
const faltaComentario = it => pedeComentario(it) && !R(it.id).c.trim();
function pendencias() {
  const p = [];
  if (!reg.meta.responsavel.trim()) p.push({ alvo: 'meta', msg: 'Informe o nome do responsável.' });
  for (const it of ITENS) {
    if (!respondido(it)) p.push({ alvo: it.id, msg: it.tipo === 'numero' && R(it.id).v !== '' ? 'Informe um número inteiro a partir de 1.' : 'Resposta obrigatória.' });
    else if (faltaComentario(it)) p.push({ alvo: it.id, msg: it.tipo === 'avaliacao' ? 'Avaliação Ruim: descreva o motivo no comentário.' : 'Resposta NÃO: descreva a não conformidade no comentário.' });
  }
  return p;
}
function resultado(r = reg) {
  const sn = ITENS.filter(i => i.tipo === 'simnao');
  const nao = sn.filter(i => r.resp[i.id]?.v === 'nao');
  const aval = r.resp.avaliacao?.v || '';
  let pesoTot = 0, pontos = 0;
  for (const it of ITENS) {
    if (!it.peso) continue;
    const v = r.resp[it.id]?.v;
    if (it.tipo === 'simnao') { pesoTot += it.peso; if (v === 'sim') pontos += it.peso; }
    if (it.tipo === 'avaliacao' && AVAL[v]) { pesoTot += it.peso; pontos += it.peso * AVAL[v].f; }
  }
  return { total: sn.length, conformes: sn.length - nao.length, nao, aval, ok: nao.length === 0, nota: pesoTot > 0 ? Math.round((pontos / pesoTot) * 100) : null };
}
const textoResposta = (it, r = reg) => {
  const v = r.resp[it.id]?.v ?? '';
  if (it.tipo === 'simnao') return v === 'sim' ? 'SIM' : v === 'nao' ? 'NÃO' : '';
  if (it.tipo === 'avaliacao') return AVAL[v]?.t || '';
  return String(v);
};
const unidadeTxt = (r = reg) => r.meta.unidade === 'Outra' ? (r.meta.unidadeOutra || 'Outra') : (r.meta.unidade || UNIDADE);

// ---------- Interface: formulário ----------
function htmlPergunta(it) {
  let ctrl = '';
  if (it.tipo === 'texto') ctrl = `<input class="campo" data-in="${it.id}" list="dl-transp" maxlength="120" autocomplete="off" aria-label="${esc(it.titulo)}" placeholder="Digite ou escolha">`;
  if (it.tipo === 'numero') ctrl = `<input class="campo num" data-in="${it.id}" type="number" inputmode="numeric" min="1" step="1" aria-label="${esc(it.titulo)}" placeholder="0">`;
  if (it.tipo === 'simnao') ctrl = `<div class="sn" role="group" aria-label="${esc(it.titulo)}"><button type="button" data-v="nao" aria-pressed="false">NÃO</button><button type="button" data-v="sim" aria-pressed="false">SIM</button></div>`;
  if (it.tipo === 'avaliacao') ctrl = `<div class="av" role="group" aria-label="${esc(it.titulo)}">${['ruim', 'regular', 'bom'].map(k => `<button type="button" data-v="${k}" aria-pressed="false" aria-label="${AVAL[k].t}">${ico('f-' + k)}${AVAL[k].t}</button>`).join('')}</div>`;
  const acoes = [
    it.anexar ? `<button type="button" class="acao" data-act="anexar">${ico('i-clip')}Anexar<span class="n" hidden></span></button>` : '',
    it.comentar ? `<button type="button" class="acao" data-act="comentar" aria-expanded="false">${ico('i-chat')}Comentar</button>` : '',
  ].join('');
  return `<section class="card q" id="q-${it.id}" data-id="${it.id}">
    <h3 class="qt"><span class="peso">(peso: ${it.peso})</span> ${esc(it.titulo)}<span class="req" aria-label="obrigatório">*</span></h3>
    ${ctrl}
    <p class="msg" hidden></p>
    ${acoes ? `<div class="sep"></div><div class="acoes">${acoes}</div>` : ''}
    <div class="fotos"></div>
    ${it.comentar ? `<div class="coment" hidden><textarea maxlength="${MAX_COMENT}" aria-label="Comentário: ${esc(it.titulo)}" placeholder="Descreva o que foi observado"></textarea><small><span>0</span>/${MAX_COMENT}</small></div>` : ''}
  </section>`;
}
function montarForm() {
  $('#perguntas').innerHTML = ITENS.map(htmlPergunta).join('');
  $('#lista-lado').innerHTML = ITENS.map(it => `<li><button type="button" data-ir="${it.id}"><span class="dot" id="d-${it.id}"></span>${esc(it.titulo)}</button></li>`).join('');
  $('#p-t').textContent = $('#p2-t').textContent = ITENS.length;
  montarDatalist();
}
function montarDatalist() { $('#dl-transp').innerHTML = lerTransp().map(t => `<option value="${esc(t)}">`).join(''); }

function pintarItem(it) {
  const el = $('#q-' + it.id), r = R(it.id);
  const inp = el.querySelector('[data-in]');
  if (inp && document.activeElement !== inp) inp.value = r.v ?? '';
  el.querySelectorAll('[data-v]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === r.v)));
  const ta = el.querySelector('textarea');
  const cBox = el.querySelector('.coment');
  if (ta) {
    if (document.activeElement !== ta) ta.value = r.c;
    cBox.querySelector('span').textContent = r.c.length;
    const aberto = r.aberto || !!r.c || pedeComentario(it);
    cBox.hidden = !aberto;
    const bc = el.querySelector('[data-act=comentar]');
    bc.setAttribute('aria-expanded', String(aberto));
    bc.classList.toggle('tem', !!r.c.trim());
    bc.classList.toggle('pede', faltaComentario(it));
  }
  const ba = el.querySelector('[data-act=anexar]');
  if (ba) {
    const n = ba.querySelector('.n'); n.hidden = !r.fotos.length; n.textContent = r.fotos.length;
    ba.classList.toggle('tem', r.fotos.length > 0);
    ba.classList.toggle('pede', pedeComentario(it) && !r.fotos.length);
  }
  el.querySelector('.fotos').innerHTML = r.fotos.map((f, i) => `<figure><img src="${f.src}" alt="Foto ${i + 1} de ${esc(it.titulo)}"><button type="button" class="del" data-del="${f.id}" aria-label="Excluir foto ${i + 1}">×</button></figure>`).join('');
  // avisos
  const msg = el.querySelector('.msg');
  let aviso = '';
  if (tentou && !respondido(it)) aviso = 'Resposta obrigatória.';
  else if (faltaComentario(it)) aviso = it.tipo === 'avaliacao' ? 'Avaliação Ruim: o comentário é obrigatório. Anexar foto é recomendado.' : 'Resposta NÃO: o comentário é obrigatório' + (it.anexar ? ' e a foto é recomendada.' : '.');
  else if (pedeComentario(it) && it.anexar && !r.fotos.length) aviso = 'Recomendado: anexe uma foto da não conformidade.';
  msg.textContent = aviso; msg.hidden = !aviso;
  el.classList.toggle('erro', tentou && (!respondido(it) || faltaComentario(it)));
  const dot = $('#d-' + it.id);
  dot.className = 'dot' + (respondido(it) ? (faltaComentario(it) ? ' at' : ' ok') : '');
}
function pintarMeta() {
  const m = reg.meta;
  $('#m-num').textContent = reg.numero;
  const set = (s, v) => { const e = $(s); if (document.activeElement !== e) e.value = v; };
  set('#m-data', m.data); set('#m-hora', m.hora); set('#m-resp', m.responsavel);
  const falta = tentou && !m.responsavel.trim();
  $('#msg-resp').hidden = !falta;
  $('#msg-resp').textContent = 'Informe o nome do responsável.';
  $('#meta').classList.toggle('erro', falta);
  $('#aviso-exemplo').hidden = !reg.exemplo;
}
function pintarProgresso() {
  const n = ITENS.filter(respondido).length, pct = (n / ITENS.length) * 100 + '%';
  $('#p-n').textContent = $('#p2-n').textContent = n;
  $('#p-bar').style.width = $('#p2-bar').style.width = pct;
}
function pintarTudo() { pintarMeta(); ITENS.forEach(pintarItem); pintarProgresso(); }

// ---------- Fotos ----------
let itemFoto = null;
function comprimir(file) {
  return new Promise((ok, er) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const k = Math.min(1, MAX_FOTO / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      ok({ id: uid(), src: c.toDataURL('image/jpeg', 0.7), w, h, ts: Date.now() });
    };
    img.onerror = () => { URL.revokeObjectURL(url); er(new Error('Imagem inválida')); };
    img.src = url;
  });
}

// ---------- Navegação ----------
let vista = 'form';
function mostrar(v) {
  vista = v;
  $('#v-form').hidden = v !== 'form'; $('#v-rev').hidden = v !== 'rev'; $('#v-hist').hidden = v !== 'hist'; $('#v-ok').hidden = v !== 'ok';
  $('#rodape').hidden = v !== 'form';
  $('#b-voltar').hidden = v === 'form' || v === 'ok';
  $('#titulo').textContent = v === 'hist' ? 'Relatórios concluídos' : v === 'rev' ? 'Revisão do recebimento' : v === 'ok' ? 'Concluído' : 'Relatório de Recebimento';
  if (v === 'rev') pintarRevisao();
  if (v === 'hist') pintarHistorico();
  window.scrollTo({ top: 0 });
}

// ---------- Modal e aviso ----------
function modal(titulo, texto, botoes) {
  return new Promise(ok => {
    $('#mo-t').textContent = titulo; $('#mo-p').textContent = texto;
    $('#mo-b').innerHTML = botoes.map((b, i) => `<button class="btn ${b.cls || 'out'}" data-i="${i}">${esc(b.t)}</button>`).join('');
    $('#modal').hidden = false;
    const fim = i => { $('#modal').hidden = true; $('#mo-b').onclick = null; document.removeEventListener('keydown', tecla); ok(i); };
    const tecla = e => { if (e.key === 'Escape') fim(-1); };
    document.addEventListener('keydown', tecla);
    $('#mo-b').onclick = e => { const b = e.target.closest('[data-i]'); if (b) fim(Number(b.dataset.i)); };
    $('#mo-b').querySelector('.btn:last-child')?.focus();
  });
}
let tToast = 0;
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(tToast); tToast = setTimeout(() => e.classList.remove('on'), 2800); }

// ---------- Concluir ----------
function concluir() {
  tentou = true;
  const p = pendencias();
  pintarTudo();
  if (p.length) {
    const alvo = p[0].alvo === 'meta' ? $('#meta') : $('#q-' + p[0].alvo);
    alvo.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const foco = alvo.querySelector('input,textarea:not([hidden]),button');
    setTimeout(() => foco?.focus({ preventScroll: true }), 350);
    toast(p.length === 1 ? 'Falta 1 item para concluir' : `Faltam ${p.length} itens para concluir`);
    return;
  }
  lembrarTransp(R('transportadora').v);
  mostrar('rev');
}

// ---------- Revisão ----------
function pintarRevisao() {
  const res = resultado();
  $('#r-status').className = 'status ' + (res.ok ? 'ok' : 'nc');
  $('#r-status').innerHTML = `${ico(res.ok ? 'i-ok' : 'i-alerta', 44)}<div><strong>${res.ok ? 'CONFORME' : 'COM NÃO CONFORMIDADES'}</strong><span>${res.ok ? 'Todas as verificações foram marcadas SIM.' : `${res.nao.length} ${res.nao.length === 1 ? 'item marcado' : 'itens marcados'} NÃO: ${res.nao.map(i => esc(i.titulo)).join(', ')}.`}</span></div>`;
  const av = AVAL[res.aval];
  $('#r-kpis').innerHTML = `
    <div class="kpi"><small>Itens conformes</small><b class="num">${res.conformes} de ${res.total}</b></div>
    <div class="kpi"><small>${res.nota === null ? 'Notas fiscais' : 'Nota ponderada'}</small><b class="num">${res.nota === null ? esc(R('qtd_nfs').v) + ' NF' + (Number(R('qtd_nfs').v) === 1 ? '' : 's') : res.nota + '%'}</b></div>
    <div class="kpi"><small>Avaliação da transportadora</small><b>${av ? ico('f-' + res.aval, 30) + av.t : '—'}</b></div>`;
  const dados = [['Nº do relatório', reg.numero], ['Data e hora', `${brData(reg.meta.data)} ${reg.meta.hora}`], ['Unidade', unidadeTxt()], ['Responsável', reg.meta.responsavel]];
  $('#r-dados').innerHTML = dados.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd class="num">${esc(v)}</dd></div>`).join('');
  $('#r-tab').innerHTML = `<thead><tr><th>Item</th><th>Resposta</th><th>Comentário</th><th style="text-align:right">Fotos</th></tr></thead><tbody>
    ${ITENS.map(it => { const r = R(it.id), t = textoResposta(it); return `<tr><td class="it">${esc(it.titulo)}</td><td data-l="Resposta" class="v-${esc(r.v)}">${esc(t)}</td><td data-l="Comentário" class="cm">${esc(r.c)}</td><td data-l="Fotos" class="r num">${r.fotos.length || ''}</td></tr>`; }).join('')}
  </tbody>`;
  $('#ass-nome').textContent = reg.meta.responsavel ? `Responsável: ${reg.meta.responsavel}` : '';
  $('#ass-lembrar').checked = lembrarAss;
  requestAnimationFrame(prepararAssinatura);
  if (!reg.assinatura && lembrarAss) aplicarAssinaturaSalva();
}

// ---------- Assinatura salva neste aparelho (uma por responsável) ----------
const chaveAss = nome => String(nome || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ');
async function assinaturasSalvas() { return (await lerKV('assinaturas')) || {}; }
async function guardarAssinatura(nome, img) {
  const k = chaveAss(nome); if (!k) return;
  const a = await assinaturasSalvas();
  if (img) a[k] = img; else delete a[k];
  await gravarKV('assinaturas', a);
}
let lembrarAss = true; try { lembrarAss = localStorage.getItem('rr.lembrarAss') !== 'nao'; } catch (e) {}
async function aplicarAssinaturaSalva() {
  const s = (await assinaturasSalvas())[chaveAss(reg.meta.responsavel)];
  if (!s || reg.assinatura || desenhando || vista !== 'rev') return;
  reg.assinatura = s; salvar(); prepararAssinatura();
  toast('Assinatura salva aplicada');
}

// ---------- Assinatura ----------
const cv = $('#ass-c');
let desenhando = false, ultimo = null, tracou = false;
function prepararAssinatura() {
  const box = $('#ass').getBoundingClientRect(), dpr = Math.max(1, window.devicePixelRatio || 1);
  cv.width = Math.round(box.width * dpr); cv.height = Math.round(box.height * dpr);
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#314134'; g.lineWidth = 2.4;
  $('#ass-ph').hidden = !!reg.assinatura;
  if (reg.assinatura) {
    // Mantém a proporção: a assinatura salva pode ter sido feita numa tela de outro tamanho.
    const im = new Image();
    im.onload = () => { const k = Math.min(box.width / im.width, box.height / im.height), w = im.width * k, h = im.height * k; g.drawImage(im, (box.width - w) / 2, (box.height - h) / 2, w, h); };
    im.src = reg.assinatura;
  }
}
function ponto(e) { const b = cv.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; }
cv.addEventListener('pointerdown', e => { desenhando = true; tracou = false; ultimo = ponto(e); cv.setPointerCapture(e.pointerId); $('#ass-ph').hidden = true; });
cv.addEventListener('pointermove', e => {
  if (!desenhando) return;
  const p = ponto(e), g = cv.getContext('2d');
  g.beginPath(); g.moveTo(ultimo.x, ultimo.y); g.lineTo(p.x, p.y); g.stroke(); ultimo = p; tracou = true;
});
const fimTraco = () => {
  if (!desenhando) return; desenhando = false;
  if (tracou) { reg.assinatura = cv.toDataURL('image/png'); salvar(); if (lembrarAss) guardarAssinatura(reg.meta.responsavel, reg.assinatura); }
};
cv.addEventListener('pointerup', fimTraco); cv.addEventListener('pointercancel', fimTraco);
$('#b-limpar').onclick = () => { reg.assinatura = null; salvar(); prepararAssinatura(); };
$('#ass-lembrar').addEventListener('change', e => {
  lembrarAss = e.target.checked;
  try { localStorage.setItem('rr.lembrarAss', lembrarAss ? 'sim' : 'nao'); } catch (err) {}
  if (lembrarAss) { if (reg.assinatura) guardarAssinatura(reg.meta.responsavel, reg.assinatura); toast('Sua assinatura fica salva só neste aparelho'); }
  else { guardarAssinatura(reg.meta.responsavel, null); toast('Assinatura salva apagada deste aparelho'); }
});
addEventListener('resize', () => { if (vista === 'rev') prepararAssinatura(); });

// ---------- Histórico ----------
async function historico() { return (await lerKV('historico')) || []; }
async function guardarNoHistorico(r) {
  const h = (await historico()).filter(x => x.id !== r.id);
  h.unshift(r);
  await gravarKV('historico', h.slice(0, MAX_HIST));
}
async function pintarHistorico() {
  const h = await historico();
  if (!h.length) { $('#h-lista').innerHTML = `<div class="card vazio">Nenhum relatório concluído ainda neste aparelho.</div>`; return; }
  $('#h-lista').innerHTML = h.map(r => {
    const res = resultado(r);
    return `<div class="card hi"><div class="t"><b>${esc(r.resp.transportadora?.v || 'Sem transportadora')}</b><span class="num">${esc(r.numero)} · ${esc(brData(r.meta.data))} ${esc(r.meta.hora)} · ${esc(unidadeTxt(r))}</span></div>
      <span class="tag ${res.ok ? 'ok' : 'nc'}">${res.ok ? 'Conforme' : `${res.nao.length} NÃO`}</span>
      <button class="btn sec" data-hpdf="${esc(r.id)}" style="min-height:44px">${ico('i-pdf', 20)}PDF</button>
      <button class="btn out" data-hdel="${esc(r.id)}" style="min-height:44px">Excluir</button></div>`;
  }).join('');
}
$('#h-lista').addEventListener('click', async e => {
  const bp = e.target.closest('[data-hpdf]'), bd = e.target.closest('[data-hdel]');
  if (bp) { const r = (await historico()).find(x => x.id === bp.dataset.hpdf); if (r) { const x = await emitirPDF(r, bp); if (x && x.st !== 'recusado') toast('PDF gerado'); } }
  if (bd) {
    if (await modal('Excluir relatório?', 'O relatório será removido deste aparelho. O PDF já baixado não é afetado.', [{ t: 'Cancelar' }, { t: 'Excluir', cls: 'pri' }]) !== 1) return;
    await gravarKV('historico', (await historico()).filter(x => x.id !== bd.dataset.hdel));
    pintarHistorico(); toast('Relatório excluído');
  }
});

// ---------- PDF ----------
let libsP = null;
function carregarScript(src) { return new Promise((ok, er) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => er(new Error('Falha ao carregar ' + src)); document.head.appendChild(s); }); }
function carregarLibs() {
  if (!libsP) libsP = (async () => {
    if (!window.jspdf) await carregarScript('vendor/jspdf.umd.min.js');
    if (!window.jspdf?.jsPDF?.API?.autoTable) await carregarScript('vendor/jspdf.plugin.autotable.min.js');
  })().catch(e => { libsP = null; throw e; });
  return libsP;
}
let fontesP = null;
function carregarFontes() {
  if (!fontesP) fontesP = (window.EXO2_TTF ? Promise.resolve() : carregarScript('fonts/exo2-pdf.js'))
    .then(() => Object.entries(window.EXO2_TTF)).catch(() => { fontesP = null; return null; });
  return fontesP;
}
function rosto(k, cor) {
  const c = document.createElement('canvas'); c.width = c.height = 120;
  const g = c.getContext('2d'); g.strokeStyle = g.fillStyle = cor; g.lineWidth = 8; g.lineCap = 'round';
  g.beginPath(); g.arc(60, 60, 50, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.arc(44, 48, 6.5, 0, Math.PI * 2); g.arc(76, 48, 6.5, 0, Math.PI * 2); g.fill();
  g.beginPath();
  if (k === 'ruim') g.arc(60, 98, 22, Math.PI * 1.18, Math.PI * 1.82);
  else if (k === 'bom') g.arc(60, 64, 22, Math.PI * 0.18, Math.PI * 0.82);
  else { g.moveTo(42, 80); g.lineTo(78, 80); }
  g.stroke();
  return c.toDataURL('image/png');
}

async function gerarPDF(r) {
  await carregarLibs();
  const fontes = await carregarFontes();
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  let F = 'helvetica';
  const PESO = { n: 'normal', s: 'bold', b: 'bold', x: 'bold' };
  if (fontes) {
    const nomes = { 400: 'normal', 600: 'semibold', 700: 'bold', 800: 'heavy' };
    for (const [w, b64] of fontes) { doc.addFileToVFS(`Exo2-${w}.ttf`, b64); doc.addFont(`Exo2-${w}.ttf`, 'Exo2', nomes[w]); }
    F = 'Exo2'; Object.assign(PESO, { n: 'normal', s: 'semibold', b: 'bold', x: 'heavy' });
  }
  const W = 210, H = 297, M = 14, CW = W - 2 * M, TOPO2 = 27, BASE = H - 20;
  const fonte = (p, tam, cor = COR.verde) => { doc.setFont(F, PESO[p]); doc.setFontSize(tam); doc.setTextColor(...cor); };
  const res = resultado(r);
  const logo = window.LOGO_ALICERCE, LR = 292 / 900;
  let y = 0;
  const garantir = h => { if (y + h > BASE) { doc.addPage(); y = TOPO2; } };
  const secao = t => { garantir(16); fonte('x', 12.5); doc.text(t, M, y + 4); doc.setFillColor(...COR.laranja); doc.rect(M, y + 6.6, 12, 0.9, 'F'); y += 12; };

  // Cabeçalho da 1ª página
  const lw = 40; doc.addImage(logo, 'PNG', M, 12, lw, lw * LR);
  fonte('x', 18); doc.text('Relatório de Recebimento', W - M, 19, { align: 'right' });
  fonte('n', 9.5, COR.mudo); doc.text(`Nº ${r.numero}  ·  Checklist de recebimento de mercadorias`, W - M, 25, { align: 'right' });
  doc.setFillColor(...COR.laranja); doc.rect(M, 31, CW, 1, 'F');
  y = 38;

  // Identificação
  const ident = [
    ['Transportadora', r.resp.transportadora?.v || '—'], ['Quantidade de NFs', String(r.resp.qtd_nfs?.v || '—')],
    ['Data', brData(r.meta.data)], ['Hora', r.meta.hora],
    ['Unidade', unidadeTxt(r)], ['Responsável pela conferência', r.meta.responsavel],
  ];
  const colW = (CW - 18) / 2, rowH = 14.5;
  doc.setFillColor(...COR.paper); doc.roundedRect(M, y, CW, rowH * 3 + 6, 3, 3, 'F');
  ident.forEach(([k, v], i) => {
    const cx = M + 6 + (i % 2) * (colW + 6), cy = y + 6 + Math.floor(i / 2) * rowH;
    fonte('s', 8, COR.mudo); doc.text(k, cx, cy + 3);
    fonte('b', 11); const l = doc.splitTextToSize(String(v), colW - 4); doc.text(l.length > 1 ? l[0].replace(/\s*$/, '…') : l[0], cx, cy + 9);
  });
  y += rowH * 3 + 12;

  // Resultado
  const cw3 = (CW - 8) / 3, ch = 32;
  const corSt = res.ok ? COR.verde : COR.laranja, txtSt = res.ok ? COR.paper : COR.branco;
  doc.setFillColor(...corSt); doc.roundedRect(M, y, cw3, ch, 3, 3, 'F');
  fonte('s', 8, txtSt); doc.text('Resultado geral', M + 5, y + 7);
  fonte('x', res.ok ? 16 : 12.5, txtSt); doc.text(res.ok ? ['CONFORME'] : ['COM NÃO', 'CONFORMIDADES'], M + 5, y + (res.ok ? 17 : 14.5), { lineHeightFactor: 1.05 });
  fonte('n', 8, txtSt); doc.text(res.ok ? 'Todas as verificações SIM' : `${res.nao.length} ${res.nao.length === 1 ? 'item marcado' : 'itens marcados'} NÃO`, M + 5, y + ch - 5);
  const x2 = M + cw3 + 4, x3 = M + 2 * (cw3 + 4);
  doc.setFillColor(...COR.paper); doc.roundedRect(x2, y, cw3, ch, 3, 3, 'F'); doc.roundedRect(x3, y, cw3, ch, 3, 3, 'F');
  fonte('s', 8, COR.mudo); doc.text(res.nota === null ? 'Itens conformes' : 'Nota de conformidade', x2 + 5, y + 7);
  fonte('x', 22); doc.text(res.nota === null ? `${res.conformes} de ${res.total}` : `${res.nota}%`, x2 + 5, y + 19);
  fonte('n', 8, COR.mudo); doc.text(res.nota === null ? 'Verificações SIM/NÃO' : `${res.conformes} de ${res.total} verificações SIM`, x2 + 5, y + ch - 5);
  fonte('s', 8, COR.mudo); doc.text('Avaliação da transportadora', x3 + 5, y + 7);
  const av = AVAL[res.aval];
  if (av) {
    const corF = res.aval === 'ruim' ? '#EA5B0C' : '#314134';
    doc.addImage(rosto(res.aval, corF), 'PNG', x3 + 5, y + 11, 13, 13);
    fonte('x', 16, res.aval === 'ruim' ? COR.laranja : COR.verde); doc.text(av.t, x3 + 21, y + 20);
    if (res.aval === 'ruim') { doc.setDrawColor(...COR.laranja); doc.setLineWidth(0.6); doc.roundedRect(x3, y, cw3, ch, 3, 3, 'S'); }
  }
  y += ch + 10;

  // Tabela detalhada
  secao('Itens avaliados');
  const corpo = ITENS.map((it, i) => { const x = r.resp[it.id] || {}; return [String(i + 1), it.titulo, String(it.peso), textoResposta(it, r) || '—', (x.c || '').trim() || '—', x.fotos?.length ? String(x.fotos.length) : '—']; });
  doc.autoTable({
    startY: y, head: [['Nº', 'Item avaliado', 'Peso', 'Resposta', 'Comentário', 'Fotos']], body: corpo,
    margin: { left: M, right: M, top: TOPO2, bottom: 22 }, theme: 'plain',
    styles: { font: F, fontStyle: 'normal', fontSize: 9, textColor: COR.verde, cellPadding: { top: 3, bottom: 3, left: 2.5, right: 2.5 }, valign: 'middle', overflow: 'linebreak', lineColor: COR.linha, lineWidth: { bottom: 0.2 } },
    headStyles: { fillColor: COR.verde, textColor: COR.paper, fontStyle: 'bold', fontSize: 8.5 },
    alternateRowStyles: { fillColor: [247, 243, 238] },
    columnStyles: { 0: { cellWidth: 10, halign: 'center' }, 1: { cellWidth: 44, fontStyle: 'bold' }, 2: { cellWidth: 12, halign: 'center' }, 3: { cellWidth: 34 }, 5: { cellWidth: 14, halign: 'center' } },
    didParseCell: d => {
      if (d.section !== 'body' || d.column.index !== 3) return;
      const t = d.cell.raw;
      if (t === 'NÃO' || t === 'Ruim') { d.cell.styles.textColor = [200, 75, 8]; d.cell.styles.fontStyle = 'bold'; }
      else if (t === 'SIM' || t === 'Bom') d.cell.styles.fontStyle = 'bold';
    },
  });
  y = doc.lastAutoTable.finalY + 10;

  // Fotos
  const comFoto = ITENS.filter(it => r.resp[it.id]?.fotos?.length);
  if (comFoto.length) {
    const gw = (CW - 6) / 2, gh = 95;
    garantir(gh + 30); secao('Registro fotográfico');
    for (const it of comFoto) {
      const fotos = r.resp[it.id].fotos, nItem = ITENS.indexOf(it) + 1, resp = textoResposta(it, r);
      garantir(gh + 20);
      fonte('b', 10.5); doc.text(`Item ${nItem} · ${it.titulo}`, M, y + 3);
      if (resp && it.tipo !== 'texto') { const tw = doc.getTextWidth(`Item ${nItem} · ${it.titulo}`); fonte('b', 10.5, resp === 'NÃO' || resp === 'Ruim' ? [200, 75, 8] : COR.verde); doc.text(`  —  ${resp}`, M + tw, y + 3); }
      y += 7;
      for (let i = 0; i < fotos.length; i += 2) {
        garantir(gh + 10);
        for (let j = 0; j < 2 && i + j < fotos.length; j++) {
          const f = fotos[i + j], x = M + j * (gw + 6);
          doc.setFillColor(...COR.paper); doc.roundedRect(x, y, gw, gh, 2, 2, 'F');
          const k = Math.min((gw - 4) / f.w, (gh - 4) / f.h), iw = f.w * k, ih = f.h * k;
          doc.addImage(f.src, 'JPEG', x + (gw - iw) / 2, y + (gh - ih) / 2, iw, ih, undefined, 'FAST');
          fonte('n', 7.5, COR.mudo); doc.text(`Item ${nItem} · Foto ${i + j + 1} de ${fotos.length} · ${brDataHora(f.ts)}`, x, y + gh + 4.2, { maxWidth: gw });
        }
        y += gh + 9;
      }
      y += 2;
    }
  }

  // Assinatura
  garantir(52); secao('Assinatura');
  const aw = 80;
  if (r.assinatura) {
    const im = await new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = r.assinatura; });
    if (im) { const k = Math.min(aw / im.width, 26 / im.height); doc.addImage(r.assinatura, 'PNG', M, y, im.width * k, im.height * k); }
  } else { fonte('n', 8.5, COR.mudo); doc.text('Assinatura não registrada no aplicativo.', M, y + 16); }
  doc.setDrawColor(...COR.verde); doc.setLineWidth(0.3); doc.line(M, y + 27, M + aw, y + 27);
  fonte('b', 10); doc.text(r.meta.responsavel || '—', M, y + 32.5);
  fonte('n', 8.5, COR.mudo); doc.text(`Responsável pela conferência · ${brData(r.meta.data)}`, M, y + 37.5);
  const xr = M + aw + 16;
  fonte('s', 8, COR.mudo); doc.text('Relatório nº', xr, y + 8); doc.text('Concluído em', xr, y + 22);
  fonte('b', 11); doc.text(r.numero, xr, y + 14); doc.text(brDataHora(r.concluidoEm || Date.now()), xr, y + 28);
  y += 44;

  // Cabeçalho das páginas seguintes e rodapé em todas
  const n = doc.getNumberOfPages(), gerado = brDataHora(Date.now());
  for (let p = 1; p <= n; p++) {
    doc.setPage(p);
    if (p > 1) {
      doc.addImage(logo, 'PNG', M, 9, 26, 26 * LR);
      fonte('s', 9, COR.mudo); doc.text(`Relatório de Recebimento · Nº ${r.numero}`, W - M, 15, { align: 'right' });
      doc.setFillColor(...COR.laranja); doc.rect(M, 20, CW, 0.7, 'F');
    }
    doc.setDrawColor(...COR.linha); doc.setLineWidth(0.25); doc.line(M, H - 15, W - M, H - 15);
    fonte('s', 7.5); doc.text('Alicerce · Inteligência que sustenta processos', M, H - 10.5);
    fonte('n', 7, COR.mudo); doc.text(`Documento interno e confidencial · Gerado em ${gerado}`, M, H - 6.5);
    fonte('s', 7.5); doc.text(`Página ${p} de ${n}`, W - M, H - 10.5, { align: 'right' });
  }
  doc.setProperties({ title: `Relatório de Recebimento ${r.numero}`, subject: 'Checklist de recebimento', author: r.meta.responsavel || 'Alicerce', creator: 'Alicerce · Relatório de Recebimento' });
  return doc.output('blob');
}

const nomeArquivo = r => `Relatorio_Recebimento_${slug(r.resp.transportadora?.v)}_${brData(r.meta.data).replace(/\//g, '-')}.pdf`;
// Dentro do Claude (artefato) o download passa pela capacidade "downloads"; fora dele, download normal do navegador.
const noClaude = () => !!(window.claude && typeof window.claude.use === 'function');
let dlP = null;
const downloads = () => (dlP ||= Promise.resolve().then(() => window.claude.use('downloads')).catch(() => null));
if (noClaude()) downloads();

// No aplicativo Android, o PDF é entregue ao app nativo, que salva em Downloads/Recebimento.
const noAndroid = () => !!window.AndroidApp;
const blobBase64 = blob => new Promise((ok, er) => { const f = new FileReader(); f.onload = () => ok(String(f.result).split(',')[1]); f.onerror = () => er(f.error); f.readAsDataURL(blob); });
async function salvarArquivo(blob, nome) {
  if (noAndroid()) {
    const r = window.AndroidApp.salvarPDF(await blobBase64(blob), nome);
    if (r !== 'ok') throw new Error(String(r).replace(/^erro:/, '') || 'Não foi possível salvar o PDF.');
    return 'salvo';
  }
  if (noClaude()) {
    const dl = await downloads();
    if (!dl) throw new Error('Download indisponível nesta visualização. Abra o app no navegador para baixar o PDF.');
    try { await dl.save({ filename: nome, data: blob }); return 'salvo'; }
    catch (e) { if (e?.code === 'declined') return 'recusado'; if (e?.code === 'host_unavailable') throw new Error('Este app não salva arquivos aqui. Abra no navegador ou no computador.'); throw new Error(e?.message || 'Não foi possível salvar o PDF.'); }
  }
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = nome; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return 'salvo';
}
async function emitirPDF(r, botao) {
  const orig = botao.innerHTML; botao.disabled = true; botao.innerHTML = '<span class="carregando"></span>Gerando PDF…';
  try {
    const blob = await gerarPDF(r), nome = nomeArquivo(r);
    const st = await salvarArquivo(blob, nome);
    if (st === 'recusado') toast('Download cancelado');
    return { blob, st };
  } catch (e) {
    await modal('Não foi possível gerar o PDF', e.message || String(e), [{ t: 'Fechar', cls: 'sec' }]);
  } finally { botao.disabled = false; botao.innerHTML = orig; }
}

// ---------- Ações principais ----------
async function novo(perguntar = true) {
  if (perguntar && (ITENS.some(respondido) || reg.meta.responsavel) && !reg.concluido) {
    if (await modal('Começar um novo checklist?', 'O preenchimento atual, que ainda não foi concluído, será apagado.', [{ t: 'Cancelar' }, { t: 'Apagar e começar', cls: 'pri' }]) !== 1) return;
  }
  const resp = reg.meta.responsavel;
  reg = novoRegistro(); reg.meta.responsavel = resp;
  tentou = false; gravarKV('rascunho', reg); pintarTudo(); mostrar('form');
}
$('#b-pdf').onclick = async e => {
  const b = e.currentTarget;
  if (!reg.assinatura && await modal('Gerar sem assinatura?', 'A assinatura do conferente ainda não foi registrada. O PDF terá uma linha em branco para assinar à mão.', [{ t: 'Voltar e assinar' }, { t: 'Gerar assim', cls: 'pri' }]) !== 1) return;
  reg.concluido = true; reg.concluidoEm = reg.concluidoEm || Date.now();
  await gravarKV('rascunho', reg); await guardarNoHistorico(JSON.parse(JSON.stringify(reg)));
  const ret = await emitirPDF(reg, b);
  if (!ret) return;
  ultimoPDF = { blob: ret.blob, nome: nomeArquivo(reg) };
  pintarConcluido(ret.st === 'recusado');
  mostrar('ok');
};

// ---------- Tela de concluído ----------
let ultimoPDF = null;
function pintarConcluido(cancelado) {
  const res = resultado();
  $('#ok-num').textContent = reg.numero;
  $('#ok-transp').textContent = R('transportadora').v || '—';
  $('#ok-data').textContent = `${brData(reg.meta.data)} ${reg.meta.hora}`;
  $('#ok-resp').textContent = reg.meta.responsavel || '—';
  const st = $('#ok-status'); st.className = 'tag ' + (res.ok ? 'ok' : 'nc'); st.textContent = res.ok ? 'Conforme' : `Com não conformidades (${res.nao.length})`;
  $('#ok-arq').textContent = ultimoPDF?.nome || '';
  $('#ok-msg').textContent = cancelado ? 'O download foi cancelado. Toque em "Baixar PDF novamente" para salvar o arquivo.' : noAndroid() ? 'O PDF foi salvo em Downloads › Recebimento e o relatório ficou em "Relatórios concluídos".' : 'O PDF foi gerado e o relatório ficou salvo em "Relatórios concluídos".';
  $('#ok-abrir').hidden = !noAndroid();
  $('#ok-baixar').textContent = noAndroid() ? 'Salvar PDF novamente' : 'Baixar PDF novamente';
  const podeCompartilhar = !noClaude() && ultimoPDF && navigator.canShare && navigator.canShare({ files: [new File([ultimoPDF.blob], ultimoPDF.nome, { type: 'application/pdf' })] });
  $('#ok-share').hidden = !(podeCompartilhar || noAndroid());
}
$('#ok-novo').onclick = () => novo(false);
$('#ok-baixar').onclick = async e => {
  if (!ultimoPDF) return;
  const b = e.currentTarget; b.disabled = true;
  try { const st = await salvarArquivo(ultimoPDF.blob, ultimoPDF.nome); toast(st === 'recusado' ? 'Download cancelado' : 'PDF salvo'); }
  catch (err) { await modal('Não foi possível salvar o PDF', err.message || String(err), [{ t: 'Fechar', cls: 'sec' }]); }
  finally { b.disabled = false; }
};
$('#ok-abrir').onclick = () => window.AndroidApp?.abrirPDF();
$('#ok-share').onclick = async () => { if (noAndroid()) { window.AndroidApp.compartilharPDF(); return; } try { await navigator.share({ files: [new File([ultimoPDF.blob], ultimoPDF.nome, { type: 'application/pdf' })], title: 'Relatório de Recebimento' }); } catch (err) {} };
$('#ok-fechar').onclick = async () => {
  if (noAndroid()) { window.AndroidApp.fechar(); return; }
  try { window.close(); } catch (e) {}
  setTimeout(async () => {
    if (window.closed) return;
    const i = await modal('Fechar a página', 'O navegador não deixa o app se fechar sozinho. Feche esta aba ou o aplicativo pelo botão do próprio celular ou do computador. Seu relatório já está salvo.', [{ t: 'Iniciar novo checklist' }, { t: 'Entendi', cls: 'sec' }]);
    if (i === 0) novo(false);
  }, 300);
};
$('#b-editar').onclick = () => mostrar('form');
$('#b-novo').onclick = () => novo(true);
$('#b-concluir').onclick = concluir;
$('#b-concluir-2').onclick = concluir;
$('#b-voltar').onclick = () => mostrar('form');

// Menu
const menu = $('#menu');
$('#b-menu').onclick = e => { e.stopPropagation(); menu.hidden = !menu.hidden; $('#b-menu').setAttribute('aria-expanded', String(!menu.hidden)); };
document.addEventListener('click', e => { if (!menu.hidden && !menu.contains(e.target)) { menu.hidden = true; $('#b-menu').setAttribute('aria-expanded', 'false'); } });
menu.addEventListener('click', async e => {
  const b = e.target.closest('[data-m]'); if (!b) return;
  menu.hidden = true;
  if (b.dataset.m === 'hist') mostrar('hist');
  if (b.dataset.m === 'novo') novo(true);
  if (b.dataset.m === 'exemplo') preencherExemplo();
  if (b.dataset.m === 'app') instalarApp();
  if (b.dataset.m === 'instalar') { try { const d = await window.claude.use('desktop'); const st = await d.install.state(); if (st === 'installed') d.install.open?.(); else await d.install.request(); } catch (err) { toast('Instalação indisponível aqui. Use o app Claude para desktop.'); } }
});

// Formulário: eventos delegados
$('#perguntas').addEventListener('click', e => {
  const q = e.target.closest('.q'); if (!q) return;
  const it = ITENS.find(i => i.id === q.dataset.id), r = R(it.id);
  const bv = e.target.closest('[data-v]');
  if (bv) { r.v = r.v === bv.dataset.v ? '' : bv.dataset.v; if (pedeComentario(it)) r.aberto = true; }
  const ba = e.target.closest('[data-act]');
  if (ba?.dataset.act === 'comentar') {
    const fixo = pedeComentario(it) || !!r.c.trim();
    r.aberto = fixo ? true : !r.aberto;
    pintarItem(it); if (r.aberto) q.querySelector('textarea').focus(); salvar(); return;
  }
  if (ba?.dataset.act === 'anexar') { itemFoto = it; escolherOrigemFoto(); return; }
  const bd = e.target.closest('[data-del]');
  if (bd) r.fotos = r.fotos.filter(f => f.id !== bd.dataset.del);
  if (bv || bd) { pintarItem(it); pintarProgresso(); salvar(); }
});
$('#perguntas').addEventListener('input', e => {
  const q = e.target.closest('.q'); if (!q) return;
  const it = ITENS.find(i => i.id === q.dataset.id), r = R(it.id);
  if (e.target.matches('[data-in]')) r.v = e.target.value;
  if (e.target.matches('textarea')) r.c = e.target.value.slice(0, MAX_COMENT);
  pintarItem(it); pintarProgresso(); salvar();
});
const aoEscolherFotos = async e => {
  const it = itemFoto, files = [...e.target.files]; if (!it || !files.length) return;
  toast(files.length > 1 ? `Processando ${files.length} fotos…` : 'Processando foto…');
  for (const f of files) { try { R(it.id).fotos.push(await comprimir(f)); } catch (err) { toast('Arquivo ignorado: não é uma imagem válida'); } }
  pintarItem(it); salvar(); toast(files.length > 1 ? `${files.length} fotos anexadas` : 'Foto anexada');
};
$('#file').addEventListener('change', aoEscolherFotos);
$('#file-cam').addEventListener('change', aoEscolherFotos);
// Anexar: no celular pergunta se é câmera ou galeria; no computador abre direto a escolha de arquivos.
// O clique no input acontece dentro do próprio toque no botão, como o navegador exige.
function abrirSeletor(sel) { const inp = $(sel); inp.value = ''; inp.click(); }
function escolherOrigemFoto() {
  if (!matchMedia('(pointer: coarse)').matches) { abrirSeletor('#file'); return; }
  $('#mo-t').textContent = 'Anexar foto';
  $('#mo-p').textContent = 'Tire uma foto agora ou escolha imagens que já estão na galeria.';
  $('#mo-b').innerHTML = `<button class="btn out" data-o="cancelar">Cancelar</button><button class="btn sec" data-o="galeria">${ico('i-galeria', 22)}Galeria</button><button class="btn pri" data-o="camera">${ico('i-camera', 22)}Tirar foto</button>`;
  $('#modal').hidden = false;
  const fim = () => { $('#modal').hidden = true; $('#mo-b').onclick = null; document.removeEventListener('keydown', tecla); };
  const tecla = e => { if (e.key === 'Escape') fim(); };
  document.addEventListener('keydown', tecla);
  $('#mo-b').onclick = e => {
    const b = e.target.closest('[data-o]'); if (!b) return;
    fim();
    if (b.dataset.o === 'camera') abrirSeletor('#file-cam');
    if (b.dataset.o === 'galeria') abrirSeletor('#file');
  };
}
const metaCampo = (sel, k) => $(sel).addEventListener('input', e => { reg.meta[k] = e.target.value; pintarMeta(); salvar(); });
metaCampo('#m-data', 'data'); metaCampo('#m-hora', 'hora'); metaCampo('#m-resp', 'responsavel');
$('#lista-lado').addEventListener('click', e => { const b = e.target.closest('[data-ir]'); if (b) $('#q-' + b.dataset.ir).scrollIntoView({ behavior: 'smooth', block: 'center' }); });

// ---------- Exemplo (dados fictícios) ----------
function fotoExemplo(rot, fundo) {
  const c = document.createElement('canvas'); c.width = 800; c.height = 600; const g = c.getContext('2d');
  g.fillStyle = fundo; g.fillRect(0, 0, 800, 600);
  g.fillStyle = 'rgba(0,0,0,.12)'; g.fillRect(0, 430, 800, 170);
  g.fillStyle = '#c9a77a'; g.fillRect(230, 200, 340, 240); g.fillStyle = '#b8935f'; g.beginPath(); g.moveTo(230, 200); g.lineTo(300, 140); g.lineTo(640, 140); g.lineTo(570, 200); g.fill();
  g.fillStyle = '#a5824f'; g.beginPath(); g.moveTo(570, 200); g.lineTo(640, 140); g.lineTo(640, 380); g.lineTo(570, 440); g.fill();
  g.fillStyle = '#e9dcc4'; g.fillRect(380, 200, 40, 240);
  g.fillStyle = '#fff'; g.font = '600 30px "Exo 2", Arial'; g.fillText(rot, 30, 560);
  return { id: uid(), src: c.toDataURL('image/jpeg', 0.75), w: 800, h: 600, ts: Date.now() };
}
async function preencherExemplo() {
  if (ITENS.some(respondido) && await modal('Substituir pelo exemplo?', 'O preenchimento atual será trocado por dados fictícios de exemplo.', [{ t: 'Cancelar' }, { t: 'Usar exemplo', cls: 'pri' }]) !== 1) return;
  reg = novoRegistro(); reg.exemplo = true;
  reg.meta.responsavel = 'Conferente Exemplo';
  Object.assign(R('transportadora'), { v: 'Transportadora Exemplo Ltda.' });
  Object.assign(R('qtd_nfs'), { v: '3' });
  Object.assign(R('manuseio'), { v: 'sim' });
  Object.assign(R('integridade'), { v: 'nao', c: 'Duas caixas do palete 2 chegaram com a lateral amassada e a fita de lacre rompida. Conteúdo conferido sem avaria aparente; ocorrência registrada com o motorista.', fotos: [fotoExemplo('Exemplo: palete 2, lateral amassada', '#6f7a70'), fotoExemplo('Exemplo: lacre rompido', '#7d8679')] });
  Object.assign(R('processos'), { v: 'sim' });
  Object.assign(R('avaliacao'), { v: 'regular', c: 'Chegou dentro da janela de recebimento, mas sem o agendamento confirmado.' });
  tentou = false; salvar(); pintarTudo(); mostrar('form'); toast('Exemplo preenchido com dados fictícios');
}

// ---------- Modo de tela: PC ou Celular ----------
function aplicarModo(m, guardar) {
  document.documentElement.classList.toggle('modo-pc', m === 'pc');
  document.documentElement.classList.toggle('modo-cel', m === 'cel');
  document.querySelectorAll('[data-modo]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.modo === m)));
  if (guardar) { try { localStorage.setItem('rr.modo', m); } catch (e) {} }
  if (vista === 'rev') requestAnimationFrame(prepararAssinatura);
}
let modoSalvo = null; try { modoSalvo = localStorage.getItem('rr.modo'); } catch (e) {}
aplicarModo(modoSalvo || (matchMedia('(min-width: 1000px)').matches ? 'pc' : 'cel'), false);
document.querySelector('.modo').addEventListener('click', e => {
  const b = e.target.closest('[data-modo]'); if (!b) return;
  aplicarModo(b.dataset.modo, true); toast(b.dataset.modo === 'pc' ? 'Modo PC' : 'Modo Celular');
});

// Botão "voltar" do Android: fecha janela, menu ou volta à tela anterior antes de sair do app.
window.voltarApp = () => {
  if (!$('#modal').hidden) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return true; }
  if (!$('#menu').hidden) { $('#menu').hidden = true; return true; }
  if (vista === 'rev' || vista === 'hist') { mostrar('form'); return true; }
  return false;
};

// ---------- Instalar como aplicativo (versão publicada na internet) ----------
let pedidoInstalar = null;
const ehIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const jaInstalado = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const podeOferecer = () => location.protocol === 'https:' && !noClaude() && !noAndroid() && !jaInstalado();
function mostrarOfertaApp() {
  if (!podeOferecer()) return;
  $('#m-app').hidden = false;
  let dispensado = false; try { dispensado = localStorage.getItem('rr.banner') === 'nao'; } catch (e) {}
  if (!dispensado) {
    $('#ban-ico').src = 'img/icon-192.png';
    if (ehIOS && !pedidoInstalar) { $('#ban-txt').textContent = 'Toque em Compartilhar e depois em "Adicionar à Tela de Início".'; $('#ban-sim').textContent = 'Ver como fazer'; }
    $('#ban-app').hidden = false;
  }
}
async function instalarApp() {
  if (pedidoInstalar) {
    pedidoInstalar.prompt();
    const r = await pedidoInstalar.userChoice.catch(() => null);
    pedidoInstalar = null;
    if (r && r.outcome === 'accepted') { $('#ban-app').hidden = true; $('#m-app').hidden = true; }
    return;
  }
  if (ehIOS) await modal('Instalar no iPhone', 'Abra este endereço no Safari, toque no botão Compartilhar (quadrado com seta para cima) e escolha "Adicionar à Tela de Início". Depois toque em Adicionar.', [{ t: 'Entendi', cls: 'sec' }]);
  else await modal('Instalar no celular', 'No Chrome, toque em ⋮ (três pontinhos) e escolha "Instalar app" ou "Adicionar à tela inicial".', [{ t: 'Entendi', cls: 'sec' }]);
}
addEventListener('beforeinstallprompt', e => { e.preventDefault(); pedidoInstalar = e; mostrarOfertaApp(); });
addEventListener('appinstalled', () => { $('#ban-app').hidden = true; $('#m-app').hidden = true; toast('Aplicativo instalado'); });
$('#ban-sim').onclick = instalarApp;
$('#ban-nao').onclick = () => { $('#ban-app').hidden = true; try { localStorage.setItem('rr.banner', 'nao'); } catch (e) {} };
if (ehIOS) mostrarOfertaApp();

// ---------- Início ----------
$('#logo').src = window.LOGO_ALICERCE || 'img/logo-alicerce.png';
montarForm();
pintarTudo();
lerKV('rascunho').then(r => {
  if (r && r.meta && r.resp) { reg = r; reg.meta.unidade = UNIDADE; reg.meta.unidadeOutra = ''; if (reg.concluido) { reg = novoRegistro(); reg.meta.responsavel = r.meta.responsavel; } pintarTudo(); }
});
// Pré-carrega as bibliotecas do PDF sem atrasar a abertura
setTimeout(() => { carregarLibs().catch(() => {}); carregarFontes(); }, 1500);
// Instalação no computador pelo Claude Desktop (quando aberto dentro do Claude)
if (noClaude()) Promise.resolve().then(() => window.claude.use('desktop')).then(async d => {
  const st = await d?.install?.state?.();
  if (st === 'available' || st === 'installed') { const m = $('#m-instalar'); m.hidden = false; if (st === 'installed') m.lastChild.textContent = 'Abrir app no computador'; }
}).catch(() => {});
// Instalação como aplicativo (só quando servido por https ou localhost)
if ('serviceWorker' in navigator && !noClaude() && !noAndroid() && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
}
