import { useEffect, useSyncExternalStore } from 'react';
import type {
  ClaimResponse,
  DailyResponse,
  DailyResult,
  Day,
  DigResponse,
  Hint,
  HintLevel,
  MyDailyResponse,
  SurfaceResponse,
  SwimResponse,
} from '../../shared/contracts';
import type { LatLon } from '../../shared/types';
import { api, type ApiResult } from './api';
import { keepSticker } from './passport';

/**
 * The day's hidden sticker, as the browser sees it. The server never says
 * where it is: this file only passes on what a dig, a hint or a claim
 * answered. Nothing here throws, and with the server unreachable the app digs
 * on without a sticker.
 */

export type FoundSticker = Extract<DailyResult, { status: 'found' }>['sticker'];

/** A sticker that was found but is still where it was, with the dig that found it. */
export interface Unpeeled {
  digId: string;
  sticker: FoundSticker;
}

/** What surfacing said, and which dig said it. */
export interface Finding {
  digId: string;
  daily: DailyResult;
}

export interface DailyState {
  /** "down" when the server could not be reached at all. */
  status: 'loading' | 'ready' | 'down';
  today: DailyResponse | null;
  /** The player's own day, or null before their first dig or hint. */
  me: MyDailyResponse | null;
  unpeeled: Unpeeled | null;
}

// ---------- Stickers waiting to be peeled ----------

const UNPEELED_KEY = 'idig:unpeeled:v1';
const DAY_MS = 86_400_000;

/** A found sticker can be peeled until 48 hours after its day. */
const isStillThere = (day: Day, now = Date.now()): boolean => now < Date.parse(`${day}T00:00:00Z`) + 3 * DAY_MS;

function readUnpeeled(): Unpeeled | null {
  try {
    const saved = JSON.parse(localStorage.getItem(UNPEELED_KEY) ?? 'null') as Partial<Unpeeled> | null;
    const { digId, sticker } = saved ?? {};
    if (typeof digId !== 'string' || !sticker || typeof sticker.day !== 'string') return null;
    if (typeof sticker.place !== 'string' || !/^\/api\/stickers\/[\w-]+\.svg$/.test(sticker.image)) return null;
    return isStillThere(sticker.day) ? { digId, sticker } : null;
  } catch {
    return null;
  }
}

function writeUnpeeled(unpeeled: Unpeeled | null): void {
  try {
    if (unpeeled) localStorage.setItem(UNPEELED_KEY, JSON.stringify(unpeeled));
    else localStorage.removeItem(UNPEELED_KEY);
  } catch {
    // Without storage it is remembered until the page closes.
  }
  set({ unpeeled });
}

// ---------- The store ----------

let state: DailyState = { status: 'loading', today: null, me: null, unpeeled: null };
const listeners = new Set<() => void>();

function set(change: Partial<DailyState>): void {
  state = { ...state, ...change };
  listeners.forEach((listener) => listener());
}

/** How soon to ask again when the server could not be reached, or midnight has only just passed. */
const RETRY_MS = 30_000;
let timer: ReturnType<typeof setTimeout> | undefined;
let refreshing: Promise<void> | undefined;

/** Looks again at midnight UTC, when today's sticker goes and the next one is hidden. */
function schedule(): void {
  clearTimeout(timer);
  const left = state.today ? Date.parse(state.today.endsAt) - Date.now() : RETRY_MS;
  // A little late, and not everybody in the same instant.
  timer = setTimeout(() => void refresh(), Math.min(Math.max(left + 500 + Math.random() * 2500, state.today ? 5000 : RETRY_MS), DAY_MS));
}

async function load(): Promise<void> {
  const [today, me] = await Promise.all([api.get<DailyResponse>('/api/daily'), api.get<MyDailyResponse>('/api/daily/me')]);
  if (!today.ok) {
    // Keep what is known already, unless its day is over.
    const stale = !state.today || Date.parse(state.today.endsAt) <= Date.now();
    set(stale ? { status: 'down', today: null, me: null } : {});
    schedule();
    return;
  }
  // 401 only means that this browser has no passport yet.
  const mine = me.ok && me.data.day === today.data.day ? me.data : me.ok || me.status === 401 ? null : state.me;
  set({ status: 'ready', today: today.data, me: mine });
  schedule();
  if (mine?.foundWith && !mine.claimed && !state.unpeeled) await recover(mine.foundWith);
}

/** Asks the server where things stand. */
export function refresh(): Promise<void> {
  refreshing ??= load().finally(() => (refreshing = undefined));
  return refreshing;
}

/**
 * Finds the picture of a sticker this player found earlier and never peeled,
 * when this browser has forgotten it. Asking a dig again gives its first answer.
 */
async function recover(digId: string): Promise<void> {
  for (const step of ['surface', 'swim']) {
    const answer = await api.post<SurfaceResponse>(`/api/digs/${digId}/${step}`);
    if (!answer.ok) return;
    if (answer.data.daily.status === 'found') return writeUnpeeled({ digId, sticker: answer.data.daily.sticker });
    if (answer.data.daily.status !== 'ashore') return;
  }
}

let started = false;

/** Today's sticker, kept up to date for as long as the page is open. */
export function useDaily(): DailyState {
  useEffect(() => {
    if (started) return;
    started = true;
    set({ unpeeled: readUnpeeled() });
    void refresh();
    // A laptop that slept through midnight wakes up on the wrong day.
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && (!state.today || Date.parse(state.today.endsAt) <= Date.now())) void refresh();
    });
  }, []);
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

// ---------- Hints ----------

/** Opens one hint. Resolves with what went wrong, or null once it is open. */
export async function openHint(level: HintLevel): Promise<'busy' | 'failed' | null> {
  const answer = await api.post<Hint>('/api/daily/hints', { level });
  if (!answer.ok) {
    // Out of step, probably because midnight has passed.
    if (answer.status === 409) void refresh();
    return answer.status === 429 ? 'busy' : 'failed';
  }
  const day = state.today?.day ?? '';
  const me = state.me ?? { day, hints: [], misses: [], foundWith: null, claimed: false };
  const hints = [...me.hints.filter((hint) => hint.level !== level), answer.data].sort((a, b) => a.level - b.level);
  set({ me: { ...me, hints } });
  return null;
}

// ---------- Digs ----------

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Asks until there is an answer worth having. Only "not yet" and lost connections are asked again. */
async function insist<T>(ask: () => Promise<ApiResult<T>>, pauses: readonly number[]): Promise<T | null> {
  for (let i = 0; ; i++) {
    const answer = await ask();
    if (answer.ok) return answer.data;
    const again = answer.error === 'too_soon' || answer.status === 0 || answer.status >= 500;
    if (!again || i >= pauses.length) return null;
    await wait(answer.retryAfterMs ?? pauses[i]);
  }
}

/** One dig, as the server follows it. Every step is asked for once and answered with null when the server is no help. */
export interface DigReport {
  /** Call when the explorer comes up. */
  surface(): Promise<(SurfaceResponse & { digId: string }) | null>;
  /** Call when the explorer swims for the coast. */
  swim(): Promise<(SwimResponse & { digId: string }) | null>;
}

const PAUSES = [1200, 2500, 5000];

/** Tells the server that a dig has begun. Nothing on screen waits for this. */
export function reportDig(origin: LatLon): DigReport {
  // Not repeated on failure: each call is a dig of its own.
  const dig = api.post<DigResponse>('/api/digs', { origin }).then((answer) => (answer.ok ? answer.data.digId : null));

  const step = async <T extends SurfaceResponse>(name: 'surface' | 'swim') => {
    const digId = await dig;
    if (!digId) return null;
    const answer = await insist(() => api.post<T>(`/api/digs/${digId}/${name}`), PAUSES);
    if (!answer) return null;
    if (answer.daily.status === 'found') writeUnpeeled({ digId, sticker: answer.daily.sticker });
    // The note on the globe lists today's misses.
    void refresh();
    return { ...answer, digId };
  };

  let surfaced: ReturnType<DigReport['surface']> | undefined;
  let swum: ReturnType<DigReport['swim']> | undefined;
  const surface = () => (surfaced ??= step<SurfaceResponse>('surface'));
  return {
    surface,
    swim: () => (swum ??= surface().then((up) => (up ? step<SwimResponse>('swim') : null))),
  };
}

// ---------- Peeling ----------

/**
 * Takes a found sticker for the passport. Resolves with false when it could
 * not be taken just now; it is then still there to be tried again.
 */
export async function peel({ digId }: Pick<Unpeeled, 'digId'>): Promise<boolean> {
  const answer = await api.post<ClaimResponse>('/api/daily/claim', { digId });
  if (!answer.ok) {
    // Refused for good: too late, or not this player's dig any more.
    if (answer.status === 404 || answer.status === 409) {
      writeUnpeeled(null);
      void refresh();
    }
    return false;
  }
  keepSticker(answer.data.sticker);
  writeUnpeeled(null);
  if (state.me && state.me.day === answer.data.sticker.day) set({ me: { ...state.me, claimed: true } });
  return true;
}

// ---------- Time left ----------

/** "5 h 12 min", for the countdown. */
export function timeLeft(endsAt: string, now = Date.now()): { hours: number; minutes: number } {
  const minutes = Math.max(0, Math.ceil((Date.parse(endsAt) - now) / 60_000));
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}
