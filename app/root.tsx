import { isRouteErrorResponse, Links, Meta, NavLink, Outlet, Scripts, ScrollRestoration } from 'react-router';
import type { Route } from './+types/root';
import stylesheet from './app.css?url';
import type { PageErrorData } from './domain/page-error';

export const links: Route.LinksFunction = () => [{ rel: 'stylesheet', href: stylesheet }];

/** The document shell shared by every page, including error pages. */
export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
      </head>
      <body>
        <a className="skip-link" href="#main">
          Skip to main content
        </a>
        <header className="site-header">
          <p className="site-name">
            <a href="/">QueerGlobal Resources</a>
          </p>
          <nav aria-label="Main">
            <ul>
              <li>
                <NavLink to="/" end>
                  Directory
                </NavLink>
              </li>
              <li>
                <NavLink to="/submit">Submit a resource</NavLink>
              </li>
              <li>
                <NavLink to="/admin">Admin</NavLink>
              </li>
            </ul>
          </nav>
        </header>
        <main id="main" tabIndex={-1}>
          {children}
        </main>
        <footer className="site-footer">
          <p>Listings are reviewed by volunteers before they appear.</p>
        </footer>
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}

function isPageErrorData(value: unknown): value is PageErrorData {
  return typeof value === 'object' && value !== null && 'title' in value && 'message' in value;
}

/** Error page for thrown statuses (404, 409, ...) and unexpected failures. */
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let title = 'Something went wrong';
  let message = 'The page could not be loaded. Please try again.';
  let status: number | undefined;
  if (isRouteErrorResponse(error)) {
    status = error.status;
    if (isPageErrorData(error.data)) {
      title = error.data.title;
      message = error.data.message;
    } else if (error.status === 404) {
      title = 'Not found';
      message = 'There is no page at this address.';
    }
  }
  return (
    <section aria-labelledby="error-title">
      <title>{`${title} | QueerGlobal Resources`}</title>
      <h1 id="error-title">{title}</h1>
      {status === undefined ? null : <p className="error-status">Error {status}</p>}
      <p>{message}</p>
      <p>
        <a href="/">Back to the directory</a>
      </p>
    </section>
  );
}
