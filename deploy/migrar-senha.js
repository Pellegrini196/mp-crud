// Gera AUTH_HASH a partir da senha aleatória da instalação (/root/.licencas_web), sem exibi-la.
const fs = require('fs'), crypto = require('crypto');
const ENV = '/opt/licencas/.env';
const senha = fs.readFileSync('/root/.licencas_web', 'utf8').trim();
const sal = crypto.randomBytes(16);
const hash = `scrypt$${sal.toString('hex')}$${crypto.scryptSync(senha, sal, 32).toString('hex')}`;
const env = fs.readFileSync(ENV, 'utf8').split('\n').filter((l) => l && !l.startsWith('AUTH_'));
env.push('AUTH_USER=professor', `AUTH_HASH=${hash}`);
fs.writeFileSync(ENV, env.join('\n') + '\n');
console.log('AUTH_HASH gravado');
