import { useSyncExternalStore } from 'react';
import type {
  LinkResponse,
  PassportImport,
  PassportResponse,
  PassportSticker,
  Player,
  PlayerExport,
  Stamp,
} from '../../shared/contracts';
import { isCollectible, onThePages, restingSpot, STICKER_BOUNDS } from '../../shared/passport';
import { api, type ApiResult } from './api';

/**
 * The passport: every sticker the explorer has peeled off, where each one has
 * been stuck, and a visa for each country and sea they surfaced in.
 *
 * The server keeps the real one. This keeps a copy in `localStorage`, so the
 * passport opens at once and works with no connection. Anything done in the
 * meantime is remembered and sent later. A sticker in the copy is never thrown
 * away just because the server did not mention it.
 */
export { STICKER_BOUNDS };
export type { PassportSticker };

const KEY = 'idig:passport:v2';
/** The hackathon app's passport: a plain list of stickers. Read once, when there is no newer copy, and then left alone. */
const OLD_KEY = 'idig:passport:v1';

export interface PassportCopy {
  /** Null until something has been collected or dug. */
  player: Player | null;
  stickers: readonly PassportSticker[];
  /** Newest first. More can be fetched while nextStamps is set. */
  stamps: readonly Stamp[];
  stampCount: number;
  nextStamps: string | null;
  /** Ids of permanent stickers the server has not confirmed yet. */
  unsent: readonly string[];
  /** Ids of stickers whose new place the server has not confirmed yet. */
  moved: readonly string[];
  /** The server no longer has this passport. The copy is kept until the player decides what to do. */
  lost: boolean;
  /** The last attempt to reach the server failed, so this may be out of date. Not stored. */
  behind: boolean;
}

const EMPTY: PassportCopy = {
  player: null,
  stickers: [],
  stamps: [],
  stampCount: 0,
  nextStamps: null,
  unsent: [],
  moved: [],
  lost: false,
  behind: false,
};

type Loose = Record<string, unknown>;
const isObject = (value: unknown): value is Loose => typeof value === 'object' && value !== null;
const isPlaced = (s: unknown): s is Loose & Pick<PassportSticker, 'id' | 'image' | 'place' | 'x' | 'y' | 'tilt'> =>
  isObject(s) &&
  [s.id, s.image, s.place].every((text) => typeof text === 'string') &&
  [s.x, s.y, s.tilt].every(Number.isFinite);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const texts = (value: unknown) => list(value).filter((text): text is string => typeof text === 'string');

function parse(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

function read(): PassportCopy {
  const saved = parse(KEY);
  if (isObject(saved)) {
    const stamps = list(saved.stamps).filter((s): s is Stamp => isObject(s) && typeof s.id === 'string');
    // Stamps were once for towns. Those are dropped, and the server has them by country.
    const current = stamps.length === list(saved.stamps).length;
    return {
      ...EMPTY,
      player: isObject(saved.player) ? (saved.player as unknown as Player) : null,
      stickers: list(saved.stickers).filter(isPlaced) as unknown as PassportSticker[],
      stamps,
      stampCount: current ? Math.max(stamps.length, Number(saved.stampCount) || 0) : 0,
      nextStamps: current && typeof saved.nextStamps === 'string' ? saved.nextStamps : null,
      unsent: texts(saved.unsent),
      moved: texts(saved.moved),
      lost: saved.lost === true,
    };
  }
  const foundAt = new Date().toISOString();
  const old = list(parse(OLD_KEY))
    .filter(isPlaced)
    .filter((sticker) => isCollectible(sticker.id))
    .map(({ id, image, place, x, y, tilt }): PassportSticker => ({ id, image, place, x, y, tilt, kind: 'collectible', foundAt }));
  return { ...EMPTY, stickers: old, unsent: old.map((sticker) => sticker.id) };
}

let state = read();
/** Counts stickers added here, to tell whether one arrived while an answer was on its way. */
let added = 0;
const listeners = new Set<() => void>();

function set(change: Partial<PassportCopy>): void {
  state = { ...state, ...change };
  const { behind: _, ...lasting } = state;
  try {
    localStorage.setItem(KEY, JSON.stringify(lasting));
  } catch {
    // Storage is full or blocked: the passport still works, and the server still has it.
  }
  listeners.forEach((listener) => listener());
}

/* ---------- Talking to the server ---------- */

/** Takes in what the server has, without losing anything it does not. */
function adopt(answer: PassportResponse): void {
  const theirs = new Set(answer.stickers.map((sticker) => sticker.id));
  const missing = state.stickers.filter((sticker) => !theirs.has(sticker.id) && !state.unsent.includes(sticker.id));
  // A passport only ever grows. If this one has less than we have seen, it is a different one.
  const differs =
    state.lost ||
    missing.some((sticker) => !isCollectible(sticker.id)) ||
    (state.player !== null && (answer.player.since > state.player.since || answer.stampCount < state.stampCount));
  const lost = differs && (missing.length > 0 || answer.stampCount < state.stampCount);

  const here = new Map(state.stickers.map((sticker) => [sticker.id, sticker]));
  const kept = state.stickers.filter((sticker) => !theirs.has(sticker.id));
  const seen = new Set(answer.stamps.map((stamp) => stamp.id));
  const stamps = lost ? [...answer.stamps, ...state.stamps.filter((stamp) => !seen.has(stamp.id))] : answer.stamps;
  // A permanent sticker can always be sent again, so a missing one mends itself.
  const resend = lost ? [] : missing.map((sticker) => sticker.id);
  set({
    player: answer.player,
    stickers: [
      ...answer.stickers.map((sticker) => {
        const mine = state.moved.includes(sticker.id) ? here.get(sticker.id) : undefined;
        return mine ? { ...sticker, x: mine.x, y: mine.y } : sticker;
      }),
      ...kept,
    ],
    stamps,
    stampCount: lost ? Math.max(stamps.length, answer.stampCount) : answer.stampCount,
    nextStamps: lost ? null : answer.nextStamps,
    unsent: [...state.unsent, ...resend],
    lost,
    behind: false,
  });
  if (resend.length > 0) void sync();
}

/** Whether the server gave a proper answer, even if it was no. Otherwise nobody knows what it did, and it is worth trying again later. */
export const answered = (answer: ApiResult<unknown>): boolean =>
  answer.ok || (answer.status >= 400 && answer.status < 500 && answer.status !== 429);

/** Sends what was done here. False if the server could not be reached. */
async function send(): Promise<boolean> {
  const sending = state.stickers.filter((sticker) => state.unsent.includes(sticker.id)).slice(0, 100);
  if (sending.length > 0) {
    const body: PassportImport = { version: 1, stickers: sending.map(({ id, x, y, tilt }) => ({ id, x, y, tilt })) };
    const before = added;
    const answer = await api.post<PassportResponse>('/api/passport/import', body);
    if (!answer.ok) return answered(answer);
    // A sticker the server doesn't know yet, as after it was set back to an older version, stays here and is sent again another time.
    const taken = new Set(answer.data.stickers.map((sticker) => sticker.id));
    set({ unsent: state.unsent.filter((id) => !taken.has(id)) });
    // A sticker added since then is not in this answer. Ask again rather than take it for missing.
    if (added === before) adopt(answer.data);
    else wanted.fetch = true;
  }
  for (const id of state.moved) {
    const sticker = state.stickers.find((each) => each.id === id);
    if (sticker) {
      const answer = await api.patch(`/api/passport/stickers/${encodeURIComponent(id)}`, { x: sticker.x, y: sticker.y });
      // Told no: the server's passport doesn't have that sticker, so there is nothing to move.
      if (!answered(answer)) return false;
    }
    // Moved again in the meantime? Then it stays on the list for the next round.
    const now = state.stickers.find((each) => each.id === id);
    if (now?.x === sticker?.x && now?.y === sticker?.y) set({ moved: state.moved.filter((each) => each !== id) });
    else wanted.send = true;
  }
  return true;
}

/** Fetches the passport. False if the server could not be reached. */
async function fetchPassport(): Promise<boolean> {
  if (!state.player) {
    // Perhaps there is no passport yet. This asks without an error in the console, and never makes one.
    const answer = await api.get<{ player: Player | null }>('/api/player');
    if (!answer.ok || !answer.data.player) return answer.ok;
  }
  const before = added;
  const answer = await api.get<PassportResponse>('/api/passport');
  if (answer.ok) {
    if (added === before) adopt(answer.data);
    else wanted.fetch = true;
  } else if (answer.status === 401) {
    set({ player: null, lost: state.lost || state.stickers.length > state.unsent.length || state.stampCount > 0 });
  } else {
    return false;
  }
  return true;
}

const RETRY_MS = 30_000;
/** Coming back to the tab asks again only after this long. */
const FRESH_MS = 60_000;
const wanted = { send: false, fetch: false };
let running: Promise<void> | null = null;
let retry: ReturnType<typeof setTimeout> | undefined;
let lastFetch = 0;

/** Sends and fetches one at a time, so an old answer can never undo a newer change. */
function sync(fetchToo = false): Promise<void> {
  wanted.send = true;
  wanted.fetch ||= fetchToo;
  running ??= (async () => {
    clearTimeout(retry);
    let reached = true;
    // Normally once. A few more rounds if something changed on the way, but never for ever.
    for (let round = 0; reached && round < 4 && (wanted.send || wanted.fetch); round++) {
      if (wanted.send) {
        wanted.send = false;
        reached = await send();
      }
      if (reached && wanted.fetch) {
        wanted.fetch = false;
        reached = await fetchPassport();
        if (reached) lastFetch = Date.now();
      }
    }
    if (state.behind === reached) set({ behind: !reached });
    if (!reached && (state.unsent.length > 0 || state.moved.length > 0)) retry = setTimeout(() => void sync(true), RETRY_MS);
    running = null;
  })();
  return running;
}

/** Brings the copy up to date. Called when the passport is opened. */
export const refreshPassport = (): Promise<void> => sync(true);

let started = false;
/** The first time anything looks at the passport: catch up, and keep up with the connection and other tabs. */
function start(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  window.addEventListener('online', () => void sync(true));
  window.addEventListener('storage', (event) => {
    if (event.key !== KEY || event.newValue === null) return;
    state = { ...read(), behind: state.behind };
    listeners.forEach((listener) => listener());
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastFetch > FRESH_MS) void sync(true);
  });
  void sync(true);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  start();
  return () => listeners.delete(listener);
}

/* ---------- For the rest of the app ---------- */

/** The stickers in the passport, kept up to date. */
export function usePassport(): readonly PassportSticker[] {
  return useSyncExternalStore(subscribe, () => state.stickers);
}

/** Everything in the passport, kept up to date. */
export function usePassportCopy(): PassportCopy {
  return useSyncExternalStore(subscribe, () => state);
}

/** Adds a permanent sticker, such as Madison's. One already held is left alone. */
export function collectSticker(found: Pick<PassportSticker, 'id' | 'image' | 'place'>): void {
  if (state.stickers.some((sticker) => sticker.id === found.id)) return;
  added += 1;
  const { id, image, place } = found;
  const sticker: PassportSticker = {
    id,
    image,
    place,
    ...restingSpot(state.stickers.length),
    kind: 'collectible',
    foundAt: new Date().toISOString(),
  };
  set({ stickers: [...state.stickers, sticker], unsent: [...state.unsent, id] });
  void sync();
}

/** Shows a sticker the server has just put in the passport, such as the day's after a claim. One already held stays where it is. */
export function keepSticker(sticker: PassportSticker): void {
  if (state.stickers.some((each) => each.id === sticker.id)) return;
  added += 1;
  set({ stickers: [...state.stickers, sticker] });
}

/** Sticks a sticker down somewhere else on the two pages. Call it when the sticker is let go, not while it is carried. */
export function moveSticker(id: string, x: number, y: number): void {
  const to = onThePages(x, y);
  set({
    stickers: state.stickers.map((sticker) => (sticker.id === id ? { ...sticker, ...to } : sticker)),
    moved: state.moved.includes(id) ? state.moved : [...state.moved, id],
  });
  // Arrow keys move a sticker in small steps: wait for the last of them.
  clearTimeout(settle);
  settle = setTimeout(() => void sync(), 600);
}
let settle: ReturnType<typeof setTimeout> | undefined;

/** Fetches the next page of stamps, if there is one. */
export async function loadMoreStamps(): Promise<void> {
  await running;
  const cursor = state.nextStamps;
  if (!cursor || loading === cursor) return;
  loading = cursor;
  const answer = await api.get<PassportResponse>(`/api/passport?stamps=${encodeURIComponent(cursor)}`);
  loading = null;
  if (state.nextStamps !== cursor) return;
  if (answer.ok) set({ stamps: [...state.stamps, ...answer.data.stamps], nextStamps: answer.data.nextStamps, behind: false });
  else set({ behind: true });
}
let loading: string | null = null;

/* ---------- Keeping it safe ---------- */

/** Makes a passport key. It is shown once and never stored in the browser. */
export async function makePassportKey(): Promise<ApiResult<{ key: string }>> {
  // Stickers collected offline may not have a passport on the server yet.
  await sync();
  const answer = await api.post<{ key: string }>('/api/player/key');
  if (answer.ok && state.player) set({ player: { ...state.player, hasKey: true } });
  return answer;
}

/** Opens the passport a key belongs to, and joins this device's own to it for good. */
export async function openWithKey(key: string): Promise<ApiResult<LinkResponse>> {
  await sync();
  const answer = await api.post<LinkResponse>('/api/player/link', { key });
  if (answer.ok) {
    // What was counted before belonged to another passport; stickers it does not have would show up as missing.
    set({ player: answer.data.player, stampCount: 0, stamps: [], nextStamps: null, lost: false });
    await sync(true);
  }
  return answer;
}

/** The whole passport, for the player to keep as a file. */
export async function exportPassport(): Promise<ApiResult<PlayerExport>> {
  await sync();
  return api.get<PlayerExport>('/api/player/export', 20_000);
}

/** Deletes the passport from the server, and then every trace of it here. True once it is gone. */
export async function deletePassport(): Promise<boolean> {
  // Let anything on its way arrive first, so it cannot bring the passport back.
  clearTimeout(settle);
  await running;
  const answer = await api.delete('/api/player', { confirm: true });
  if (!answer.ok) return false;
  added += 1;
  set(EMPTY);
  try {
    localStorage.removeItem(OLD_KEY);
  } catch {
    // Storage is blocked, so there was nothing there.
  }
  return true;
}

/** After a passport was lost: forgets the copy and begins again with whatever the server has. */
export function startNewPassport(): void {
  added += 1;
  set(EMPTY);
  void sync(true);
}
