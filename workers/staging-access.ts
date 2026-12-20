import { constantTimeEqual } from '@queerglobal/hub-edge';

/** Browsers use Basic. API clients can supply the same staging credential
 * separately so Authorization remains available for the hub's bearer token. */
export async function withStagingAccess(
  request: Request,
  password: string | undefined,
  serve: (request: Request) => Promise<Response>,
  revision?: string,
): Promise<Response> {
  const authorization = request.headers.get('Authorization') ?? '';
  const basic = /^Basic /i.test(authorization);
  const credential = basic ? authorization : request.headers.get('X-Staging-Authorization') ?? '';
  const match = /^Basic ([A-Za-z0-9+/]+=*)$/i.exec(credential);
  if (!password || !match || !(await constantTimeEqual(match[1]!, btoa('reviewer:' + password)))) {
    return new Response(null, { status: 401, headers: {
      'WWW-Authenticate': 'Basic realm="QueerGlobal staging", charset="UTF-8"',
      'Cache-Control': 'private, no-store',
    } });
  }
  const clean = new Request(request);
  clean.headers.delete('X-Staging-Authorization');
  if (basic) clean.headers.delete('Authorization');
  const original = await serve(clean);
  const response = new Response(original.body, original);
  if (revision) response.headers.set('X-QG-Revision', revision);
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
