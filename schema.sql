-- Licenças do MP - Auditoria de Rede
CREATE TABLE IF NOT EXISTS licencas (
  id                serial PRIMARY KEY,
  chave             char(24)      NOT NULL UNIQUE
                    CHECK (chave ~ '^MPAU(-[A-Z0-9]{4}){4}$'),
  cliente_nome      varchar(120)  NOT NULL
                    CHECK (char_length(cliente_nome) BETWEEN 3 AND 120),
  cliente_email     varchar(254)  NOT NULL
                    CHECK (cliente_email = lower(cliente_email)
                           AND cliente_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  cliente_documento varchar(14)
                    CHECK (cliente_documento ~ '^([0-9]{11}|[0-9]{14})$'),
  cliente_telefone  varchar(11)
                    CHECK (cliente_telefone ~ '^[0-9]{10,11}$'),
  canal             varchar(20)   NOT NULL
                    CHECK (canal IN ('mercado_livre', 'hotmart', 'manual')),
  pedido            varchar(40),
  valor             numeric(10,2) NOT NULL CHECK (valor >= 0),
  pago_em           timestamptz   NOT NULL,
  status            varchar(12)   NOT NULL DEFAULT 'pago'
                    CHECK (status IN ('pago', 'estornado', 'bloqueado')),
  criada_em         timestamptz   NOT NULL DEFAULT now(),
  atualizada_em     timestamptz   NOT NULL DEFAULT now(),
  excluida_em       timestamptz,
  CONSTRAINT pedido_obrigatorio CHECK (canal = 'manual' OR pedido IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS licencas_pedido_canal
  ON licencas (canal, pedido) WHERE pedido IS NOT NULL;
CREATE INDEX IF NOT EXISTS licencas_ativas
  ON licencas (pago_em DESC) WHERE excluida_em IS NULL;
