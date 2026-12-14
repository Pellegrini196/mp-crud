// Servidor de licenças do MP - Auditoria de Rede (CRUD acadêmico)
require('dotenv').config();
const express = require('express');
const crypto = require('crypto');
const { Pool } = require('pg');

const pool = new Pool({
  host: process.env.PGHOST || '127.0.0.1',
  database: process.env.PGDATABASE || 'licencas',
  user: process.env.PGUSER || 'licencas_app',
  password: process.env.PGPASSWORD,
  max: 5,
});
pool.on('error', (e) => console.error('Erro no pool do PostgreSQL:', e.message));

// Encaminha erros de handlers async para o middleware de erro (Express 4)
const rota = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 'loopback'); // o NGINX local repassa o IP real (CF-Connecting-IP)

// ---- Autenticação HTTP Basic com bloqueio por tentativas ----
// Usuários em usuarios.json: { "nome": "scrypt$<sal hex>$<hash hex>" } (deploy/definir-senha.js)
const fs = require('fs');
const ARQ_USUARIOS = process.env.AUTH_USERS_FILE || __dirname + '/usuarios.json';
let usuarios = {};
function carregarUsuarios() {
  try { usuarios = JSON.parse(fs.readFileSync(ARQ_USUARIOS, 'utf8')); }
  catch { usuarios = {}; }
  if (process.env.AUTH_HASH && !usuarios[process.env.AUTH_USER || 'professor'])
    usuarios[process.env.AUTH_USER || 'professor'] = process.env.AUTH_HASH;
}
carregarUsuarios();
process.on('SIGHUP', carregarUsuarios);
const HASH_FALSO = 'scrypt$' + '00'.repeat(16) + '$' + '00'.repeat(32);
const MAX_FALHAS = 5, JANELA_MS = 15 * 60 * 1000, BLOQUEIO_MS = 15 * 60 * 1000;
const falhas = new Map(); // ip -> { n, inicio, bloqueadoAte }

function senhaConfere(user, senha) {
  const existe = Object.prototype.hasOwnProperty.call(usuarios, user);
  // usuário inexistente também calcula o scrypt, para não revelar quem existe pelo tempo de resposta
  const [alg, salHex, hashHex] = (existe ? usuarios[user] : HASH_FALSO).split('$');
  if (alg !== 'scrypt' || !salHex || !hashHex) return false;
  const esperado = Buffer.from(hashHex, 'hex');
  const calc = crypto.scryptSync(senha, Buffer.from(salHex, 'hex'), esperado.length);
  return crypto.timingSafeEqual(calc, esperado) && existe;
}

app.use((req, res, next) => {
  if (req.path === '/robots.txt') return next();
  const ip = req.ip, agora = Date.now();
  let f = falhas.get(ip);
  if (f && f.bloqueadoAte > agora) {
    res.set('Retry-After', String(Math.ceil((f.bloqueadoAte - agora) / 1000)));
    return res.status(429).type('text/plain').send('Muitas tentativas de acesso. Tente de novo em 15 minutos.');
  }
  const m = /^Basic ([A-Za-z0-9+/=]+)$/.exec(req.get('authorization') || '');
  if (m) {
    const txt = Buffer.from(m[1], 'base64').toString('utf8');
    const i = txt.indexOf(':');
    if (i > 0 && senhaConfere(txt.slice(0, i), txt.slice(i + 1))) { falhas.delete(ip); req.usuario = txt.slice(0, i); return next(); }
    if (!f || agora - f.inicio > JANELA_MS) f = { n: 0, inicio: agora, bloqueadoAte: 0 };
    f.n++;
    if (f.n >= MAX_FALHAS) { f.bloqueadoAte = agora + BLOQUEIO_MS; console.warn(`Acesso bloqueado por 15 min: ${ip}`); }
    falhas.set(ip, f);
  }
  res.set('WWW-Authenticate', 'Basic realm="MP Auditoria", charset="UTF-8"');
  res.status(401).type('text/plain').send('Acesso restrito. Informe usuário e senha.');
});
setInterval(() => { const a = Date.now(); for (const [ip, f] of falhas) if (f.bloqueadoAte < a && a - f.inicio > JANELA_MS) falhas.delete(ip); }, 60_000).unref();

app.use(express.json({ limit: '20kb' }));

// Quem está conectado (a conta "teste-ia" é exclusiva para testes automatizados)
app.get('/api/eu', (req, res) => res.json({ usuario: req.usuario, teste: req.usuario === 'teste-ia' }));
app.use(express.static(__dirname + '/public', { index: 'index.html' }));

const CANAIS = ['mercado_livre', 'hotmart', 'manual'];
const STATUS = ['pago', 'estornado', 'bloqueado'];
const CAMPOS = 'id, chave, cliente_nome, cliente_email, cliente_documento, cliente_telefone, canal, pedido, valor, pago_em, status, criada_em, atualizada_em, excluida_em';

function gerarChave() {
  const alfabeto = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const blocos = [];
  for (let b = 0; b < 4; b++) {
    let s = '';
    for (let i = 0; i < 4; i++) s += alfabeto[crypto.randomInt(alfabeto.length)];
    blocos.push(s);
  }
  return 'MPAU-' + blocos.join('-');
}

function cpfValido(c) {
  if (/^(\d)\1{10}$/.test(c)) return false;
  for (const n of [9, 10]) {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += +c[i] * (n + 1 - i);
    const dv = (soma * 10) % 11 % 10;
    if (dv !== +c[n]) return false;
  }
  return true;
}

function cnpjValido(c) {
  if (/^(\d)\1{13}$/.test(c)) return false;
  const pesos = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  for (const n of [12, 13]) {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += +c[i] * pesos[i + 13 - n];
    const r = soma % 11;
    const dv = r < 2 ? 0 : 11 - r;
    if (dv !== +c[n]) return false;
  }
  return true;
}

const soDigitos = (v) => (v == null ? '' : String(v).replace(/\D/g, ''));
const texto = (v) => (v == null ? '' : String(v).trim());

// Valida e normaliza o corpo. Devolve { dados, erros }.
function validar(corpo) {
  const erros = {};
  const d = {};

  d.cliente_nome = texto(corpo.cliente_nome);
  const tamNome = [...d.cliente_nome].length;
  if (tamNome < 3 || tamNome > 120)
    erros.cliente_nome = 'O nome deve ter de 3 a 120 caracteres.';

  d.cliente_email = texto(corpo.cliente_email).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.cliente_email) || d.cliente_email.length > 254)
    erros.cliente_email = 'E-mail inválido. Use o formato nome@dominio.com.';

  d.cliente_documento = soDigitos(corpo.cliente_documento) || null;
  if (d.cliente_documento) {
    const ok = (d.cliente_documento.length === 11 && cpfValido(d.cliente_documento)) ||
               (d.cliente_documento.length === 14 && cnpjValido(d.cliente_documento));
    if (!ok) erros.cliente_documento = 'CPF ou CNPJ inválido.';
  }

  d.cliente_telefone = soDigitos(corpo.cliente_telefone) || null;
  if (d.cliente_telefone && !/^\d{10,11}$/.test(d.cliente_telefone))
    erros.cliente_telefone = 'Telefone inválido. Use DDD e número, com 10 ou 11 dígitos.';

  d.canal = texto(corpo.canal);
  if (!CANAIS.includes(d.canal)) erros.canal = 'Escolha o canal de venda.';

  d.pedido = texto(corpo.pedido) || null;
  if (d.pedido && d.pedido.length > 40) erros.pedido = 'O pedido deve ter até 40 caracteres.';
  if (!d.pedido && d.canal && d.canal !== 'manual') erros.pedido = 'Informe o número do pedido.';

  const valor = Number(String(corpo.valor ?? '').replace(',', '.'));
  if (corpo.valor === '' || corpo.valor == null || !Number.isFinite(valor) || valor < 0 || valor > 99999999.99)
    erros.valor = 'Informe um valor igual ou maior que zero.';
  d.valor = Math.round(valor * 100) / 100;

  const pago = new Date(corpo.pago_em);
  if (!corpo.pago_em || isNaN(pago)) erros.pago_em = 'Informe a data do pagamento.';
  else if (pago.getTime() > Date.now() + 60_000) erros.pago_em = 'A data do pagamento não pode ser no futuro.';
  d.pago_em = isNaN(pago) ? null : pago.toISOString();

  d.status = texto(corpo.status) || 'pago';
  if (!STATUS.includes(d.status)) erros.status = 'Status inválido.';

  return { dados: d, erros };
}

function erroBanco(res, e) {
  if (e.code === '23505') {
    if (String(e.constraint).includes('pedido'))
      return res.status(409).json({ erros: { pedido: 'Já existe uma licença com este pedido neste canal, inclusive entre as excluídas.' } });
    return res.status(409).json({ mensagem: 'Registro duplicado.' });
  }
  if (e.code === '23514') return res.status(400).json({ mensagem: 'Dados fora das regras do cadastro.' });
  console.error(e);
  return res.status(500).json({ mensagem: 'Não foi possível salvar. Tente de novo em instantes.' });
}

const idValido = (v) => /^\d{1,9}$/.test(v);

// Lista com busca, filtros e paginação
app.get('/api/licencas', async (req, res) => {
  try {
    const cond = [];
    const params = [];
    cond.push(req.query.excluidas === '1' ? 'excluida_em IS NOT NULL' : 'excluida_em IS NULL');
    const q = texto(req.query.q).slice(0, 100);
    if (q) {
      params.push('%' + q.replace(/[\\%_]/g, '\\$&') + '%');
      const p = '$' + params.length;
      cond.push(`(cliente_nome ILIKE ${p} OR cliente_email ILIKE ${p} OR chave ILIKE ${p} OR pedido ILIKE ${p})`);
    }
    if (STATUS.includes(req.query.status)) { params.push(req.query.status); cond.push('status = $' + params.length); }
    if (CANAIS.includes(req.query.canal)) { params.push(req.query.canal); cond.push('canal = $' + params.length); }
    const pagina = Math.max(1, Math.min(10000, parseInt(req.query.pagina, 10) || 1));
    const where = 'WHERE ' + cond.join(' AND ');
    const total = await pool.query(`SELECT count(*)::int AS n FROM licencas ${where}`, params);
    params.push(20, (pagina - 1) * 20);
    const r = await pool.query(
      `SELECT ${CAMPOS} FROM licencas ${where} ORDER BY pago_em DESC, id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params);
    res.json({ itens: r.rows, total: total.rows[0].n, pagina, porPagina: 20 });
  } catch (e) {
    console.error(e);
    res.status(500).json({ mensagem: 'Não foi possível consultar os registros.' });
  }
});

// Resumo para a barra lateral (uma consulta, só contagens)
app.get('/api/licencas/resumo', rota(async (req, res) => {
  const r = await pool.query(`SELECT
      count(*) FILTER (WHERE excluida_em IS NULL)::int AS ativas,
      count(*) FILTER (WHERE excluida_em IS NULL AND status = 'pago')::int AS pago,
      count(*) FILTER (WHERE excluida_em IS NULL AND status = 'estornado')::int AS estornado,
      count(*) FILTER (WHERE excluida_em IS NULL AND status = 'bloqueado')::int AS bloqueado,
      count(*) FILTER (WHERE excluida_em IS NULL AND canal = 'mercado_livre')::int AS mercado_livre,
      count(*) FILTER (WHERE excluida_em IS NULL AND canal = 'hotmart')::int AS hotmart,
      count(*) FILTER (WHERE excluida_em IS NULL AND canal = 'manual')::int AS manual,
      count(*) FILTER (WHERE excluida_em IS NOT NULL)::int AS excluidas
    FROM licencas`);
  res.json(r.rows[0]);
}));

app.get('/api/licencas/:id', rota(async (req, res) => {
  if (!idValido(req.params.id)) return res.status(404).json({ mensagem: 'Licença não encontrada.' });
  const r = await pool.query(`SELECT ${CAMPOS} FROM licencas WHERE id = $1 AND excluida_em IS NULL`, [req.params.id]);
  if (!r.rowCount) return res.status(404).json({ mensagem: 'Licença não encontrada.' });
  res.json(r.rows[0]);
}));

app.post('/api/licencas', async (req, res) => {
  const { dados: d, erros } = validar(req.body || {});
  if (Object.keys(erros).length) return res.status(400).json({ erros });
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    try {
      const r = await pool.query(
        `INSERT INTO licencas (chave, cliente_nome, cliente_email, cliente_documento, cliente_telefone, canal, pedido, valor, pago_em, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING ${CAMPOS}`,
        [gerarChave(), d.cliente_nome, d.cliente_email, d.cliente_documento, d.cliente_telefone,
         d.canal, d.pedido, d.valor, d.pago_em, d.status]);
      return res.status(201).json(r.rows[0]);
    } catch (e) {
      if (e.code === '23505' && String(e.constraint).includes('chave')) continue;
      return erroBanco(res, e);
    }
  }
  res.status(500).json({ mensagem: 'Não foi possível gerar a chave. Tente de novo.' });
});

app.put('/api/licencas/:id', async (req, res) => {
  if (!idValido(req.params.id)) return res.status(404).json({ mensagem: 'Licença não encontrada.' });
  const { dados: d, erros } = validar(req.body || {});
  if (Object.keys(erros).length) return res.status(400).json({ erros });
  try {
    const r = await pool.query(
      `UPDATE licencas SET cliente_nome=$1, cliente_email=$2, cliente_documento=$3, cliente_telefone=$4,
         canal=$5, pedido=$6, valor=$7, pago_em=$8, status=$9, atualizada_em=now()
       WHERE id=$10 AND excluida_em IS NULL RETURNING ${CAMPOS}`,
      [d.cliente_nome, d.cliente_email, d.cliente_documento, d.cliente_telefone,
       d.canal, d.pedido, d.valor, d.pago_em, d.status, req.params.id]);
    if (!r.rowCount) return res.status(404).json({ mensagem: 'Licença não encontrada.' });
    res.json(r.rows[0]);
  } catch (e) { erroBanco(res, e); }
});

// Exclusão lógica
app.delete('/api/licencas/:id', rota(async (req, res) => {
  if (!idValido(req.params.id)) return res.status(404).json({ mensagem: 'Licença não encontrada.' });
  const r = await pool.query(
    'UPDATE licencas SET excluida_em=now(), atualizada_em=now() WHERE id=$1 AND excluida_em IS NULL', [req.params.id]);
  if (!r.rowCount) return res.status(404).json({ mensagem: 'Licença não encontrada.' });
  res.status(204).end();
}));

app.post('/api/licencas/:id/restaurar', rota(async (req, res) => {
  if (!idValido(req.params.id)) return res.status(404).json({ mensagem: 'Licença não encontrada.' });
  const r = await pool.query(
    'UPDATE licencas SET excluida_em=NULL, atualizada_em=now() WHERE id=$1 AND excluida_em IS NOT NULL', [req.params.id]);
  if (!r.rowCount) return res.status(404).json({ mensagem: 'Licença não encontrada.' });
  res.status(204).end();
}));

app.use('/api', (req, res) => res.status(404).json({ mensagem: 'Rota não encontrada.' }));
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ mensagem: 'Requisição inválida.' });
  console.error(err);
  if (res.headersSent) return next(err);
  res.status(500).json({ mensagem: 'Erro interno. Tente de novo em instantes.' });
});

const porta = +process.env.PORT || 3000;
app.listen(porta, '127.0.0.1', () => console.log('Licenças ouvindo em 127.0.0.1:' + porta));
