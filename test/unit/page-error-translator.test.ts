import {
  ConcurrentModificationError,
  InvalidTransitionError,
  MemoryLogger,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '@queerglobal/hub-edge';
import { describe, expect, it } from 'vitest';
import { CrossSiteRequestError, SignInRefusedError } from '../../app/server/errors.server';
import { PageErrorTranslator } from '../../app/server/page-error-translator.server';

const request = new Request('https://qg.test/admin?status=rejected');

/** Reads status and data from either a Response or React Router's data() result. */
const outcome = (result: unknown): { status: number; data?: unknown; location?: string | null } => {
  if (result instanceof Response) return { status: result.status, location: result.headers.get('Location') };
  const value = result as { init?: { status?: number }; data?: unknown };
  return { status: value.init?.status ?? 200, data: value.data };
};

describe('PageErrorTranslator', () => {
  it.each([
    [new NotFoundError(), 404],
    [new InvalidTransitionError('approve', 'approved'), 409],
    [new ConcurrentModificationError('x'), 409],
    [ValidationError.single('/q', 'maxLength', 'q is too long.'), 400],
    [new CrossSiteRequestError(), 403],
    [new SignInRefusedError(), 401],
  ])('maps %s to %i with a title and message', (error, status) => {
    const result = outcome(new PageErrorTranslator(new MemoryLogger()).toResponse(error, request));
    expect(result.status).toBe(status);
    expect(result.data).toMatchObject({ title: expect.any(String), message: expect.any(String) });
  });

  it('sends unauthorized visitors to sign-in and back', () => {
    const result = outcome(new PageErrorTranslator(new MemoryLogger()).toResponse(new UnauthorizedError(), request));
    expect(result.status).toBe(302);
    expect(result.location).toBe('/admin/login?next=%2Fadmin%3Fstatus%3Drejected');
  });

  it('logs unexpected errors and hides their details', () => {
    const logger = new MemoryLogger();
    const result = outcome(new PageErrorTranslator(logger).toResponse(new Error('database exploded'), request));
    expect(result.status).toBe(500);
    expect(JSON.stringify(result.data)).not.toContain('exploded');
    expect(logger.entries[0]).toMatchObject({ level: 'ERROR', fields: { path: '/admin', error: 'Error: database exploded' } });
  });

  it('passes responses (redirects) through untouched', () => {
    const redirect = new Response(null, { status: 302, headers: { Location: '/' } });
    expect(new PageErrorTranslator(new MemoryLogger()).toResponse(redirect, request)).toBe(redirect);
  });

  it('guard() returns results and throws translated errors', async () => {
    const translator = new PageErrorTranslator(new MemoryLogger());
    await expect(translator.guard(request, async () => 7)).resolves.toBe(7);
    const thrown = await translator.guard(request, async () => { throw new NotFoundError(); }).catch((error: unknown) => error);
    expect(outcome(thrown).status).toBe(404);
  });

  it('has exactly one mapping per error class', () => {
    const types = PageErrorTranslator.MAPPINGS.map((mapping) => mapping.type);
    expect(new Set(types).size).toBe(types.length);
  });
});
