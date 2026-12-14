import {
  ConcurrentModificationError,
  HubError,
  InvalidTransitionError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
  type Logger,
} from '@queerglobal/hub-edge';
import { data, redirect } from 'react-router';
import type { PageErrorData } from '../domain/page-error';
import { CrossSiteRequestError, SignInRefusedError } from './errors.server';

type ErrorClass<E extends HubError> = abstract new (...args: never[]) => E;

/** How one error class becomes a page response. */
interface PageMapping<E extends HubError> {
  readonly type: ErrorClass<E>;
  readonly respond: (error: E, request: Request) => Response | ReturnType<typeof data>;
}


const mapping = <E extends HubError>(entry: PageMapping<E>): PageMapping<HubError> => entry as unknown as PageMapping<HubError>;

const page = (status: number, title: string, message: string) => data<PageErrorData>({ title, message }, { status });

/**
 * The one place where the hub's typed errors become page responses: status
 * codes for error boundaries, or a redirect to sign-in. The JSON API has its
 * own single place (the hub's ErrorResponder); both start from the same
 * error classes, so a 404 in the API is a 404 page in the UI.
 */
export class PageErrorTranslator {
  static readonly SIGN_IN_PATH = '/admin/login';

  static readonly MAPPINGS: readonly PageMapping<HubError>[] = [
    mapping({ type: NotFoundError, respond: () => page(404, 'Not found', 'There is no published resource at this address.') }),
    mapping({
      type: UnauthorizedError,
      respond: (_error, request) => {
        const url = new URL(request.url);
        return redirect(`${PageErrorTranslator.SIGN_IN_PATH}?next=${encodeURIComponent(url.pathname + url.search)}`);
      },
    }),
    mapping({ type: InvalidTransitionError, respond: (error) => page(409, 'Already decided', `This resource can no longer be changed: ${error.message}.`) }),
    mapping({ type: ConcurrentModificationError, respond: () => page(409, 'Changed by someone else', 'Another admin changed this resource at the same time. Reload and try again.') }),
    mapping({ type: ValidationError, respond: (error) => page(400, 'Check your request', error.issues.map((issue) => issue.message).join(' ')) }),
    mapping({ type: CrossSiteRequestError, respond: () => page(403, 'Request refused', 'This form must be sent from this site.') }),
    mapping({ type: SignInRefusedError, respond: () => page(401, 'Not signed in', 'That admin token was not accepted.') }),
  ];

  constructor(private readonly logger: Logger) {}

  /**
   * The response to throw from a loader or action for `error`. Unknown
   * errors are logged and become a 500 without details.
   */
  toResponse(error: unknown, request: Request): Response | ReturnType<typeof data> {
    if (error instanceof Response) return error;
    if (error instanceof HubError) {
      const entry = PageErrorTranslator.MAPPINGS.find((candidate) => error instanceof candidate.type);
      if (entry) return entry.respond(error, request);
    }
    this.logger.log('ERROR', 'page request failed', {
      path: new URL(request.url).pathname,
      error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    });
    return page(500, 'Something went wrong', 'The page could not be loaded. Please try again.');
  }

  /**
   * Runs page work, turning thrown errors into page responses. Use in every
   * loader and action so no route picks status codes itself.
   */
  async guard<T>(request: Request, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      throw this.toResponse(error, request);
    }
  }
}
