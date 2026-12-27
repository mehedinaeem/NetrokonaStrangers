// CLI deployment contract test: every request is simulated; unknown URLs fail closed.
import assert from 'node:assert/strict';
const app = 'netrokona-test-app';
const sha = process.env.GITHUB_SHA;
const events = [];
globalThis.fetch = async (url, options = {}) => {
  const address = String(url);
  events.push({
    url: address,
    method: options.method ?? 'GET',
    origin: options.headers?.Origin ?? null,
  });
  const json = (data) =>
    new Response(JSON.stringify(data), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  if (
    address ===
    `https://api.github.com/repos/mehedinaeem/NetrokonaStrangers/git/ref/heads/main`
  )
    return json({ object: { sha } });
  if (address === `https://api.heroku.com/apps/${app}/formation`)
    return json([{ type: 'web', quantity: 1, size: 'Basic' }]);
  if (address === `https://api.heroku.com/apps/${app}/sources`)
    return json({
      source_blob: {
        put_url: 'https://upload.invalid/source',
        get_url: 'https://download.invalid/source',
      },
    });
  if (address === 'https://upload.invalid/source') {
    assert.equal(options.method, 'PUT');
    return new Response('', { status: 200 });
  }
  if (address === `https://api.heroku.com/apps/${app}/builds`) {
    assert.equal(JSON.parse(options.body).source_blob.version, sha);
    return json({ id: 'build' });
  }
  if (address === `https://api.heroku.com/apps/${app}/builds/build`)
    return json({ status: 'succeeded', release: { id: 'release' } });
  if (address === `https://api.heroku.com/apps/${app}/releases/release`)
    return json({ status: 'succeeded', slug: { id: 'slug' } });
  if (address === `https://api.heroku.com/apps/${app}/slugs/slug`)
    return json({ commit: sha });
  if (address === `https://api.heroku.com/apps/${app}/formation/web`) {
    assert.deepEqual(JSON.parse(options.body), { quantity: 1, size: 'basic' });
    return json({});
  }
  if (address === process.env.HEROKU_APP_ORIGIN + '/api/health') {
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Origin, process.env.HEROKU_APP_ORIGIN);
    return json({ status: 'ok', service: 'nazrul-stranger' });
  }
  throw Error('Unexpected deployment request in fixture');
};
process.on('exit', () =>
  console.info('DEPLOYMENT_REQUESTS=' + JSON.stringify(events)),
);
