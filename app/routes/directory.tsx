import { Form, useNavigation } from 'react-router';
import { ResourceCard } from '../components/resource-card';
import { ResourceKind } from '../domain/resource-kind';
import { applicationOf } from '../server/application-context.server';
import type { Route } from './+types/directory';

export const meta: Route.MetaFunction = () => [
  { title: 'Resource directory | QueerGlobal Resources' },
  { name: 'description', content: 'Find community-reviewed queer and trans resources: medical, legal, housing, financial and more.' },
];

/** Approved resources matching `q` and `kind`. */
export async function loader({ request, context }: Route.LoaderArgs) {
  const application = applicationOf(context);
  const params = new URL(request.url).searchParams;
  return application.errors.guard(request, async () => {
    const page = await application.directory.search(params);
    return {
      items: page.items.map((resource) => resource.toView()),
      total: page.total,
      q: params.get('q') ?? '',
      kind: ResourceKind.parse(params.get('kind'))?.code ?? '',
    };
  });
}

export default function Directory({ loaderData }: Route.ComponentProps) {
  const { items, total, q, kind } = loaderData;
  const navigation = useNavigation();
  const searching = navigation.state === 'loading' && navigation.location.pathname === '/';
  const filtered = q !== '' || kind !== '';
  return (
    <>
      <h1>Resource directory</h1>
      <Form method="get" role="search" aria-label="Search resources" className="search">
        <div className="field">
          <label htmlFor="q">Search</label>
          <input id="q" name="q" type="search" defaultValue={q} maxLength={200} />
        </div>
        <div className="field">
          <label htmlFor="kind">Kind</label>
          <select id="kind" name="kind" defaultValue={kind}>
            <option value="">All kinds</option>
            {ResourceKind.all().map((option) => (
              <option key={option.code} value={option.code}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <button type="submit">Search</button>
        </div>
      </Form>
      <p role="status" aria-live="polite" aria-busy={searching}>
        {total === 1 ? '1 resource' : `${total} resources`}
        {filtered ? ' match your search.' : ' listed.'}
      </p>
      {items.length === 0 ? (
        <p>
          No resources found. <a href="/submit">Suggest one</a>.
        </p>
      ) : (
        <ul className="results" aria-label="Resources">
          {items.map((resource) => (
            <li key={resource.id}>
              <ResourceCard resource={resource} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
