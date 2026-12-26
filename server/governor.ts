import { DurableObject } from 'cloudflare:workers';
import { limits as allowance } from '../config/limits.js';
import type { Env } from '../worker/env.js';

/**
 * The one queue for every call to Wikimedia. Their limits count us as a single
 * client, however many Cloudflare locations we answer from, so there is exactly
 * one of these in the world. It only hands out turns; the calls themselves are
 * made by whoever asked (server/upstream.ts).
 *
 * It sleeps, and costs nothing, whenever nobody is waiting: it holds no timer
 * and no open connection between calls. Forgetting its memory then is harmless,
 * because a full allowance has built up again long before it falls asleep. Only
 * a "come back later" from Wikimedia has to survive that, so it is stored.
 */

const PER_MS = allowance.wikimediaPerMinute / 60_000;
/** A short burst is allowed, so a single visitor is not made to wait. */
const BURST = 10;
/** Wikimedia asks for at most three calls at a time. */
const MAX_IN_FLIGHT = 3;
/** When told to slow down without being told for how long: their own advice, doubled each time. */
const FIRST_PAUSE_MS = 5_000;
const LONGEST_GUESS_MS = 5 * 60_000;
/** The pause is stored, so one absurd Retry-After must not be able to stop us for days. */
const LONGEST_PAUSE_MS = 60 * 60_000;
/** A caller that vanished without handing its turn back loses it after this. */
const LEASE_GRACE_MS = 1_000;
/** Counts are written down this often, not on every call. */
const TALLY_EVERY = 10;

interface Waiter {
  deadline: number;
  settle(turn: number | null): void;
}

/** What came of a call. */
export type Outcome =
  | { kind: 'answered' }
  | { kind: 'failed' }
  /** 429 or 503. pauseMs is their Retry-After, when they sent one. */
  | { kind: 'refused'; pauseMs?: number };

export interface Tally {
  day: string;
  calls: number;
  refused: number;
  failed: number;
}

export interface GovernorStatus {
  today: Tally;
  inFlight: number;
  waiting: number;
  /** When calls start again, or null when nothing is paused. */
  pausedUntil: string | null;
}

const today = () => new Date().toISOString().slice(0, 10);
const emptyTally = (): Tally => ({ day: today(), calls: 0, refused: 0, failed: 0 });

export class Governor extends DurableObject<Env> {
  #tokens = BURST;
  #filledAt = Date.now();
  /** Turns in use, and when each is taken back if nobody returns it. */
  #turns = new Map<number, number>();
  /** Starts anywhere, so a turn from before a restart is never mistaken for a new one. */
  #lastTurn = Math.floor(Math.random() * 2 ** 40);
  #waiting: Waiter[] = [];
  #timer: ReturnType<typeof setTimeout> | undefined;
  #pausedUntil: number;
  #refusalsInARow = 0;
  #tally: Tally;
  #untold = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.#pausedUntil = ctx.storage.kv.get<number>('pausedUntil') ?? 0;
    this.#tally = ctx.storage.kv.get<Tally>('tally') ?? emptyTally();
  }

  /** Waits for a turn, first come first served. Null means there will not be one within `patienceMs`. */
  acquire(patienceMs: number): Promise<number | null> {
    const now = Date.now();
    this.#refill(now);
    const ahead = this.#waiting.length + 1 - this.#tokens;
    const soonest = Math.max(this.#pausedUntil - now, ahead / PER_MS);
    // Refusing at once is kinder than making a visitor wait for nothing.
    if (soonest > patienceMs) return Promise.resolve(null);
    return new Promise((settle) => {
      this.#waiting.push({ deadline: now + patienceMs, settle });
      this.#serve();
    });
  }

  /** Hands a turn back, and says how the call went. */
  release(turn: number, outcome: Outcome): void {
    this.#turns.delete(turn);
    if (outcome.kind === 'refused') this.#pause(outcome.pauseMs);
    else if (outcome.kind === 'answered') this.#refusalsInARow = 0;
    this.#count(outcome.kind);
    this.#serve();
  }

  status(): GovernorStatus {
    const now = Date.now();
    return {
      today: this.#tally.day === today() ? { ...this.#tally } : emptyTally(),
      inFlight: this.#turns.size,
      waiting: this.#waiting.length,
      pausedUntil: this.#pausedUntil > now ? new Date(this.#pausedUntil).toISOString() : null,
    };
  }

  #refill(now: number): void {
    this.#tokens = Math.min(BURST, this.#tokens + (now - this.#filledAt) * PER_MS);
    this.#filledAt = now;
  }

  /** Gives out every turn that is due, then sets one alarm for the next moment something can change. */
  #serve(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    const now = Date.now();
    this.#refill(now);
    for (const [turn, until] of this.#turns) if (until <= now) this.#turns.delete(turn);

    this.#waiting = this.#waiting.filter((waiter) => {
      if (waiter.deadline > now) return true;
      waiter.settle(null);
      return false;
    });
    // The tiny allowance is for rounding: a token that is due must not be a millionth short.
    while (this.#waiting.length > 0 && now >= this.#pausedUntil && this.#tokens > 0.999 && this.#turns.size < MAX_IN_FLIGHT) {
      const next = this.#waiting.shift()!;
      this.#tokens = Math.max(0, this.#tokens - 1);
      const turn = ++this.#lastTurn;
      this.#turns.set(turn, next.deadline + LEASE_GRACE_MS);
      next.settle(turn);
    }
    if (this.#waiting.length === 0) return;

    const free = this.#turns.size < MAX_IN_FLIGHT ? now : Math.min(...this.#turns.values());
    const due = Math.max(this.#pausedUntil, now + Math.max(0, 1 - this.#tokens) / PER_MS, free);
    const firstToGiveUp = Math.min(...this.#waiting.map((waiter) => waiter.deadline));
    this.#timer = setTimeout(() => this.#serve(), Math.max(1, Math.ceil(Math.min(due, firstToGiveUp) - now)));
  }

  #pause(askedMs: number | undefined): void {
    const guess = Math.min(LONGEST_GUESS_MS, FIRST_PAUSE_MS * 2 ** this.#refusalsInARow);
    this.#refusalsInARow += 1;
    this.#pausedUntil = Math.max(this.#pausedUntil, Date.now() + Math.min(LONGEST_PAUSE_MS, askedMs ?? guess));
    this.ctx.storage.kv.put('pausedUntil', this.#pausedUntil);
  }

  #count(kind: Outcome['kind']): void {
    if (this.#tally.day !== today()) this.#tally = emptyTally();
    this.#tally.calls += 1;
    if (kind !== 'answered') this.#tally[kind] += 1;
    if (kind === 'refused' || ++this.#untold >= TALLY_EVERY) {
      this.ctx.storage.kv.put('tally', this.#tally);
      this.#untold = 0;
    }
  }
}
