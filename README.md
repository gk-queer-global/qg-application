# Queer Global Application

The QueerGlobal resource directory as one Cloudflare Worker. React Router 8
(framework mode, server rendering) serves the pages, and the TypeScript hub
library from [hub-framework](https://github.com/grand-kru-technologies/hub-framework)
(`edge/`, a git submodule under `vendor/`) serves the JSON API. Both share one
D1 database.

This is "Prototype B" of a stack comparison. It is built here on purpose,
instead of upgrading `qg-frontend-v2` in place, so the two stacks can be
compared side by side. It must pass the same conformance suite as the Go hub
prototype (`vendor/hub-framework/conformance`).

## Run it locally

Needs Node 22.22 or later. No Cloudflare account is needed: wrangler runs
workerd and a local D1 under `.wrangler/`.

```sh
npm run setup                     # git submodule update, build edge library, npm ci
cp .dev.vars.example .dev.vars    # sets ADMIN_TOKEN for local dev
npm run build
npm run db:migrate:local
npm run db:seed:local             # optional sample data
npx wrangler dev --port 8787      # or: npm start (build + dev)
```

- Pages: http://localhost:8787/ (directory), `/submit`, `/admin` (token from `.dev.vars`)
- API: `/health`, `/api/resource`, `/api/resource/:id`, `/api/resource/:id/approve|reject`
- `npm run dev` runs the Vite dev server with hot reload on the same Worker runtime.

## Tests

| Layer | Command | What it runs |
| --- | --- | --- |
| Types | `npm run typecheck` | `tsc` over the app, the Worker and all tests |
| Unit | `npm run test:unit` | domain, form errors, admin sessions, error mapping and wiring on an in-memory repository (Node) |
| Integration | `npm run test:integration` | migrations and the full app on local D1 inside workerd (`@cloudflare/vitest-plugin`) |
| End-to-end | `npm run test:e2e` | builds, migrates a fresh local D1, starts `wrangler dev`, runs the 9 conformance cases (fails on any failure), then HTML-level page flows |
| Browser | `npm run test:browser` | Playwright + axe in Chromium. Runs in CI. Needs `npx playwright install chromium` locally |

CI (`.github/workflows/ci.yml`) runs every layer on each pull request.

## How it is put together

- `workers/app.ts`: the Worker. Requests the hub owns (`/health`, `/api/...`) go
  to the hub, and everything else goes to React Router.
- `app/server/application.server.ts`: the composition root. It builds the hub
  (descriptor `aggregates/resource.aggregate.yaml`, schema from the submodule,
  D1 repository), the `ResourceDirectory` the pages use, and the admin gate.
  Nothing is global, and tests swap the repository, clock, ids and logger.
- `app/domain/`: value objects and the form model, all driven by the shared
  JSON Schema (`resource.schema.json`). Server-side validation on the pages is
  the same validator the API uses.
- `app/server/page-error-translator.server.ts`: the one place where hub errors
  become page responses. The API's equivalent is the hub's `ErrorResponder`.
- `migrations/`: D1 migrations. `0001` is exactly the library's
  `aggregateTableSql('resource', { indexedFields: ['kind'] })`, and a test keeps
  them equal.

### Admin authentication

The API takes `Authorization: Bearer <ADMIN_TOKEN>` on every request, as the
conformance contract requires. The pages use a signed session cookie instead:
the admin enters the token once on `/admin/login` and gets `qg_admin`, which is
HttpOnly, SameSite=Strict, Secure on https, 8 hours, and HMAC-signed. The
token is not stored in it. This is chosen because the forms work without
JavaScript. A per-request token would have to sit in every form, where page
scripts could read it, or be typed for each action. The signing key is derived
from `ADMIN_TOKEN`, so rotating the token signs everyone out and there is no
second secret to manage. The API ignores the cookie, so it cannot be used for
cross-site requests against the API. Page actions are also checked for a
same-origin `Origin` (React Router's own check and `SameOriginGuard`).

## Deploying

Staging (`https://qg-application.staging.grandkru.com`) deploys from GitHub
Actions after the tests pass: `node scripts/deploy.ts --target staging`. It
requires three GitHub staging secrets: `CLOUDFLARE_API_TOKEN`,
`QG_STAGING_ADMIN_TOKEN` and `QG_STAGING_HTTP_PASSWORD`. See [docs/deploy.md](docs/deploy.md). Manual checks are in
[docs/manual-test-steps.md](docs/manual-test-steps.md).
