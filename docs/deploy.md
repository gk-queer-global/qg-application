# Deploying to Cloudflare

**Status: not done.** Nothing below has been run. No D1 database, secret,
Worker or route exists yet. Each step creates or changes something in the
Cloudflare account, so run it only once the owner has approved.

## What has to exist first

| Thing | Where it is used | Created by |
| --- | --- | --- |
| D1 database `qg-application` | `wrangler.jsonc` → `d1_databases[0]` (binding `DB`) | step 2 |
| Secret `ADMIN_TOKEN` | API bearer token and admin sign-in; also derives the cookie signing key | step 4 |
| A route or custom domain on `grandkru.com` | public address | step 6 |

The Worker needs the Workers Paid plan only if traffic goes beyond the free
limits. D1 has a free allowance too. Check the account's current plan before
going live.

## Steps

1. Sign in and choose the account:
   ```sh
   npx wrangler login
   npx wrangler whoami
   ```
2. Create the database and paste its id into `wrangler.jsonc`, in place of the
   placeholder `00000000-0000-0000-0000-000000000000`:
   ```sh
   npx wrangler d1 create qg-application
   ```
3. Build, then apply the migrations to the remote database. Run `npm run build`
   first: wrangler reads the generated config under `build/server/`, which
   points `migrations_dir` at `migrations/`.
   ```sh
   npm run setup && npm run build
   npx wrangler d1 migrations apply DB --remote
   ```
   Do **not** load `seed/seed.sql` into production. It is sample data.
4. Set the admin token. Use a long random value, at least 32 characters. The
   brute-force rate limit on sign-in is not built yet (see step 7).
   ```sh
   openssl rand -base64 36 | npx wrangler secret put ADMIN_TOKEN
   ```
   Rotating the token later signs every admin out, because the session
   cookie's signing key is derived from it.
5. Deploy:
   ```sh
   npx wrangler deploy
   ```
   Then check `https://qg-application.<account-subdomain>.workers.dev/health`
   and run the conformance suite against that address with the new token.
6. Add the domain. In `wrangler.jsonc`, add a custom domain, for example:
   ```jsonc
   "routes": [{ "pattern": "qg-application.staging.grandkru.com", "custom_domain": true }]
   ```
   The `<app>.staging.grandkru.com` pattern for staging, and the
   production name, need the owner's confirmation. Then run
   `npx wrangler deploy` again. The `grandkru.com` zone must be on the same
   Cloudflare account. Cloudflare creates the DNS record and certificate.
7. Before public launch:
   - Add a rate-limiting rule (WAF → Rate limiting rules) for `POST /admin/login`
     and `POST /api/resource`, for example 10 requests per minute per IP.
   - Optional: put `/admin*` behind Cloudflare Access as a second gate.
   - Turn on Workers Logs (already `observability.enabled` in `wrangler.jsonc`).

## Later: the Cloudflare Vite plugin 2.x

This app pins `@cloudflare/vite-plugin` to 1.x. Version 2 replaces
`wrangler.jsonc` with `cloudflare.config.ts` and deploys with the `cf` CLI,
and wrangler cannot deploy its builds. Moving to 2.x means porting the config
above, switching the scripts and `scripts/lib/local-worker.ts` to `cf`, and
checking that the integration tests' `@cloudflare/vitest-plugin` still reads
the bindings.
