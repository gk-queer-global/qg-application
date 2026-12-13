import { HubError } from '@queerglobal/hub-edge';

/**
 * A state-changing page request came from another site (failed the
 * same-origin check). Extends the hub's error base so the page error
 * translator handles it like every other typed error.
 */
export class CrossSiteRequestError extends HubError {
  readonly code = 'cross_site_request';

  constructor() {
    super('cross-site form submission refused');
  }
}

/** The admin sign-in form was sent a token that is not the admin token. */
export class SignInRefusedError extends HubError {
  readonly code = 'sign_in_refused';

  constructor() {
    super('admin token not accepted');
  }
}
