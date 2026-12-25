import { spawn } from 'node:child_process';
const build = spawn('npm', ['run', 'build', '-w', 'shared'], {
  stdio: 'inherit',
});
build.on('exit', (code) => {
  if (code !== 0) process.exit(code ?? 1);
  const children = ['server', 'client'].map((workspace) =>
    spawn('npm', ['run', 'dev', '-w', workspace], {
      stdio: 'inherit',
      detached: true,
    }),
  );
  let stopping = false;
  function stop(code = 0) {
    if (stopping) return;
    stopping = true;
    children.forEach((child) => {
      if (child.pid) {
        try {
          process.kill(-child.pid, 'SIGTERM');
        } catch {
          /* Already exited. */
        }
      }
    });
    process.exitCode = code;
  }
  children.forEach((child) => {
    child.on('error', () => stop(1));
    child.on('exit', (status) => stop(status ?? 1));
  });
  process.on('SIGINT', () => stop());
  process.on('SIGTERM', () => stop());
});
