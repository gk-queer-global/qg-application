import { RouterContextProvider, createRequestHandler } from 'react-router';
import { applicationContext } from '../app/server/application-context.server';
import { Application, type WorkerEnv } from '../app/server/application.server';
import { withStagingAccess } from './staging-access';

const pages = createRequestHandler(() => import('virtual:react-router/server-build'), import.meta.env.MODE);

/**
 * The Worker: the hub answers `/health` and `/api/...` (the HTTP contract),
 * React Router renders every other path. Both share one Application, so
 * pages and API use the same services and the same D1 database.
 */
export default {
  async fetch(request, env, ctx): Promise<Response> {
    if (env.STAGING_AUTH === 'required') {
      return withStagingAccess(request, env.STAGING_PASSWORD, async clean => {
        if (env.ASSETS && (clean.method === 'GET' || clean.method === 'HEAD')) {
          const asset = await env.ASSETS.fetch(clean);
          if (asset.status !== 404) return asset;
        }
        return serve(clean, env, ctx);
      }, import.meta.env.VITE_QG_RELEASE_SHA);
    }
    return serve(request, env, ctx);
  },
} satisfies ExportedHandler<WorkerEnv>;

async function serve(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
  const application = Application.create(env, ctx, request);
  if (application.hub.owns(new URL(request.url))) return application.hub.handle(request);
  const context = new RouterContextProvider();
  context.set(applicationContext, application);
  return pages(request, context);
}
