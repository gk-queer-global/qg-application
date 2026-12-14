import { Link } from 'react-router';
import { ExternalLink } from '../components/external-link';
import { DateLabel } from '../domain/date-label';
import { applicationOf } from '../server/application-context.server';
import type { Route } from './+types/resource-detail';

export const meta: Route.MetaFunction = ({ loaderData }) => [
  { title: loaderData ? `${loaderData.resource.title} | QueerGlobal Resources` : 'Not found | QueerGlobal Resources' },
  ...(loaderData?.resource.description ? [{ name: 'description', content: loaderData.resource.description.slice(0, 160) }] : []),
];

/** One resource: public when approved; admins (signed in) see any state. */
export async function loader({ request, params, context }: Route.LoaderArgs) {
  const application = applicationOf(context);
  return application.errors.guard(request, async () => {
    const principal = await application.admin.principalOf(request);
    const resource = await application.directory.find(params.id, principal);
    return { resource: resource.toView(), isAdmin: principal.isAdmin };
  });
}

export default function ResourceDetail({ loaderData }: Route.ComponentProps) {
  const { resource, isAdmin } = loaderData;
  return (
    <article aria-labelledby="resource-title">
      <p>
        <Link to="/">← Back to the directory</Link>
      </p>
      <h1 id="resource-title">{resource.title}</h1>
      {isAdmin && resource.status !== 'approved' ? (
        <p className="notice">
          Status: <span className="status">{resource.status}</span>. Only admins can see this page.
        </p>
      ) : null}
      <dl className="details">
        <dt>Kind</dt>
        <dd>
          <span className="kind">{resource.kindLabel}</span>
        </dd>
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
        <dt>Added</dt>
        <dd>
          <time dateTime={resource.createdAt}>{DateLabel.of(resource.createdAt)}</time>
        </dd>
      </dl>
      {resource.description ? (
        <section aria-labelledby="about-title">
          <h2 id="about-title">About</h2>
          <p className="description">{resource.description}</p>
        </section>
      ) : null}
    </article>
  );
}
