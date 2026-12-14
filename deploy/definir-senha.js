// Cria um usuário ou troca a senha dele, sem mostrar o que é digitado.
// Uso: sudo node /opt/licencas/definir-senha.js <usuario>
const fs = require('fs'), crypto = require('crypto');
const ARQ = process.env.AUTH_USERS_FILE || '/opt/licencas/usuarios.json';
const usuario = (process.argv[2] || '').trim().toLowerCase();
if (!/^[a-z0-9._-]{3,32}$/.test(usuario)) { console.error('Uso: definir-senha.js <usuario> (letras, números, ponto, hífen ou _)'); process.exit(1); }

function lerSenha(rotulo) {
  return new Promise((ok) => {
    process.stdout.write(rotulo);
    const ent = process.stdin; let txt = '';
    ent.setRawMode(true); ent.resume(); ent.setEncoding('utf8');
    const aoDigitar = (ch) => {
      if (ch === '\r' || ch === '\n' || ch === '\u0004') { ent.setRawMode(false); ent.pause(); ent.removeListener('data', aoDigitar); process.stdout.write('\n'); ok(txt); }
      else if (ch === '\u0003') { process.stdout.write('\n'); process.exit(1); }
      else if (ch === '\u007f' || ch === '\b') txt = txt.slice(0, -1);
      else txt += ch;
    };
    ent.on('data', aoDigitar);
  });
}
(async () => {
  const a = await lerSenha(`Nova senha de ${usuario}: `);
  const b = await lerSenha('Repita a senha: ');
  if (a !== b) { console.error('As senhas não conferem. Nada foi alterado.'); process.exit(1); }
  if (a.length < 8) { console.error('A senha deve ter pelo menos 8 caracteres. Nada foi alterado.'); process.exit(1); }
  let usuarios = {};
  try { usuarios = JSON.parse(fs.readFileSync(ARQ, 'utf8')); } catch {}
  const sal = crypto.randomBytes(16);
  usuarios[usuario] = `scrypt$${sal.toString('hex')}$${crypto.scryptSync(a, sal, 32).toString('hex')}`;
  fs.writeFileSync(ARQ, JSON.stringify(usuarios, null, 2) + '\n', { mode: 0o640 });
  console.log(`Senha de ${usuario} definida. Para aplicar: sudo systemctl reload licencas`);
})();
