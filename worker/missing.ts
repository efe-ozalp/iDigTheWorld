import { errorResponse, HttpError } from '../server/http.js';
import type { Env } from './env.js';
import { apiHeaders } from './headers.js';

/**
 * An address no file answers to. A page's address gets the app, whatever it
 * says. A file that isn't there gets a plain 404: after a release, a tab left
 * open may ask for a script from the one before, and if it were given the page
 * instead, the browser would keep that under the script's name for a year.
 */
export async function missingFile(request: Request, url: URL, env: Env): Promise<Response> {
  const isFile = /\.[^/]+$/.test(url.pathname);
  if (isFile || !env.ASSETS || !['GET', 'HEAD'].includes(request.method)) {
    const response = errorResponse(new HttpError(404, 'not_found'));
    for (const [name, value] of Object.entries(apiHeaders(env.ENVIRONMENT ?? 'development'))) response.headers.set(name, value);
    return response;
  }
  return env.ASSETS.fetch(new Request(new URL('/', url), { method: request.method, headers: request.headers }));
}
