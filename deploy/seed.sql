-- Dados de exemplo (só entram se a tabela estiver vazia)
INSERT INTO licencas (chave, cliente_nome, cliente_email, cliente_documento, cliente_telefone, canal, pedido, valor, pago_em, status)
SELECT * FROM (VALUES
  ('MPAU-7K2Q-9XWD-4HNP-R3TB', 'Carla Mendes Rocha', 'carla.rocha@exemplo.com', '52998224725', '44991234567', 'hotmart', 'HP1029384756', 197.00, now() - interval '12 days', 'pago'),
  ('MPAU-Q8ZL-2MV6-YT1C-0PJS', 'Oficina Lima Informática', 'contato@limainfo.com.br', '11222333000181', '4432215566', 'mercado_livre', 'ML2000007781234', 249.90, now() - interval '5 days', 'pago'),
  ('MPAU-3F7A-KD0R-8WUX-N5EM', 'Rafael Tavares', 'rafael.t@exemplo.com', NULL, NULL, 'manual', NULL, 0.00, now() - interval '2 days', 'pago'),
  ('MPAU-HB4N-6CQY-1ZTG-V9LA', 'João Pedro Alves', 'jp.alves@exemplo.com', '39053344705', '11987654321', 'hotmart', 'HP1029391122', 197.00, now() - interval '20 days', 'estornado')
) AS v(chave, cliente_nome, cliente_email, cliente_documento, cliente_telefone, canal, pedido, valor, pago_em, status)
WHERE NOT EXISTS (SELECT 1 FROM licencas);
