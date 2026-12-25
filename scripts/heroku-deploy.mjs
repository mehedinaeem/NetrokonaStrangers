import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
class DeploymentError extends Error {}
async function deploy() {
  const app = process.env.HEROKU_APP_NAME;
  const key = process.env.HEROKU_API_KEY;
  const origin = process.env.HEROKU_APP_ORIGIN;
  const sha = process.env.GITHUB_SHA;
  const repository = process.env.GITHUB_REPOSITORY;
  if (
    process.env.GITHUB_ACTIONS !== 'true' ||
    process.env.GITHUB_REF !== 'refs/heads/main' ||
    !['push', 'workflow_dispatch'].includes(process.env.GITHUB_EVENT_NAME)
  )
    throw new DeploymentError(
      'Deployment is restricted to the verified main-branch workflow.',
    );
  if (
    !app ||
    !/^[a-z][a-z0-9-]{1,28}[a-z0-9]$/.test(app) ||
    !key ||
    !origin ||
    !sha ||
    !/^[a-f0-9]{40,64}$/.test(sha) ||
    !repository ||
    !/^[\w.-]+\/[\w.-]+$/.test(repository)
  )
    throw new DeploymentError(
      'Configure HEROKU_API_KEY, HEROKU_APP_NAME and HEROKU_APP_ORIGIN in GitHub.',
    );
  const url = new URL(origin);
  if (
    url.protocol !== 'https:' ||
    url.origin !== origin ||
    url.username ||
    url.password
  )
    throw new DeploymentError(
      'HEROKU_APP_ORIGIN must be an exact HTTPS origin.',
    );
  const head = execFileSync('git', ['rev-parse', 'HEAD'], {
    encoding: 'utf8',
  }).trim();
  if (head !== sha)
    throw new DeploymentError(
      'Checked-out commit does not match the verified workflow commit.',
    );
  const latest = await fetch(
    `https://api.github.com/repos/${repository}/git/ref/heads/main`,
    {
      headers: {
        Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
        Accept: 'application/vnd.github+json',
      },
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!latest.ok)
    throw new DeploymentError(
      'Could not verify the current GitHub main branch.',
    );
  if ((await latest.json()).object.sha !== sha) {
    console.info(
      'Skipping a superseded commit; a newer main-branch revision exists.',
    );
    return;
  }
  async function heroku(path, method = 'GET', body) {
    const response = await fetch(`https://api.heroku.com/apps/${app}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${key}`,
        Accept: 'application/vnd.heroku+json; version=3',
        'Content-Type': 'application/json',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok)
      throw new DeploymentError(
        `Heroku API request failed (${response.status}); inspect app access and configuration.`,
      );
    if (path === '/config-vars') {
      // Heroku returns all config values from PATCH; do not parse or retain that response.
      await response.body?.cancel();
      return;
    }
    return response.json();
  }
  const formation = await heroku('/formation');
  if (
    formation.some(
      (f) =>
        f.quantity > 0 &&
        (f.type !== 'web' ||
          f.quantity !== 1 ||
          f.size.toLowerCase() !== 'basic'),
    )
  )
    throw new DeploymentError(
      'Configure exactly one Basic web dyno; other active formations require review.',
    );
  if (process.env.APPROVE_MIGRATIONS === 'true') {
    const digest = execFileSync(
      process.execPath,
      ['server/dist/scripts/release.js', 'digest'],
      { encoding: 'utf8' },
    ).trim();
    if (!/^[a-f0-9]{64}$/.test(digest))
      throw new DeploymentError(
        'Could not compute the reviewed migration digest.',
      );
    await heroku('/config-vars', 'PATCH', {
      MIGRATION_APPROVAL_DIGEST: digest,
    });
  }
  const tracked = execFileSync('git', ['ls-tree', '-r', '--name-only', sha], {
    encoding: 'utf8',
  }).split('\n');
  if (
    tracked.some(
      (path) =>
        /(^|\/)\.env($|\.)/.test(path) &&
        !path.endsWith('/.env.example') &&
        path !== '.env.example',
    )
  )
    throw new DeploymentError(
      'Refusing to upload tracked environment files. Remove secrets from Git and rotate any exposed credentials.',
    );
  const directory = await mkdtemp(join(tmpdir(), 'netrokona-deploy-'));
  let build;
  try {
    const archive = join(directory, 'source.tar.gz');
    execFileSync('git', [
      'archive',
      '--format=tar.gz',
      '--output',
      archive,
      sha,
    ]);
    const source = await heroku('/sources', 'POST');
    // Signed upload/download URLs are kept only in memory and never logged.
    const uploaded = await fetch(source.source_blob.put_url, {
      method: 'PUT',
      body: await readFile(archive),
      redirect: 'error',
      signal: AbortSignal.timeout(60000),
    });
    if (!uploaded.ok) throw new DeploymentError('Source upload failed.');
    build = await heroku('/builds', 'POST', {
      source_blob: { url: source.source_blob.get_url, version: sha },
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
  console.info(
    'Heroku build started; build output is available in the Heroku dashboard.',
  );
  let releaseId;
  for (let attempt = 0; attempt < 150; attempt++) {
    const state = await heroku(`/builds/${build.id}`);
    if (state.status === 'failed')
      throw new DeploymentError('Heroku build failed. Check the build log.');
    if (state.status === 'succeeded') {
      releaseId = state.release?.id;
      break;
    }
    await pause(3000);
  }
  if (!releaseId)
    throw new DeploymentError(
      'Heroku did not produce a release before the build deadline.',
    );
  let release;
  for (let attempt = 0; attempt < 100; attempt++) {
    release = await heroku(`/releases/${releaseId}`);
    if (release.status === 'failed')
      throw new DeploymentError(
        'Heroku release failed. Review migration approval, certificate trust and release logs; the previous release is retained.',
      );
    if (release.status === 'succeeded') break;
    await pause(3000);
  }
  if (release?.status !== 'succeeded' || !release.slug?.id)
    throw new DeploymentError(
      'Heroku release did not complete before its deadline.',
    );
  const slug = await heroku(`/slugs/${release.slug.id}`);
  if (slug.commit !== sha)
    throw new DeploymentError(
      'The Heroku release does not match the verified commit.',
    );
  await heroku('/formation/web', 'PATCH', { quantity: 1, size: 'basic' });
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      const response = await fetch(`${origin}/api/health`, {
        redirect: 'error',
        headers: { Origin: origin },
        signal: AbortSignal.timeout(5000),
      });
      const health = await response.json();
      if (
        response.ok &&
        health.status === 'ok' &&
        health.service === 'nazrul-stranger'
      ) {
        console.info('Verified commit deployed; HTTPS health check passed.');
        return;
      }
    } catch {
      /* Retry while the new dyno starts. */
    }
    await pause(3000);
  }
  throw new DeploymentError(
    'Post-deployment HTTPS health verification failed. Inspect Heroku logs.',
  );
}
void deploy().catch((error) => {
  console.error(
    error instanceof DeploymentError
      ? error.message
      : 'Deployment failed. Check workflow prerequisites and Heroku build/release logs. No credentials or API response bodies are printed.',
  );
  process.exitCode = 1;
});
