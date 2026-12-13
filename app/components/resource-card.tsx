import { Link } from 'react-router';
import { DateLabel } from '../domain/date-label';
import type { ResourceView } from '../domain/resource';

/** One resource in a list: title linking to its page, kind, location and a short description. */
export function ResourceCard({ resource, headingLevel = 2 }: { resource: ResourceView; headingLevel?: 2 | 3 }) {
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <article className="card" aria-labelledby={`resource-${resource.id}`}>
      <Heading id={`resource-${resource.id}`}>
        <Link to={`/resources/${resource.id}`}>{resource.title}</Link>
      </Heading>
      <p>
        <span className="kind">{resource.kindLabel}</span>
        {resource.location ? <> · {resource.location}</> : null}
      </p>
      {resource.description ? <p>{resource.description}</p> : null}
      <p className="hint">
        Added <time dateTime={resource.createdAt}>{DateLabel.of(resource.createdAt)}</time>
      </p>
    </article>
  );
}
