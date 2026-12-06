// Testa a trava de dependências de infra/clareira-preview-update.sh: só mudança de dependência (ou do lock)
// bloqueia a atualização automática da VPS; mudar só `scripts` no package.json não bloqueia.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const script = readFileSync(new URL('../infra/clareira-preview-update.sh', import.meta.url), 'utf8');
const start = script.indexOf('deps_fields()');
const end = script.indexOf('# 1) Só consulta o GitHub');
assert.ok(start > 0 && end > start, 'o script precisa ter deps_fields e deps_changed antes do passo 1');
const functions = script.slice(start, end);

function makeRepo(commits) {
  const dir = mkdtempSync(path.join(tmpdir(), 'clareira-guard-'));
  const git = (...args) => execFileSync('git', ['-C', dir, '-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { encoding: 'utf8' }).trim();
  git('init', '-q', '.');
  const revs = commits.map((files, index) => {
    for (const [name, content] of Object.entries(files)) writeFileSync(path.join(dir, name), content);
    git('add', '.');
    git('commit', '-q', '-m', `c${index}`);
    return git('rev-parse', 'HEAD');
  });
  return { dir, revs };
}

// true = bloqueia (mudou dependência, lock, ou não deu para comparar)
function blocks(dir, from, to) {
  const code = `set -u; N=${JSON.stringify(dir)}; G="git -c safe.directory=$N -C $N"\n${functions}\ndeps_changed "$1" "$2"`;
  return spawnSync('bash', ['-c', code, 'guard', from, to]).status === 0;
}

const pkg = (scripts, deps) => JSON.stringify({ scripts, dependencies: deps });

test('mudar só os scripts do package.json não bloqueia a atualização', () => {
  const { dir, revs } = makeRepo([
    { 'package.json': pkg({ a: '1' }, { ws: '^8.0.0' }), 'package-lock.json': '{}' },
    { 'package.json': pkg({ a: '2', b: '3' }, { ws: '^8.0.0' }) },
  ]);
  try { assert.equal(blocks(dir, revs[0], revs[1]), false); } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('mudar uma dependência, o lock ou um commit inexistente bloqueia', () => {
  const { dir, revs } = makeRepo([
    { 'package.json': pkg({ a: '1' }, { ws: '^8.0.0' }), 'package-lock.json': '{}' },
    { 'package.json': pkg({ a: '1' }, { ws: '^8.1.0' }) },
    { 'package-lock.json': '{"x":1}' },
  ]);
  try {
    assert.equal(blocks(dir, revs[0], revs[1]), true, 'dependência mudou');
    assert.equal(blocks(dir, revs[1], revs[2]), true, 'lock mudou');
    assert.equal(blocks(dir, revs[0], 'inexistente'), true, 'sem comparar, bloqueia');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('o script ainda abre manutenção antes de baixar e só faz fast-forward', () => {
  assert.match(script, /maint_on\n\n# 3\)/);
  assert.match(script, /merge --ff-only/);
  assert.match(script, /deps_changed "\$LOCAL" "\$TARGET"/);
  assert.equal(spawnSync('bash', ['-n', path.join(process.cwd(), 'infra/clareira-preview-update.sh')]).status, 0, 'sintaxe bash');
});
