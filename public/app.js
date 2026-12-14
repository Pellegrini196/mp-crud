'use strict';
const $ = (s, el = document) => el.querySelector(s);
const CANAL = { mercado_livre: 'Mercado Livre', hotmart: 'Hotmart', manual: 'Manual' };
const STATUS = { pago: 'Pago', estornado: 'Estornado', bloqueado: 'Bloqueado' };
const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const dataHora = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });

let estado = { pagina: 1, total: 0, editando: null };

// Tema
const raiz = document.documentElement;
try { const t = localStorage.getItem('tema'); if (t) raiz.dataset.theme = t; } catch (e) {}
function rotuloTema() { const b = $('#tema'); const r = raiz.dataset.theme === 'dark' ? 'Mudar para o tema claro' : 'Mudar para o tema escuro'; if (b) { b.setAttribute('aria-label', r); b.title = r; } }
rotuloTema();
$('#tema').addEventListener('click', () => {
  raiz.dataset.theme = raiz.dataset.theme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('tema', raiz.dataset.theme); } catch (e) {}
  rotuloTema();
});

// Formatação
const digitos = (v) => String(v || '').replace(/\D/g, '');
function fmtDoc(v) {
  const d = digitos(v);
  if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  return v || '';
}
function fmtTel(v) {
  const d = digitos(v);
  if (d.length === 11) return d.replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3');
  if (d.length === 10) return d.replace(/(\d{2})(\d{4})(\d{4})/, '($1) $2-$3');
  return v || '';
}
function paraInputLocal(iso) {
  const d = new Date(iso);
  const p = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(d);
  return p.replace(' ', 'T');
}
const paraNumero = (v) => { v = String(v).trim(); return v.includes(',') ? v.replace(/\./g, '').replace(',', '.') : v; };
function cpfValido(c) {
  if (/^(\d)\1{10}$/.test(c)) return false;
  for (const n of [9, 10]) { let s = 0; for (let i = 0; i < n; i++) s += +c[i] * (n + 1 - i); if ((s * 10) % 11 % 10 !== +c[n]) return false; }
  return true;
}
function cnpjValido(c) {
  if (/^(\d)\1{13}$/.test(c)) return false;
  const p = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  for (const n of [12, 13]) { let s = 0; for (let i = 0; i < n; i++) s += +c[i] * p[i + 13 - n]; const r = s % 11; if ((r < 2 ? 0 : 11 - r) !== +c[n]) return false; }
  return true;
}
const deInputLocal = (v) => v ? new Date(v + ':00-03:00').toISOString() : '';

function el(tag, attrs = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v);
  }
  for (const f of filhos) if (f != null) e.append(f);
  return e;
}

const SVGNS = 'http://www.w3.org/2000/svg';
const ICONES = {
  editar: ['M12 20h9', 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z'],
  excluir: ['M3 6h18', 'M8 6V4h8v2', 'M19 6l-1 14H6L5 6', 'M10 11v6', 'M14 11v6'],
};
function icone(nome, rotulo, acao) {
  const svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
  for (const d of ICONES[nome]) { const p = document.createElementNS(SVGNS, 'path'); p.setAttribute('d', d); svg.append(p); }
  const b = el('button', { type: 'button', class: 'icone-btn' + (nome === 'excluir' ? ' perigo' : ''), 'aria-label': rotulo, title: rotulo, onclick: acao });
  b.append(svg);
  return b;
}

function avisar(msg, erro = false) {
  const a = $('#aviso');
  a.textContent = msg; a.className = 'aviso' + (erro ? ' erro' : ''); a.hidden = false;
  clearTimeout(avisar.t); avisar.t = setTimeout(() => (a.hidden = true), 5000);
}

async function api(metodo, url, corpo) {
  const r = await fetch(url, { method: metodo, headers: corpo ? { 'Content-Type': 'application/json' } : {}, body: corpo ? JSON.stringify(corpo) : undefined });
  const dados = r.status === 204 ? null : await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error((dados && dados.mensagem) || 'Não foi possível concluir a operação.'), { dados, status: r.status });
  return dados;
}

// Lista
async function carregar(contar = false) {
  marcarResumo();
  if (contar) atualizarResumo();
  const f = new FormData($('#filtros'));
  const qs = new URLSearchParams();
  for (const [k, v] of f) if (v) qs.set(k, v);
  qs.set('pagina', estado.pagina);
  const corpo = $('#linhas');
  try {
    const r = await api('GET', '/api/licencas?' + qs);
    estado.total = r.total;
    corpo.replaceChildren();
    const excluidas = f.get('excluidas') === '1';
    if (!r.itens.length) {
      const msg = excluidas ? 'Nenhuma licença excluída.' : (qs.has('q') || qs.has('status') || qs.has('canal') ? 'Nenhuma licença encontrada com estes filtros.' : 'Nenhuma licença cadastrada.');
      corpo.append(el('tr', {}, el('td', { colspan: 7, class: 'vazio' }, msg)));
    }
    for (const l of r.itens) {
      const acoes = excluidas
        ? [el('button', { type: 'button', class: 'btn contorno pequeno', onclick: () => restaurar(l) }, 'Restaurar')]
        : [icone('editar', 'Editar licença de ' + l.cliente_nome, () => abrirForm(l)),
           icone('excluir', 'Excluir licença de ' + l.cliente_nome, () => excluir(l))];
      corpo.append(el('tr', {},
        el('td', { class: 'data', 'data-rotulo': 'Pago em' }, dataHora.format(new Date(l.pago_em)).replace(', ', ' ')),
        el('td', { class: 'cliente', 'data-rotulo': 'Cliente' }, el('div', { class: 'forte' }, l.cliente_nome), el('div', { class: 'linha2' }, l.cliente_email)),
        el('td', { class: 'chave', 'data-rotulo': 'Chave' }, l.chave),
        el('td', { class: 'canal', 'data-rotulo': 'Canal e pedido' }, el('div', {}, CANAL[l.canal]), el('div', { class: 'linha2 mono' }, l.pedido || 'sem pedido')),
        el('td', { class: 'num', 'data-rotulo': 'Valor' }, moeda.format(+l.valor)),
        el('td', { class: 'st-' + l.status, 'data-rotulo': 'Status' }, STATUS[l.status]),
        el('td', { class: 'acoes-linha' }, ...acoes)));
    }
    const ini = r.total ? (r.pagina - 1) * r.porPagina + 1 : 0;
    const fim = Math.min(r.pagina * r.porPagina, r.total);
    $('#contagem').textContent = r.total ? `${r.total} ${r.total === 1 ? 'registro' : 'registros'} · exibindo ${ini}–${fim}` : '0 registros';
    $('#anterior').disabled = r.pagina <= 1;
    $('#proxima').disabled = fim >= r.total;
  } catch (e) {
    corpo.replaceChildren(el('tr', {}, el('td', { colspan: 7, class: 'vazio' }, 'Não foi possível consultar os registros.')));
  }
}

let atraso;
$('#filtros').addEventListener('input', () => { clearTimeout(atraso); atraso = setTimeout(() => { estado.pagina = 1; carregar(); }, 250); });
$('#filtros').addEventListener('submit', (e) => e.preventDefault());
$('#anterior').addEventListener('click', () => { estado.pagina--; carregar(); });
$('#proxima').addEventListener('click', () => { estado.pagina++; carregar(); });

// Formulário
const form = $('#form');
const dlgForm = $('#dlg-form');
document.querySelectorAll('[data-fechar]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

function limparErros() {
  form.querySelectorAll('.campo').forEach((c) => { c.classList.remove('invalido'); c.querySelectorAll('[aria-invalid]').forEach((x) => x.removeAttribute('aria-invalid')); const s = $('small', c); if (s) s.textContent = ''; });
  $('#form-erro').hidden = true;
}
function mostrarErros(erros) {
  let primeiro;
  for (const [nome, msg] of Object.entries(erros)) {
    const campo = form.elements[nome];
    if (!campo) continue;
    const c = campo.closest('.campo');
    c.classList.add('invalido'); $('small', c).textContent = msg;
    campo.setAttribute('aria-invalid', 'true');
    primeiro = primeiro || campo;
  }
  if (primeiro) primeiro.focus();
}

function atualizarPedido() { $('#pedido-obr').hidden = form.elements.canal.value === 'manual'; }
form.elements.canal.addEventListener('change', atualizarPedido);
form.elements.cliente_documento.addEventListener('blur', (e) => (e.target.value = fmtDoc(e.target.value)));
form.elements.cliente_telefone.addEventListener('blur', (e) => (e.target.value = fmtTel(e.target.value)));

function abrirForm(l) {
  form.reset(); limparErros();
  estado.editando = l ? l.id : null;
  $('#form-titulo').textContent = l ? 'Editar licença' : 'Nova licença';
  $('#form-chave').textContent = l ? 'Chave ' + l.chave : 'A chave é gerada ao salvar.';
  $('#salvar').textContent = l ? 'Salvar alterações' : 'Criar licença';
  if (l) {
    for (const k of ['cliente_nome', 'cliente_email', 'canal', 'pedido', 'status']) form.elements[k].value = l[k] || '';
    form.elements.cliente_documento.value = fmtDoc(l.cliente_documento);
    form.elements.cliente_telefone.value = fmtTel(l.cliente_telefone);
    form.elements.valor.value = String(l.valor).replace('.', ',');
    form.elements.pago_em.value = paraInputLocal(l.pago_em);
  } else {
    form.elements.pago_em.value = paraInputLocal(new Date().toISOString());
  }
  atualizarPedido();
  dlgForm.showModal();
  form.elements.cliente_nome.focus();
}
$('#nova').addEventListener('click', () => abrirForm(null));

function validarLocal(d) {
  const e = {};
  const tam = [...d.cliente_nome.trim()].length;
  if (tam < 3 || tam > 120) e.cliente_nome = 'O nome deve ter de 3 a 120 caracteres.';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.cliente_email.trim())) e.cliente_email = 'E-mail inválido. Use o formato nome@dominio.com.';
  const doc = digitos(d.cliente_documento);
  if (doc && !((doc.length === 11 && cpfValido(doc)) || (doc.length === 14 && cnpjValido(doc)))) e.cliente_documento = 'CPF ou CNPJ inválido.';
  const tel = digitos(d.cliente_telefone);
  if (tel && (tel.length < 10 || tel.length > 11)) e.cliente_telefone = 'Telefone inválido. Use DDD e número, com 10 ou 11 dígitos.';
  if (!d.canal) e.canal = 'Escolha o canal de venda.';
  if (d.canal && d.canal !== 'manual' && !d.pedido.trim()) e.pedido = 'Informe o número do pedido.';
  const v = Number(paraNumero(d.valor));
  if (d.valor === '' || !Number.isFinite(v) || v < 0 || v > 99999999.99) e.valor = 'Informe um valor igual ou maior que zero.';
  if (!d.pago_em) e.pago_em = 'Informe a data do pagamento.';
  else if (new Date(deInputLocal(d.pago_em)) > new Date()) e.pago_em = 'A data do pagamento não pode ser no futuro.';
  return e;
}

form.addEventListener('submit', async (ev) => {
  ev.preventDefault(); limparErros();
  const d = Object.fromEntries(new FormData(form));
  const erros = validarLocal(d);
  if (Object.keys(erros).length) return mostrarErros(erros);
  const corpo = { ...d, valor: paraNumero(d.valor), pago_em: deInputLocal(d.pago_em) };
  $('#salvar').disabled = true;
  try {
    if (estado.editando) { await api('PUT', '/api/licencas/' + estado.editando, corpo); avisar('Alterações salvas.'); }
    else { const l = await api('POST', '/api/licencas', corpo); avisar('Licença criada. Chave ' + l.chave + '.'); }
    dlgForm.close(); carregar(true);
  } catch (e) {
    if (e.dados && e.dados.erros) mostrarErros(e.dados.erros);
    else { const b = $('#form-erro'); b.textContent = e.message; b.hidden = false; }
  } finally { $('#salvar').disabled = false; }
});

// Confirmações
const dlgConf = $('#dlg-confirma');
function confirmar(titulo, texto, botao, acao) {
  $('#conf-titulo').textContent = titulo; $('#conf-texto').textContent = texto;
  const ok = $('#conf-ok'); ok.textContent = botao;
  ok.onclick = async () => { ok.disabled = true; try { await acao(); dlgConf.close(); } finally { ok.disabled = false; } };
  dlgConf.showModal();
}
function excluir(l) {
  confirmar('Excluir licença', `A licença ${l.chave} de ${l.cliente_nome} sai da lista de ativas. O registro permanece no banco e pode ser restaurado em Exibir: Excluídas.`, 'Excluir licença', async () => {
    try { await api('DELETE', '/api/licencas/' + l.id); avisar('Licença excluída.'); carregar(true); }
    catch (e) { avisar(e.message, true); }
  });
}
async function restaurar(l) {
  try { await api('POST', `/api/licencas/${l.id}/restaurar`); avisar('Licença restaurada.'); carregar(true); }
  catch (e) { avisar(e.message, true); }
}

api('GET', '/api/eu').then((eu) => {
  const p = $('#conectado');
  p.append('Conectado como ', el('strong', {}, eu.usuario));
  if (eu.teste) p.append(el('span', { class: 'teste' }, 'Conta de testes automatizados'));
}).catch(() => {});

// Resumo e filtros rápidos da barra lateral
async function atualizarResumo() {
  try {
    const r = await api('GET', '/api/licencas/resumo');
    document.querySelectorAll('[data-n]').forEach((b) => { b.textContent = r[b.dataset.n] ?? '–'; });
  } catch (e) { /* o resumo é auxiliar; a lista segue funcionando */ }
}
function marcarResumo() {
  const f = $('#filtros').elements;
  const st = f.status.value, ca = f.canal.value, ex = f.excluidas.value, q = f.q.value;
  document.querySelectorAll('.chip').forEach((b) => {
    const c = b.dataset.campo, v = b.dataset.valor;
    let ativo = false;
    if (c === 'todas') ativo = !st && !ca && !ex && !q;
    else if (c === 'excluidas') ativo = ex === '1' && !st && !ca;
    else ativo = !ex && f[c].value === v && !(c === 'status' ? ca : st);
    b.classList.toggle('ativo', ativo);
    b.setAttribute('aria-pressed', ativo ? 'true' : 'false');
  });
}
document.querySelectorAll('.chip').forEach((b) => b.addEventListener('click', () => {
  const f = $('#filtros').elements;
  f.q.value = ''; f.status.value = ''; f.canal.value = ''; f.excluidas.value = '';
  if (b.dataset.campo !== 'todas') f[b.dataset.campo].value = b.dataset.valor;
  estado.pagina = 1; carregar();
}));

carregar(true);
