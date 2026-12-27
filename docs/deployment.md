# Heroku deployment with GitHub Actions

The GitHub repository is [mehedinaeem/NetrokonaStrangers](https://github.com/mehedinaeem/NetrokonaStrangers). These files prepare CI/CD; they do not configure account secrets or deploy an app by themselves.

## What is included

`.github/workflows/pipeline.yml` runs on pushes, pull requests and manual dispatch. Its two required checks are **Quality and production smoke tests** and **PostgreSQL migrations and authorization**. They run lint, strict type checks, HTTP/socket tests, builds, formatting, real PostgreSQL integration tests, development API/WebSocket proxy checks, production static/gzip/API isolation checks, and a runtime smoke check after dev dependencies are pruned.

In GitHub Actions, PostgreSQL runs as an ephemeral GitHub-hosted CI service. A bootstrap role creates the disposable `nazrul_integration` database role with `NOSUPERUSER NOBYPASSRLS`, so forced row security is exercised. This adds no Docker requirement to local development or Heroku and does not use production database credentials in CI.

A successful verified `main` commit can deploy through Heroku's source-upload and Build APIs. The deployment job uploads a Git archive of that exact commit, waits for its build and release, enforces one Basic web dyno and checks HTTPS health. It supports private GitHub repositories without sharing a GitHub token with Heroku. Superseded main commits and pull requests cannot deploy. Production deployments are serialized and never cancelled halfway through a migration.

## Run the same checks before pushing

Use Node 22, installed Chrome/Chromium (or set `CHROME_BIN`), and a disposable local PostgreSQL database, preferably PostgreSQL 16 to match CI. The integration suite truncates its application tables; never supply a production database. Create the database and restricted role using `scripts/ci/database-role.sql` on a dedicated local instance. The test role must have `NOSUPERUSER NOBYPASSRLS`; the tests enforce both.

```sh
export TEST_DATABASE_URL='postgresql://netrokona_ci:ci-local-only@127.0.0.1:5432/nazrul_integration'
npm run check:ci
git config core.hooksPath .githooks
```

`check:ci` installs the lockfile with `npm ci`, then runs lint, type checking, unit tests, the production build, formatting, real PostgreSQL integration tests, development proxy and production deployment smoke tests. It also installs and prunes a temporary runtime copy with `npm prune --omit=dev` and verifies its compiled runtime, preserving the checkout's development tools. Each command has a 15-minute timeout, matching the quality job. It stops on any failure, refuses missing/nonlocal/incorrectly named test database URLs, never prints credentials, removes its temporary runtime copy, and never deploys or changes production configuration.

The checked-in pre-push hook runs this same command and blocks pushes when a check fails or the test database is unavailable. Keep `TEST_DATABASE_URL` set to the disposable local instance when pushing. Hooks are local Git configuration: enable the hook in each new clone using the command above. Do not bypass it or weaken CI assertions to force a deployment.

The unit test command also runs real admin Review interactions in headless Chrome: mobile taps, metadata loading/errors, close/Escape, stale responses, role-based actions and authentication expiry. Test-only staff responses are mocked in the browser; the separate PostgreSQL tests verify real server authorization and audit enforcement. Browser fixtures live under `tests/fixtures/` and are excluded from the production frontend entry. No paid browser service or browser automation package is required.

Privacy notices must describe the actual configured storage mode in English and Bengali. Keep long notices collapsed in the UI rather than deleting server disclosures. Their complete text contributes to the consent version, so notice changes require fresh consent.

## Create the repository and app

1. Review and merge the CI/CD pull request into the existing `main` branch of `mehedinaeem/NetrokonaStrangers`. Keep `package-lock.json` and `server/drizzle` committed. The repository is public, so keep `.env`, keys, staff credentials, build output and `node_modules` out of Git.
2. Create a Heroku **Cedar** app on `heroku-24`, using the `heroku/nodejs` buildpack. Choose an available app name. `app.json` describes one Basic web dyno; it does not automatically provision or purchase a database. Existing apps must be configured separately because app.json only describes new-app setup.
3. Provision a compatible PostgreSQL database separately. The application/release role needs ownership and migration DDL permissions but must not be a superuser or have `BYPASSRLS`. Use a provider with a verifiable server certificate chain. If its CA is not trusted by Node, obtain the legitimate provider CA PEM and set `DATABASE_SSL_CA`. Do not use `rejectUnauthorized=false`, `NODE_TLS_REJECT_UNAUTHORIZED=0` or an insecure sslmode workaround.
4. Keep exactly **one Basic web dyno**, no workers, no Redis and no second web instance. The release process is a short-lived deployment task, not another application service. Review any future adapter/scaling changes before scaling out.

The local checkout is connected to the existing GitHub repository through `origin`. The workflows deploy only the verified committed source; they never publish the working directory or uncommitted files.

## Configure Heroku

Set these in **Heroku → Settings → Config Vars**, not in client files or GitHub database secrets:

| Variable                  | Value                                                                                                           |
| ------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                | `production`                                                                                                    |
| `APP_ORIGIN`              | Exact public HTTPS origin, without a trailing slash; copy the app's actual hostname or configured custom domain |
| `DATABASE_URL`            | Certificate-verifiable PostgreSQL URL with the restricted migration/application role                            |
| `DATABASE_SSL_CA`         | Provider CA PEM when required by its certificate chain; otherwise omit                                          |
| `TRUST_PROXY_HOPS`        | `1`, only for Heroku's trusted single-router-hop topology                                                       |
| `DB_POOL_MAX`             | `5` or fewer                                                                                                    |
| `ADMIN_ENCRYPTION_KEY`    | Separate secret containing exactly 64 hexadecimal characters                                                    |
| `ADMIN_REQUIRE_TOTP`      | `true`                                                                                                          |
| `MESSAGE_RETENTION_MODE`  | `disabled` unless separately reviewed and explicitly enabled                                                    |
| `SAVED_STRANGERS_ENABLED` | `false` until its database tests, key and user-facing disclosure are verified                                   |
| `OPERATOR_CONTACT_EMAIL`  | The operator's real published contact address                                                                   |

Generate encryption keys in your trusted operator terminal, for example `openssl rand -hex 32`, and paste them directly into Heroku's secret configuration. Do not paste keys into chat, source code or CI logs. Keep Saved Strangers and legacy moderation keys separate from the staff key; their additional prerequisites are documented in [Saved Strangers](saved-strangers.md) and [database operations](database.md).

Heroku sets `PORT`; do not hardcode it. `heroku-postbuild` builds shared → client → server before development dependencies are pruned. The compiled Express process serves the built client and Socket.IO on the same HTTP server. Do not set `NPM_CONFIG_PRODUCTION=true` or omit development dependencies during the build.

## Configure GitHub

In **Repository → Settings → Secrets and variables → Actions → Variables**, add repository variables:

| Variable            | Value                                           |
| ------------------- | ----------------------------------------------- |
| `HEROKU_APP_NAME`   | Your existing Heroku app name                   |
| `HEROKU_APP_ORIGIN` | Exactly the same value as Heroku's `APP_ORIGIN` |

In **Settings → Environments**, create a `production` environment, restrict deployment to `main`, and configure required reviewers if your GitHub plan supports them. Add `HEROKU_API_KEY` as an **environment secret** using a dedicated Heroku deploy authorization. It must be able to upload builds, read release state, update the non-secret migration digest and maintain the specified dyno formation. Keep the authorization scoped as narrowly as your Heroku account permits. The workflow never logs API bodies or secrets, writes the token to Git remotes, or configures production database credentials as GitHub secrets. Heroku returns app configuration from config-update requests; the script discards that response body without parsing or logging it.

Protect `main`: require pull requests and the two CI checks above; disallow force pushes. Do not enable a second automatic deployment path in Heroku's GitHub integration at the same time as this workflow. Leave `HEROKU_APP_NAME` unset until account configuration is complete; CI works while deployment is intentionally skipped.

## Changing the public domain

The deployment script accepts an exact HTTPS origin such as `https://netrochat.live`; its Heroku API app name and source upload do not depend on that public hostname. It checks HTTPS health on `HEROKU_APP_ORIGIN`, sends that exact Origin header and rejects redirects. The deployment contract tests simulate a full custom-domain release, and the compiled production smoke test verifies the custom origin is accepted while an old origin is rejected.

After DNS routing and Heroku certificates are ready, the operator must set Heroku `APP_ORIGIN` and the GitHub Actions `HEROKU_APP_ORIGIN` variable to the same canonical origin, without a trailing slash. Certificates alone do not change API/WebSocket origin authorization. Do not add a broad origin allowlist or disable TLS verification. Keep `HEROKU_APP_NAME`, the database, all encryption keys and migration approval settings attached to the existing app. A custom-domain change does not require a database migration. Host-only guest/Saved cookies are scoped to their existing hostname; a new hostname starts a separate browser cookie context and cannot recover old identities by copying credentials.

Chrome UI tests use executable discovery (`X_OK`, PATH or an explicit `CHROME_BIN`), `--headless=new`, a shared-memory fallback for small CI `/dev/shm` volumes and a unique temporary profile per process. Chrome DevTools Protocol runs over inherited private pipes: no debugging TCP port or `DevToolsActivePort` file is needed. Startup verifies browser version and an attached page session within 30 seconds. Errors include the selected executable, process exit status and at most 8 KiB of Chrome stderr. Shutdown terminates the owned process group, escalates after two seconds if stuck and removes its profile with bounded retries. Dedicated lifecycle tests cover invalid executables, delayed readiness, early exit and stuck-process/helper cleanup. No browser or authorization tests are skipped. The one-shot Vite servers apply `watch=null` after configuration resolution because Vite drops null inline overrides during merging; this prevents filesystem watchers from surviving smoke-test shutdown. Development HMR configuration is unchanged.

## First deploy and reviewed migrations

The `Procfile` defines:

```text
release: node server/dist/scripts/release.js
web: npm start
```

Release phase verifies certificate trust, the role's row-security eligibility and an exact checksum/timestamp prefix of applied migrations. A pending migration stops the release unless **that exact migration digest** has explicit operator approval. The web process never migrates.

For the first deployment, or a later commit that introduces reviewed migrations:

1. Review the SQL files and journal in the exact `main` commit. Check backups and backwards compatibility with the still-running previous release; use expand/contract changes. Never edit already applied migrations.
2. Open **Actions → CI and Heroku deployment → Run workflow**, select `main`, and enable **approve_migrations** only after this review. Approve the protected `production` environment if required. All CI checks still run before deployment.
3. The deployment writes only the checksum approval into Heroku's `MIGRATION_APPROVAL_DIGEST`. The compiled migration runner executes within the new release phase and uses Heroku's database configuration. Unreviewed new migration content produces another digest and requires a new explicit approval.
4. After release and health checks pass, verify the bilingual homepage, two-guest matching/messages, reconnect, End/Block/Report and `/admin/login`. A new process invalidates live guest cookies and pairings; optional returning identities/history survive only within their disclosed retention limits.

To inspect locally after a build:

```sh
npm run db:migration-digest
npm run db:status
```

`db:status` requires your local database configuration and exits nonzero when migrations are pending. `db:migration-digest` does not contact a database. If deploying outside this workflow, review the SQL, set `MIGRATION_APPROVAL_DIGEST` to the generated digest in Heroku, and deploy the exact reviewed source. Do not set an always-allow migrations flag.

Subsequent pushes to `main` with an already-current schema deploy automatically after both CI checks pass. If migrations are pending without a matching approval, release phase fails and Heroku retains the previous release. A digest approves migration content, never arbitrary future SQL; it can remain set because any SQL/journal change alters the digest.

## Staff setup and operations

After the first release, create staff only through the existing compiled operator CLI in a private interactive one-off Heroku terminal. Follow [administration setup](administration.md); enroll the one-time encrypted TOTP secret locally. Never store `ADMIN_PASSWORD` in web Config Vars or run staff enrollment in GitHub Actions because CI logs would expose enrollment material.

The application performs bounded expiry cleanup at startup/intervals. No extra scheduler, worker, Redis or paid API is introduced. Staff manage hot rules/limits and stage retention changes for restart through their authenticated dashboard. Health checks return only process liveness; successful boot includes database initialization, while the production smoke script deliberately isolates static/proxy checks from real database startup.

## Failures and rollback

A failed release phase does not promote the new code, but a migration that already committed is not automatically undone. Check Heroku build/release logs and database state, fix forward or deploy a reviewed compatible version. The release guard rejects a checkout with altered applied migrations or a database ahead of its journal; do not bypass it to force an unsafe rollback. For a code-only rollback with the same schema, use an explicit reviewed Heroku rollback and verify health and guest behavior again. A post-deployment health failure marks CI deployment failed; it does not silently roll back SQL or the active app.

The pipeline waits for PostgreSQL authorization tests before any deployment. Do not activate production merely because local unit/static tests pass when database integration remains unverified.

References: [Heroku Node support](https://devcenter.heroku.com/articles/nodejs-support), [release phase](https://devcenter.heroku.com/articles/release-phase), [source uploads and Build API](https://devcenter.heroku.com/articles/build-and-release-using-the-api), [GitHub PostgreSQL services](https://docs.github.com/en/actions/tutorials/use-containerized-services/create-postgresql-service-containers).
