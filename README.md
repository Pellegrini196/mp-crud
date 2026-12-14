# CRUD de Licenças — MP Auditoria de Rede

Aplicação web **CRUD de licenças de software** (cadastrar, listar, editar, excluir e
restaurar licenças de ativação), feita como trabalho da disciplina **Segurança em Redes
de Computadores**. O foco não é só o CRUD: é publicar a aplicação com uma superfície de
ataque mínima e defesa em profundidade.

> Os dados que acompanham o projeto (`deploy/seed.sql`) são fictícios, só de exemplo.

## Arquitetura

```
Visitante (navegador)
   │  HTTPS
   ▼
Cloudflare (DNS, TLS, WAF, proteção DDoS)
   │  túnel de saída criptografado (cloudflared → Cloudflare)
   ▼
VM Linux (Ubuntu 24.04)
   ├─ cloudflared            (serviço systemd, só conexões de saída)
   ├─ NGINX 127.0.0.1:80     (proxy reverso, HTTP→HTTPS, cabeçalhos de segurança, rate limit)
   ├─ Node.js 127.0.0.1:3000 (login com bloqueio por tentativas, API REST Express + front estático)
   └─ PostgreSQL 127.0.0.1:5432 (banco "licencas", usuário sem privilégios de superusuário)
```

Nenhuma porta da VM fica aberta para a internet. O NGINX, a aplicação e o banco escutam
só em `127.0.0.1`. O único caminho de entrada é o túnel, que a própria VM abre de dentro
para fora até a Cloudflare.

## Tecnologias

| Camada | Tecnologia |
|---|---|
| Borda | Cloudflare (DNS + Tunnel) |
| Servidor | Ubuntu 24.04 (1 GB RAM + 2 GB swap) |
| Proxy | NGINX 1.24 (módulo headers-more) |
| Aplicação | Node.js 22 + Express 4 + pg |
| Banco | PostgreSQL 16 |

Front sem framework (HTML/CSS/JS próprios), tema claro/escuro.

## Modelo de dados — tabela `licencas`

| # | Campo | Tipo | Regra |
|---|---|---|---|
| 1 | chave | char(24) | `MPAU-XXXX-XXXX-XXXX-XXXX`, gerada pelo servidor, única |
| 2 | cliente_nome | varchar(120) | obrigatório, 3–120 caracteres |
| 3 | cliente_email | varchar(254) | obrigatório, formato de e-mail, gravado em minúsculas |
| 4 | cliente_documento | varchar(14) | opcional, CPF ou CNPJ com dígito verificador válido |
| 5 | cliente_telefone | varchar(11) | opcional, DDD + número |
| 6 | canal | varchar(20) | mercado_livre, hotmart ou manual |
| 7 | pedido | varchar(40) | obrigatório fora do canal manual; único por canal |
| 8 | valor | numeric(10,2) | ≥ 0 (0 = cortesia) |
| 9 | pago_em | timestamptz | obrigatório, não pode ser no futuro |
| 10 | status | varchar(12) | pago, estornado ou bloqueado |

Colunas de controle: `id`, `criada_em`, `atualizada_em`, `excluida_em` (exclusão lógica).

## API

| Método | Rota | Ação |
|---|---|---|
| GET | /api/licencas?q=&status=&canal=&excluidas=1&pagina= | Lista com busca, filtros e paginação |
| GET | /api/licencas/:id | Detalhe |
| POST | /api/licencas | Cria (gera a chave) |
| PUT | /api/licencas/:id | Edita |
| DELETE | /api/licencas/:id | Exclusão lógica |
| POST | /api/licencas/:id/restaurar | Restaura |

## Camadas de segurança

1. **Superfície mínima:** nenhuma porta de entrada aberta para a aplicação; tudo atrás do Cloudflare Tunnel.
2. **TLS:** mínimo 1.2, Always Use HTTPS, redirecionamento 301 antes de pedir senha, HSTS com includeSubDomains.
3. **Autenticação:** HTTP Basic verificado na aplicação, senhas com hash **scrypt + sal**, comparação em tempo constante, bloqueio de 15 min após 5 erros por IP.
4. **Cabeçalhos:** CSP restritiva (sem script inline), X-Frame-Options DENY, X-Content-Type-Options nosniff, Referrer-Policy, Permissions-Policy; `Server` e `X-Powered-By` removidos.
5. **Limites:** 10 req/s por IP real (`CF-Connecting-IP`) com resposta 429, corpo máximo de 32 KB, métodos HTTP restritos por rota.
6. **Aplicação:** consultas 100% parametrizadas (sem SQL injection), front usa só `textContent` (sem XSS), validação no navegador, no servidor e no banco.
7. **Banco:** usuário próprio sem superusuário, senha aleatória em `.env` (permissão 640), PostgreSQL só em localhost.
8. **Processo isolado:** serviço systemd endurecido — `ProtectSystem=strict`, `ProtectHome`, `PrivateTmp`, `NoNewPrivileges`, limite de 256 MB de RAM.

## Estrutura

```
server.js            API e servidor Express
schema.sql           tabela, CHECK, UNIQUE e índices
public/              interface (HTML, CSS, JS, ícones)
deploy/
  setup.sh           provisionamento completo da VM
  nginx.conf         proxy reverso + cabeçalhos + rate limit
  seed.sql           dados de exemplo
  definir-senha.js   cria usuário ou troca senha (sem eco na tela)
  migrar-senha.js    gera o hash da senha inicial na instalação
```

## Como rodar localmente

Requer Node.js 22 e PostgreSQL 16.

```bash
# 1. banco
createdb licencas
psql -d licencas -f schema.sql
psql -d licencas -f deploy/seed.sql

# 2. variáveis de ambiente (.env)
cat > .env <<ENV
PGHOST=127.0.0.1
PGDATABASE=licencas
PGUSER=seu_usuario
PGPASSWORD=sua_senha
PORT=3000
AUTH_USER=admin
AUTH_HASH=   # gere com deploy/definir-senha.js ou migrar-senha.js
ENV

# 3. dependências e start
npm install
npm start      # http://127.0.0.1:3000
```

Para provisionar numa VM Ubuntu do zero (NGINX + PostgreSQL + Node + cloudflared +
serviço systemd), use `sudo bash deploy/setup.sh`.

## Provisionamento e segredos

O `deploy/setup.sh` gera a senha do banco e a senha web **em tempo de execução**
(`openssl rand`) e grava num `.env` com permissão 640 — nenhum segredo fica no
repositório. O `.env` e `node_modules/` estão no `.gitignore`.
