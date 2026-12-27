import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  access,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { chromeBinary, startChrome } from './chrome.js';

async function fixture(
  source: string,
  run: (executable: string, root: string) => Promise<void>,
) {
  const root = await mkdtemp(join(tmpdir(), 'netrokona-browser-startup-'));
  const executable = join(root, 'browser with spaces');
  await writeFile(executable, '#!/usr/bin/env node\n' + source, {
    mode: 0o700,
  });
  try {
    await run(executable, root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
const protocol = `
const fs=require('node:fs');
const assert=require('node:assert/strict');
assert.ok(process.argv.includes('--remote-debugging-pipe'));
assert.ok(process.argv.includes('--headless=new'));
assert.ok(process.argv.includes('--disable-dev-shm-usage'));
assert.ok(!process.argv.some(arg=>arg.startsWith('--remote-debugging-port')));
const input=fs.createReadStream(null,{fd:3});
const output=fs.createWriteStream(null,{fd:4});
let buffer='';
input.on('data',chunk=>{
 buffer+=chunk.toString();let end;
 while((end=buffer.indexOf('\\0'))>=0){
  const message=JSON.parse(buffer.slice(0,end));buffer=buffer.slice(end+1);
  const {id,method}=message;
  const result=method==='Browser.getVersion'?{product:'Chrome/fixture'}:method==='Target.createTarget'?{targetId:'target'}:method==='Target.attachToTarget'?{sessionId:'session'}:{echo:message.params,sessionId:message.sessionId};
  setTimeout(()=>output.write(JSON.stringify({id,result})+'\\0'),40);
 }
});
`;
test('Chrome discovery requires executable permission, honors explicit overrides and fails on broken executables', async () => {
  await fixture('', async (executable, root) => {
    assert.equal(await chromeBinary(executable), executable);
    const text = join(root, 'not executable');
    await writeFile(text, 'text', { mode: 0o600 });
    await assert.rejects(() => chromeBinary(text), /CHROME_BIN/);
    await assert.rejects(() => chromeBinary(root), /CHROME_BIN/);
    await assert.rejects(
      () => chromeBinary(join(root, 'missing')),
      /CHROME_BIN/,
    );
    await writeFile(executable, '#!/missing-test-interpreter\n', {
      mode: 0o700,
    });
    await assert.rejects(
      () => startChrome({ executable, profileRoot: root }),
      /Chrome spawn failed/,
    );
    assert.ok(
      !(await readdir(root)).some((name) =>
        name.startsWith('netrokona-chrome-'),
      ),
    );
  });
});
test('Chrome startup verifies delayed protocol readiness without a port file and uses isolated profiles', async () => {
  await fixture(protocol, async (executable, root) => {
    const first = await startChrome({
      executable,
      profileRoot: root,
      timeoutMs: 5000,
    });
    const second = await startChrome({
      executable,
      profileRoot: root,
      timeoutMs: 5000,
    });
    try {
      assert.notEqual(first.profile, second.profile);
      assert.equal(first.version, 'Chrome/fixture');
      await assert.rejects(() =>
        access(join(first.profile, 'DevToolsActivePort')),
      );
      const result = await first.call('Runtime.evaluate', {
        expression: 'বাংলা 😀',
      });
      assert.deepEqual(result, {
        echo: { expression: 'বাংলা 😀' },
        sessionId: 'session',
      });
    } finally {
      await first.stop();
      await second.stop();
    }
    await first.stop();
    await assert.rejects(() => access(first.profile));
    await assert.rejects(() => access(second.profile));
  });
});
test('Chrome early exit reports executable, exit status and bounded stderr instead of a blind readiness timeout', async () => {
  await fixture(
    `process.stderr.write('x'.repeat(16000)+'fixture startup failure');process.exit(23);`,
    async (executable, root) => {
      await assert.rejects(
        () => startChrome({ executable, profileRoot: root, timeoutMs: 5000 }),
        (error) => {
          assert.ok(error instanceof Error);
          assert.match(error.message, /code=23/);
          assert.match(error.message, /fixture startup failure/);
          assert.ok(error.message.includes(executable));
          assert.ok(error.message.length < 9000);
          return true;
        },
      );
      assert.ok(
        !(await readdir(root)).some((name) =>
          name.startsWith('netrokona-chrome-'),
        ),
      );
    },
  );
});
test('Chrome readiness timeout kills a stuck process and its helpers and removes its temporary profile', async () => {
  await fixture(
    `
const fs=require('node:fs');const {spawn}=require('node:child_process');
const {join,dirname}=require('node:path');
const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});
fs.writeFileSync(join(dirname(process.argv[1]),'pids'),JSON.stringify([process.pid,child.pid]));
process.on('SIGTERM',()=>{});setInterval(()=>{},1000);
`,
    async (executable, root) => {
      await assert.rejects(
        () =>
          startChrome({
            executable,
            profileRoot: root,
            timeoutMs: 3000,
            stopGraceMs: 50,
          }),
        /timed out waiting for Browser.getVersion/,
      );
      const pids = JSON.parse(
        await readFile(join(root, 'pids'), 'utf8'),
      ) as number[];
      assert.throws(() => process.kill(pids[0]!, 0), { code: 'ESRCH' });
      // A killed helper can briefly be a zombie awaiting the host's reaper, but cannot keep running.
      try {
        const state = await readFile(`/proc/${pids[1]}/stat`, 'utf8');
        assert.match(state, /\) Z /);
      } catch (error) {
        assert.equal((error as NodeJS.ErrnoException).code, 'ENOENT');
      }
      assert.ok(
        !(await readdir(root)).some((name) =>
          name.startsWith('netrokona-chrome-'),
        ),
      );
    },
  );
});
