/**
 * The server's only way to write a log line. Each is one JSON object, so
 * Cloudflare's log search can filter on its fields.
 *
 * Logs must never hold personal data, coordinates, ids, or anything about the
 * daily sticker. So the fields are a closed list, text is limited to the plain
 * characters our own names use, and an error is reduced to its class name: a
 * message can quote a URL, a query or a place.
 */
export interface LogFields {
  /** The route's pattern, such as "/api/digs/:digId/surface". Never the address that was asked for. */
  route?: string;
  method?: string;
  status?: number;
  /** One of the codes in server/http.ts. */
  code?: string;
  /** The scheduled job's own name. */
  job?: string;
  /** A setting's name, never its value. */
  setting?: string;
  /** An outside service's host name. */
  host?: string;
  ms?: number;
  count?: number;
  error?: unknown;
}

type Level = 'info' | 'warn' | 'error';

/** Our own names are short and plain. Anything else was not written by us, so it is left out. */
const PLAIN = /^[\w :/.,-]{1,100}$/;
/** Long digit runs and decimals look like ids and coordinates. */
const NUMBERS = /\d{5,}|\d\.\d/;

const safe = (value: string): string => (PLAIN.test(value) && !NUMBERS.test(value) ? value : 'withheld');

/** What kind of error it was, without what it said. */
export const errorName = (err: unknown): string => safe(err instanceof Error ? err.name || 'Error' : typeof err);

function write(level: Level, event: string, fields: LogFields): void {
  const line: Record<string, string | number> = { level, event: safe(event) };
  for (const [name, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    if (name === 'error') line.error = errorName(value);
    else if (typeof value === 'number') line[name] = Math.round(value);
    else line[name] = safe(String(value));
  }
  console[level](JSON.stringify(line));
}

export const log = {
  info: (event: string, fields: LogFields = {}) => write('info', event, fields),
  warn: (event: string, fields: LogFields = {}) => write('warn', event, fields),
  error: (event: string, fields: LogFields = {}) => write('error', event, fields),
};
