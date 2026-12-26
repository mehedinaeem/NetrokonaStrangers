import { spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
function run(command, args, cwd = root) {
  console.info(`Checking: ${command} ${args.join(' ')}`);
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      stdio: 'inherit',
      env: process.env,
      timeout: 15 * 60 * 1000,
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`Check failed (${signal ?? code}); push blocked.`));
    });
  });
}
async function main() {
  if (process.versions.node.split('.')[0] !== '22')
    throw new Error('Use Node 22, matching .nvmrc and GitHub Actions.');
  let database;
  try {
    database = new URL(process.env.TEST_DATABASE_URL ?? '');
  } catch {
    throw new Error(
      'Set TEST_DATABASE_URL to a disposable local test database before checking or pushing.',
    );
  }
  if (
    !['postgres:', 'postgresql:'].includes(database.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(database.hostname) ||
    !/^nazrul_(integration|test_[a-z0-9_]+)$/.test(database.pathname.slice(1))
  )
    throw new Error(
      'TEST_DATABASE_URL must target a disposable local nazrul_integration or nazrul_test_* database. Integration tests truncate its tables.',
    );
  await run('npm', ['ci']);
  for (const check of [
    'lint',
    'typecheck',
    'test',
    'build',
    'format:check',
    'test:db',
    'test:deploy',
  ])
    await run('npm', ['run', check]);

  // Reproduce CI pruning without removing development tools from this checkout.
  const runtime = await mkdtemp(join(tmpdir(), 'netrokona-runtime-'));
  try {
    for (const path of [
      'package.json',
      'package-lock.json',
      'Procfile',
      'client/package.json',
      'server/package.json',
      'shared/package.json',
      'client/dist',
      'server/dist',
      'shared/dist',
      'scripts/verify-deployment.mjs',
    ]) {
      const target = join(runtime, path);
      await mkdir(dirname(target), { recursive: true });
      await cp(join(root, path), target, { recursive: true });
    }
    await run('npm', ['ci'], runtime);
    await run('npm', ['prune', '--omit=dev'], runtime);
    await run(
      process.execPath,
      ['scripts/verify-deployment.mjs', '--runtime-only'],
      runtime,
    );
  } finally {
    await rm(runtime, { recursive: true, force: true });
  }
  console.info(
    'All local CI checks passed, including PostgreSQL and the pruned production runtime.',
  );
}
void main().catch((error) => {
  console.error(
    error instanceof Error ? error.message : 'Local CI checks failed.',
  );
  process.exitCode = 1;
});
