# Deploying to Cloudflare

## Staging

Staging is `https://qg-application.staging.grandkru.com`, the Worker
`qg-application-staging` with its own D1 database `qg-application-staging`
(both in `wrangler.jsonc` → `env.staging`).

It deploys automatically: `.github/workflows/deploy-staging.yml` runs the whole
test suite, then `node scripts/deploy.ts --target staging`, which

1. builds with `CLOUDFLARE_ENV=staging` (the Vite plugin picks the environment
   at build time and writes a flattened deploy config to `build/server/`),
2. applies `migrations/` to the remote staging database,
3. deploys, uploading `ADMIN_TOKEN` with the same version (`--secrets-file`),
   so the new Worker never runs without it,
4. waits for `/health` to answer 200 (a first deploy to a Custom Domain needs a
   minute or two for DNS and the certificate),
5. checks the home page renders as HTML (read-only).

Write-capable conformance tests (which create and approve synthetic directory
rows) run against a fresh, isolated local D1 database in `ci.yml`
(`npm run test:e2e`). They do **not** run against the shared `staging` D1
database: `staging` sets `allowWriteConformance: false`, so `DeployPipeline`
refuses write conformance on `staging` before building or deploying. Any future
hosted write test must target a separate isolated D1 environment with
`allowWriteConformance: true`.

The steps are classes in `scripts/lib/deploy/` (one `DeployStep` each, run by
`DeployPipeline`), unit-tested in `test/unit/deploy.test.ts`. That test also
checks every registered target matches `wrangler.jsonc`.

### One-time setup

The workflow needs two secrets in the repo's `staging` environment. Until they
exist the deploy job reports "skipped" and the tests still run. The Cloudflare
account id is not a secret; it is `account_id` in `wrangler.jsonc`.

| Secret | Value |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | API token with Account → Workers Scripts: Edit, Account → D1: Edit, Zone `grandkru.com` → Workers Routes: Edit |
| `QG_STAGING_ADMIN_TOKEN` | a random value of 32+ characters |

[skeleton-key](https://github.com/mnyon-grandkru/skeleton-key) sets both from
Doppler. `locate` finds the stored Cloudflare token that passes read-only
checks for this account and zone, and `sync` creates the admin token in Doppler
if it is missing, then copies both into the environment. Values are never
printed. On a machine where `doppler` and `gh` are signed in:

```sh
python3 -m venv ~/.venvs/skeleton-key \
  && ~/.venvs/skeleton-key/bin/pip install -q "skeleton-key[github-target] @ git+https://github.com/mnyon-grandkru/skeleton-key@d46f5a25b43be0e9cb66049432698edd4fbfb64f" \
  && export DOPPLER_TOKEN="$(doppler configure get token --plain)" GITHUB_TOKEN="$(gh auth token)" \
  && SK=~/.venvs/skeleton-key/bin/python \
  && CF="$($SK -m skeleton_key locate cloudflare --account-id 120d0baf442854f3f9b21e237688ae98 --zone grandkru.com --print-ref)" \
  && $SK -m skeleton_key sync --target github-environment \
       --repo gk-queer-global/qg-application --environment staging \
       --names "${CF%/*}/QG_STAGING_ADMIN_TOKEN,$CF" --generate QG_STAGING_ADMIN_TOKEN \
       --rename "${CF##*/}=CLOUDFLARE_API_TOKEN" --ticket GKT-2215 --yes \
  && gh workflow run deploy-staging.yml -R gk-queer-global/qg-application --ref claude/project-thread-varrr5
```

The admin token is created in the same Doppler config as the Cloudflare token
that `locate` found, so it never depends on a config that may not exist.

### Running it by hand

With the two values in the environment (for example through
`doppler run -- ...`):

```sh
npm run setup
node scripts/deploy.ts --target staging            # read-only checks (/health, /) only
```

Do **not** load `seed/seed.sql` into a remote database. It is sample data.

Rotating `ADMIN_TOKEN` signs every admin out, because the session cookie's
signing key is derived from it.

## Production

Not set up. To add it: create a D1 database, add `env.production` to
`wrangler.jsonc` (its own `name`, `routes`, `d1_databases` and `vars`; these
are not inherited), register a `DeployTarget` in
`scripts/lib/deploy/deploy-target.ts` (with `allowWriteConformance: false`), and
run write-capable conformance tests only against an isolated test database. Before public launch:

- Add a rate-limiting rule (WAF → Rate limiting rules) for `POST /admin/login`
  and `POST /api/resource`, for example 10 requests per minute per IP.
- Optional: put `/admin*` behind Cloudflare Access as a second gate.
- Workers Logs are already on (`observability.enabled`).

The Worker needs the Workers Paid plan only if traffic goes beyond the free
limits. D1 has a free allowance too.

## Later: the Cloudflare Vite plugin 2.x

This app pins `@cloudflare/vite-plugin` to 1.x. Version 2 replaces
`wrangler.jsonc` with `cloudflare.config.ts` and deploys with the `cf` CLI,
and wrangler cannot deploy its builds. Moving to 2.x means porting the config
above, switching the scripts and `scripts/lib/local-worker.ts` to `cf`, and
checking that the integration tests' `@cloudflare/vitest-plugin` still reads
the bindings.
