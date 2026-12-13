import { index, route, type RouteConfig } from '@react-router/dev/routes';

/**
 * Page routes. `/health` and `/api/...` never reach React Router: the Worker
 * (workers/app.ts) hands them to the hub first.
 */
export default [
  index('routes/directory.tsx'),
  route('resources/:id', 'routes/resource-detail.tsx'),
  route('submit', 'routes/submit.tsx'),
  route('submit/thanks', 'routes/submit-thanks.tsx'),
  route('admin', 'routes/admin-queue.tsx'),
  route('admin/login', 'routes/admin-login.tsx'),
  route('admin/logout', 'routes/admin-logout.tsx'),
] satisfies RouteConfig;
