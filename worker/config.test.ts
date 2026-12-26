import { describe, expect, it } from 'vitest';
import source from '../wrangler.jsonc?raw';

/** Checks wrangler.jsonc for the mistakes that would put one environment's hands on another's data. */
type Binding = { binding: string; database_name: string; database_id: string; preview_database_id?: string; bucket_name: string };
interface Settings {
  name: string;
  vars: Record<string, string>;
  d1_databases: Binding[];
  r2_buckets: Binding[];
  durable_objects: { bindings: { name: string }[] };
  ratelimits: { name: string; namespace_id: string; simple: { limit: number; period: number } }[];
  secrets: { required: string[] };
  previews: Settings;
}

// Comments are whole lines or follow a space, and no value holds "//" after one.
const config = JSON.parse(source.replace(/(^|\s)\/\/.*$/gm, '')) as Settings & { env: Record<'staging' | 'production', Settings> };
const { staging, production } = config.env;
const environments = { development: config as Settings, staging, previews: staging.previews, production };

/** Everything that names a store of data. */
const stores = (settings: Settings) => [
  ...settings.d1_databases.flatMap((db) => [db.database_name, db.database_id]),
  ...settings.r2_buckets.map((bucket) => bucket.bucket_name),
  ...settings.ratelimits.map((limit) => limit.namespace_id),
];
const bindings = (settings: Settings) =>
  [
    ...settings.d1_databases.map((db) => db.binding),
    ...settings.r2_buckets.map((bucket) => bucket.binding),
    ...settings.durable_objects.bindings.map((object) => object.name),
    ...settings.ratelimits.map((limit) => limit.name),
  ].sort();

describe('wrangler.jsonc', () => {
  it('gives every environment the same bindings', () => {
    for (const [name, settings] of Object.entries(environments)) {
      expect(bindings(settings), name).toEqual(['ART', 'CONTENT', 'FLOOD', 'GAME', 'GOVERNOR']);
    }
  });

  it('lets a whole school play from one address, everywhere', () => {
    for (const [name, settings] of Object.entries(environments)) {
      expect(settings.ratelimits.map((limit) => limit.simple), name).toEqual([{ limit: 2000, period: 10 }]);
    }
  });

  it('never shares a store between two environments', () => {
    const all = Object.values(environments).flatMap(stores);
    expect(new Set(all).size).toBe(all.length);
  });

  it("points staging's preview databases at the previews' own", () => {
    expect(staging.d1_databases.map((db) => db.preview_database_id)).toEqual(staging.previews.d1_databases.map((db) => db.database_id));
    expect(production.d1_databases.every((db) => db.preview_database_id === undefined)).toBe(true);
  });

  it("can't spend money on a preview, and asks for every secret elsewhere", () => {
    expect(staging.previews.vars.AI_DAILY_CAP_USD).toBe('0');
    expect(staging.secrets.required).toEqual(production.secrets.required);
  });

  it('names each environment correctly', () => {
    expect(production.vars.ENVIRONMENT).toBe('production');
    expect([staging.vars.ENVIRONMENT, staging.previews.vars.ENVIRONMENT]).toEqual(['staging', 'staging']);
  });
});
