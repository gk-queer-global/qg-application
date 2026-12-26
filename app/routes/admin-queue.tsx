import { ValidationError } from '@queerglobal/hub-edge';
import { Form, Link, redirect } from 'react-router';
import { ExternalLink } from '../components/external-link';
import { DateLabel } from '../domain/date-label';
import { isResourceStatus, RESOURCE_STATUSES, type ResourceStatus } from '../domain/resource';
import { applicationOf } from '../server/application-context.server';
import { Decision } from '../server/decision.server';
import type { Route } from './+types/admin-queue';

export const meta: Route.MetaFunction = () => [{ title: 'Review queue | QueerGlobal Resources' }, { name: 'robots', content: 'noindex' }];

const STATUS_LABELS: Readonly<Record<ResourceStatus, string>> = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected' };

/** The admin queue for one state (default: pending). Signed-out visitors are sent to sign-in. */
export async function loader({ request, context }: Route.LoaderArgs) {
  const application = applicationOf(context);
  const params = new URL(request.url).searchParams;
  return application.errors.guard(request, async () => {
    const requested = params.get('status') ?? 'pending';
    if (!isResourceStatus(requested)) throw ValidationError.single('/status', 'enum', `status must be one of: ${RESOURCE_STATUSES.join(', ')}.`);
    const principal = await application.admin.principalOf(request);
    const page = await application.directory.queue(requested, principal);
    const decision = Decision.parse(params.get('decided'));
    const decidedId = params.get('id');
    let notice: string | undefined;
    if (decision && decidedId) {
      const decided = await application.directory.find(decidedId, principal);
      notice = `${decision.outcome} “${decided.toView().title}”.`;
    }
    return { status: requested, items: page.items.map((resource) => resource.toView()), total: page.total, notice };
  });
}

/** Approves or rejects one pending resource, then redirects back (post/redirect/get). */
export async function action({ request, context }: Route.ActionArgs) {
  const application = applicationOf(context);
  return application.errors.guard(request, async () => {
    application.origin.assert(request);
    const form = await request.formData();
    const decision = Decision.parse(form.get('intent'));
    const id = form.get('id');
    if (!decision || typeof id !== 'string' || id === '') throw ValidationError.single('/intent', 'enum', 'Choose approve or reject for a resource.');
    const principal = await application.admin.principalOf(request);
    await application.directory.decide(id, decision, principal);
    return redirect(`/admin?status=pending&decided=${decision.action}&id=${encodeURIComponent(id)}`);
  });
}

export default function AdminQueue({ loaderData }: Route.ComponentProps) {
  const { status, items, total, notice } = loaderData;
  return (
    <>
      <div className="actions" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
        <h1>Review queue</h1>
        <Form method="post" action="/admin/logout">
          <button type="submit" className="secondary">
            Sign out
          </button>
        </Form>
      </div>
      {notice ? (
        <p className="notice" role="status">
          {notice}
        </p>
      ) : null}
      <nav aria-label="Filter by status">
        <ul className="tabs">
          {RESOURCE_STATUSES.map((option) => (
            <li key={option}>
              <Link to={`/admin?status=${option}`} aria-current={option === status ? 'page' : undefined}>
                {STATUS_LABELS[option]}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <h2>
        {STATUS_LABELS[status]} ({total})
      </h2>
      {items.length === 0 ? (
        <p>Nothing here.</p>
      ) : (
        <ul className="results" aria-label={`${STATUS_LABELS[status]} resources`}>
          {items.map((resource) => (
            <li key={resource.id}>
              <article className="card" aria-labelledby={`queue-${resource.id}`}>
                <h3 id={`queue-${resource.id}`}>
                  <Link to={`/resources/${resource.id}`}>{resource.title}</Link>
                </h3>
                <dl className="details">
                  <dt>Kind</dt>
                  <dd>{resource.kindLabel}</dd>
                  {resource.location ? (
                    <>
                      <dt>Location</dt>
                      <dd>{resource.location}</dd>
                    </>
                  ) : null}
                  {resource.link ? (
                    <>
                      <dt>Website</dt>
                      <dd>
                        <ExternalLink href={resource.link}>{resource.link}</ExternalLink>
                      </dd>
                    </>
                  ) : null}
                  <dt>Submitted</dt>
                  <dd>
                    <time dateTime={resource.createdAt}>{DateLabel.of(resource.createdAt)}</time>
                  </dd>
                </dl>
                {resource.description ? <p>{resource.description}</p> : null}
                {resource.status === 'pending' ? (
                  <Form method="post" className="actions" aria-label={`Decide on ${resource.title}`}>
                    <input type="hidden" name="id" value={resource.id} />
                    <button type="submit" name="intent" value="approve">
                      Approve<span className="visually-hidden"> {resource.title}</span>
                    </button>
                    <button type="submit" name="intent" value="reject" className="danger">
                      Reject<span className="visually-hidden"> {resource.title}</span>
                    </button>
                  </Form>
                ) : null}
              </article>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
