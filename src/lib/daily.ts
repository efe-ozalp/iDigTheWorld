import { useEffect, useSyncExternalStore } from 'react';
import type {
  ClaimResponse,
  DailyResponse,
  DailyResult,
  DigRequest,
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
  /** Newest first. */
  unpeeled: Unpeeled[];
}

// ---------- Stickers waiting to be peeled ----------

const UNPEELED_KEY = 'idig:unpeeled:v1';
const DAY_MS = 86_400_000;

/**
 * A found sticker can be peeled until 48 hours after its day. The server's date
 * is used once it is known, because a device's own clock may be wrong.
 */
function isStillThere({ sticker }: Unpeeled): boolean {
  const today = state.today?.day ?? new Date().toISOString().slice(0, 10);
  return Date.parse(today) <= Date.parse(sticker.day) + 2 * DAY_MS;
}

function isUnpeeled(value: unknown): value is Unpeeled {
  const { digId, sticker } = (value ?? {}) as Partial<Unpeeled>;
  return (
    typeof digId === 'string' &&
    typeof sticker?.day === 'string' &&
    typeof sticker.place === 'string' &&
    /^\/api\/stickers\/[\w-]+\.svg$/.test(sticker.image)
  );
}

/** What this browser has written down, or null when it cannot keep anything. */
function readUnpeeled(): Unpeeled[] | null {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(UNPEELED_KEY) ?? '[]');
    return [saved].flat().filter(isUnpeeled);
  } catch {
    return null;
  }
}

/**
 * Changes the list of stickers still to be peeled. It starts from what is
 * stored, not from what this page remembers, so that two tabs never undo each
 * other's finds. Any whose time is up are dropped on the way.
 */
function changeUnpeeled(change: (finds: Unpeeled[]) => Unpeeled[]): void {
  const finds = change(readUnpeeled() ?? state.unpeeled)
    .filter((find) => isStillThere(find) && !peeledDays.has(find.sticker.day))
    .sort((a, b) => b.sticker.day.localeCompare(a.sticker.day));
  try {
    if (finds.length > 0) localStorage.setItem(UNPEELED_KEY, JSON.stringify(finds));
    else localStorage.removeItem(UNPEELED_KEY);
  } catch {
    // Without storage they are remembered until the page closes.
  }
  set({ unpeeled: finds });
}

/** Adds finds. A day has one sticker, so a newer find of it takes the older one's place: the older may be from a lost passport. */
const keepFinds = (more: readonly Unpeeled[]) =>
  changeUnpeeled((finds) => [...finds.filter(({ sticker }) => !more.some((one) => one.sticker.day === sticker.day)), ...more]);

/** Peeled since the page opened. An answer that was on its way at the time still calls them unpeeled. */
const peeledDays = new Set<string>();

// ---------- The store ----------

let state: DailyState = { status: 'loading', today: null, me: null, unpeeled: [] };
const listeners = new Set<() => void>();

function set(change: Partial<DailyState>): void {
  state = { ...state, ...change };
  listeners.forEach((listener) => listener());
}

/** How soon to ask again when the server could not be reached, or midnight has only just passed. */
const RETRY_MS = 30_000;
/** How soon to look again on a day that has no sticker yet. One may still be hidden a little late. */
const LATE_MS = 4 * 60_000;
let timer: ReturnType<typeof setTimeout> | undefined;
let refreshing: Promise<void> | undefined;

/** Looks again at midnight UTC, when today's sticker goes and the next one is hidden. */
function schedule(): void {
  clearTimeout(timer);
  if (state.today && !state.today.live && Date.parse(state.today.endsAt) - Date.now() > LATE_MS) {
    timer = setTimeout(() => void refresh(), LATE_MS * (1 + Math.random() / 2));
    return;
  }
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
  const known = me.ok && me.data.day === today.data.day ? me.data : me.ok || me.status === 401 ? null : state.me;
  const mine = known && { ...known, claimed: known.claimed || peeledDays.has(known.day) };
  set({ status: 'ready', today: today.data, me: mine });
  // The server knows of finds this browser has forgotten, and which of today's was peeled somewhere else.
  const peeledToday = (find: Unpeeled) => mine?.claimed && find.sticker.day === mine.day;
  changeUnpeeled((finds) => finds.filter((find) => !peeledToday(find)));
  keepFinds(mine?.unpeeled ?? []);
  schedule();
}

/** Asks the server where things stand. */
export function refresh(): Promise<void> {
  refreshing ??= load().finally(() => (refreshing = undefined));
  return refreshing;
}

let started = false;

/** Today's sticker, kept up to date for as long as the page is open. */
export function useDaily(): DailyState {
  useEffect(() => {
    if (started) return;
    started = true;
    changeUnpeeled((finds) => finds);
    void refresh();
    // Found or peeled in another tab.
    window.addEventListener('storage', ({ key }) => {
      if (key === UNPEELED_KEY || key === null) set({ unpeeled: (readUnpeeled() ?? []).filter(isStillThere) });
    });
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
  const me = state.me ?? { day, hints: [], misses: [], foundWith: null, claimed: false, unpeeled: [] };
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

/**
 * A dig that never reached the server finds nothing, wherever it comes up. So
 * its start is sent up to three times, and gives up on each one sooner than
 * usual, to be through before the explorer surfaces if it can.
 */
const START_PAUSES = [700, 1500];
const START_TIMEOUT_MS = 5000;

/** 128 random bits. Not randomUUID, which is missing on a phone that opens a developer's machine by its address. */
const newRequestId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');

/** Tells the server that a dig has begun. Nothing on screen waits for this. */
export function reportDig(origin: LatLon): DigReport {
  // The id tells the server that a repeat is the same dig, even if the first one arrived and only its answer was lost.
  const body: DigRequest = { origin, requestId: newRequestId() };
  const dig = insist(() => api.post<DigResponse>('/api/digs', body, START_TIMEOUT_MS), START_PAUSES).then((answer) => answer?.digId ?? null);

  const step = async <T extends SurfaceResponse>(name: 'surface' | 'swim') => {
    const digId = await dig;
    if (!digId) return null;
    const answer = await insist(() => api.post<T>(`/api/digs/${digId}/${name}`), PAUSES);
    if (!answer) return null;
    if (answer.daily.status === 'found') keepFinds([{ digId, sticker: answer.daily.sticker }]);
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
 * not be taken just now. Whatever the server's reason, the find is kept until
 * its 48 hours are up: a mix-up about who is asking may well be put right.
 */
export async function peel({ digId }: Pick<Unpeeled, 'digId'>): Promise<boolean> {
  const answer = await api.post<ClaimResponse>('/api/daily/claim', { digId });
  if (!answer.ok) {
    // Out of step with the server, which may know better by now what this player has.
    if (answer.status === 404 || answer.status === 409) void refresh();
    return false;
  }
  const { sticker } = answer.data;
  keepSticker(sticker);
  if (sticker.day) peeledDays.add(sticker.day);
  changeUnpeeled((finds) => finds.filter((find) => find.digId !== digId));
  if (state.me && state.me.day === answer.data.sticker.day) set({ me: { ...state.me, claimed: true } });
  return true;
}

// ---------- Time left ----------

/** "5 h 12 min", for the countdown. */
export function timeLeft(endsAt: string, now = Date.now()): { hours: number; minutes: number } {
  const minutes = Math.max(0, Math.ceil((Date.parse(endsAt) - now) / 60_000));
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}
