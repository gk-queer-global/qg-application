import { data, Form, redirect } from 'react-router';
import { LocalPath } from '../domain/local-path';
import { applicationOf } from '../server/application-context.server';
import { SignInRefusedError } from '../server/errors.server';
import type { Route } from './+types/admin-login';

export const meta: Route.MetaFunction = () => [{ title: 'Admin sign-in | QueerGlobal Resources' }, { name: 'robots', content: 'noindex' }];

/** Signed-in admins skip the form. */
export async function loader({ request, context }: Route.LoaderArgs) {
  const application = applicationOf(context);
  const next = LocalPath.parse(new URL(request.url).searchParams.get('next'), '/admin').value;
  if ((await application.admin.principalOf(request)).isAdmin) throw redirect(next);
  return { next };
}

/** Checks the token and starts an HttpOnly session cookie. */
export async function action({ request, context }: Route.ActionArgs) {
  const application = applicationOf(context);
  const form = await application.errors.guard(request, async () => {
    application.origin.assert(request);
    return request.formData();
  });
  const next = LocalPath.parse(form.get('next'), '/admin').value;
  try {
    const cookie = await application.admin.signIn(form.get('token'));
    return redirect(next, { headers: { 'Set-Cookie': cookie } });
  } catch (error) {
    if (error instanceof SignInRefusedError) return data({ error: 'That admin token was not accepted.' }, { status: 401 });
    throw application.errors.toResponse(error, request);
  }
}

export default function AdminLogin({ loaderData, actionData }: Route.ComponentProps) {
  const error = actionData?.error;
  return (
    <>
      <h1>Admin sign-in</h1>
      <p>Enter the admin token to review submissions.</p>
      <Form method="post" aria-label="Admin sign-in">
        <input type="hidden" name="next" value={loaderData.next} />
        <div className="field">
          <label htmlFor="token">Admin token</label>
          {error ? (
            <span className="field-error" id="token-error" role="alert">
              {error}
            </span>
          ) : null}
          <input
            id="token"
            name="token"
            type="password"
            required
            autoComplete="current-password"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'token-error' : undefined}
          />
        </div>
        <button type="submit">Sign in</button>
      </Form>
    </>
  );
}
