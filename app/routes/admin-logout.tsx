import { redirect } from 'react-router';
import { applicationOf } from '../server/application-context.server';
import type { Route } from './+types/admin-logout';

/** Nothing to show: signing out is a POST. */
export async function loader() {
  return redirect('/admin');
}

/** Ends the admin session. */
export async function action({ request, context }: Route.ActionArgs) {
  const application = applicationOf(context);
  return application.errors.guard(request, async () => {
    application.origin.assert(request);
    return redirect('/', { headers: { 'Set-Cookie': await application.admin.signOut() } });
  });
}
