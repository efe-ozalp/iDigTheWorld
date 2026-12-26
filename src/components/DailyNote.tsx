import { useEffect, useRef, useState } from 'react';
import type { Hint, HintLevel, MyDailyResponse } from '../../shared/contracts';
import { t } from '../i18n';
import { openHint, timeLeft, useDaily, type DailyState } from '../lib/daily';
import { formatCoords } from '../lib/geo';
import DailySticker from './DailySticker';

const LIST = new Intl.ListFormat('en');

/** "6:00 PM", in the player's own time zone and habits. */
const clockAt = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

function spokenTimeLeft(endsAt: string): string {
  const { hours, minutes } = timeLeft(endsAt);
  if (hours > 0) return t('daily.hours', { hours, minutes });
  return minutes > 1 ? t('daily.minutes', { minutes }) : t('daily.lastMinute');
}

/** Redraws a countdown as it runs down. */
function useTicking(): void {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 10_000);
    return () => clearInterval(timer);
  }, []);
}

/** Stamped on the telegram: the day, in an old postmark. */
function Postmark({ day }: { day: string }) {
  const date = new Date(`${day}T12:00:00Z`);
  const part = (options: Intl.DateTimeFormatOptions) => date.toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' }).toUpperCase();
  return (
    <svg className="telegram__postmark" viewBox="0 0 132 74" aria-hidden="true">
      <g fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="37" cy="37" r="33" />
        <circle cx="37" cy="37" r="23" strokeWidth="1.4" />
        {[16, 26, 36, 46, 56].map((y) => (
          <path key={y} d={`M${72 - Math.abs(37 - y) * 0.2} ${y}q9 -6 18 0t18 0t18 0`} />
        ))}
      </g>
      <g fill="currentColor" textAnchor="middle" fontWeight="700">
        <text x="37" y="36" fontSize="14">
          {part({ day: 'numeric' })}
        </text>
        <text x="37" y="49" fontSize="11">
          {part({ month: 'short' })}
        </text>
      </g>
    </svg>
  );
}

const HINTS: { level: HintLevel; needs: HintLevel | null; title: string }[] = [
  { level: 1, needs: null, title: t('daily.hint1') },
  { level: 2, needs: 1, title: t('daily.hint2') },
  { level: 3, needs: 2, title: t('daily.hint3') },
  { level: 4, needs: 1, title: t('daily.hint4') },
];

function Hints({ opened }: { opened: readonly Hint[] }) {
  const [opening, setOpening] = useState<HintLevel | null>(null);
  /** The giveaway asks once more before it is opened. */
  const [asking, setAsking] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const has = (level: HintLevel | null) => level === null || opened.some((hint) => hint.level === level);

  const open = async (level: HintLevel) => {
    setAsking(false);
    setTrouble(null);
    setOpening(level);
    const failed = await openHint(level);
    setOpening(null);
    if (failed) setTrouble(t(failed === 'busy' ? 'daily.hintBusy' : 'daily.hintFailed'));
  };

  return (
    <section className="telegram__part">
      <h3 className="telegram__heading">
        {t('daily.hints')} <small>{t('daily.hintsNote')}</small>
      </h3>
      <ol className="hints" aria-live="polite">
        {HINTS.map(({ level, needs, title }) => {
          const hint = opened.find((one) => one.level === level);
          return (
            <li key={level} className={hint ? 'hints__item is-open' : 'hints__item'}>
              <span className="hints__number">{level}</span>
              <div className="hints__body">
                <p className="hints__title">{title}</p>
                {hint ? (
                  <p className="hints__text">{hint.text}</p>
                ) : !has(needs) ? (
                  <p className="hints__sealed">{t('daily.sealed', { number: needs! })}</p>
                ) : level === 3 && asking ? (
                  <div className="hints__ask">
                    <p>{t('daily.giveawayAsk')}</p>
                    <button type="button" className="btn btn--small" onClick={() => void open(level)}>
                      {t('daily.giveawayYes')}
                    </button>
                    <button type="button" className="btn btn--small" autoFocus onClick={() => setAsking(false)}>
                      {t('daily.giveawayNo')}
                    </button>
                  </div>
                ) : null}
              </div>
              {!hint && has(needs) && !(level === 3 && asking) && (
                <button
                  type="button"
                  className="btn btn--small hints__open"
                  disabled={opening !== null}
                  aria-label={t('daily.openLabel', { hint: title })}
                  onClick={() => (level === 3 ? setAsking(true) : void open(level))}
                >
                  {opening === level ? t('daily.opening') : t('daily.open')}
                </button>
              )}
            </li>
          );
        })}
      </ol>
      {trouble && (
        <p className="telegram__trouble" role="alert">
          {trouble}
        </p>
      )}
    </section>
  );
}

const SHOWN_MISSES = 5;

function Misses({ misses }: { misses: MyDailyResponse['misses'] }) {
  if (misses.length === 0) return null;
  return (
    <section className="telegram__part">
      <h3 className="telegram__heading">{t('daily.misses')}</h3>
      <ul className="misses">
        {misses.slice(0, SHOWN_MISSES).map(({ surfacedAt, distanceKm }, i) => (
          <li key={misses.length - i}>
            <span>{formatCoords(surfacedAt, 1)}</span>
            <strong>{t('daily.missAway', { km: distanceKm.toLocaleString('en-US') })}</strong>
          </li>
        ))}
      </ul>
      {misses.length > SHOWN_MISSES && <p className="misses__more">{t('daily.missesMore', { count: misses.length - SHOWN_MISSES })}</p>}
    </section>
  );
}

/** What the telegram says, from the top down. */
function News({ status, today, me, unpeeled }: DailyState) {
  useTicking();
  if (status === 'loading') return <p className="telegram__lede">{t('daily.loading')}</p>;

  const waiting = unpeeled.length > 0 && (
    <section className="telegram__found">
      <h3 className="telegram__headline">{t('daily.foundTitle')}</h3>
      <p>
        {unpeeled.length === 1
          ? t('daily.foundWaiting', { place: unpeeled[0].sticker.place })
          : t('daily.foundWaitingMany', { places: LIST.format(unpeeled.map(({ sticker }) => sticker.place)) })}
      </p>
    </section>
  );
  if (!today) {
    return (
      <>
        {waiting}
        <p className="telegram__lede">{t('daily.down')}</p>
      </>
    );
  }

  const clock = clockAt(today.endsAt);
  // Found today, peeled or not: the hunt is over until midnight.
  const over = me?.claimed || unpeeled.some(({ sticker }) => sticker.day === today.day);
  return (
    <>
      {waiting}
      {me?.claimed && (
        <section className="telegram__found">
          <h3 className="telegram__headline">{t('daily.claimedTitle')}</h3>
          <p>{t('daily.claimedNext', { clock })}</p>
        </section>
      )}
      {!today.live && !me?.claimed && <p className="telegram__lede">{t('daily.none', { clock })}</p>}
      {today.live && !over && (
        <>
          <p className="telegram__lede">{t('daily.lede')}</p>
          <p className="telegram__time">
            <strong>{t('daily.left', { time: spokenTimeLeft(today.endsAt) })}</strong>
            <span>{t('daily.ends', { clock })}</span>
          </p>
          <Hints opened={me?.hints ?? []} />
        </>
      )}
      {today.live && !over && <Misses misses={me?.misses ?? []} />}
      {today.yesterday && (
        <p className="telegram__yesterday">
          {today.yesterday.country
            ? t('daily.yesterday', { place: [today.yesterday.place, today.yesterday.country].filter((name, i, all) => all.indexOf(name) === i).join(', ') })
            : t('daily.yesterdaySea', { place: today.yesterday.place.replace(/^the /i, '') })}
        </p>
      )}
    </>
  );
}

/** What the tag adds after its title: the time left, or how the hunt went. */
function tagNews({ status, today, me, unpeeled }: DailyState): { text: string; found: boolean } | null {
  if (unpeeled.length > 0) return { text: t('daily.tagPeel'), found: true };
  if (me?.claimed) return { text: t('daily.tagFound'), found: true };
  if (status !== 'ready' || !today) return null;
  return { text: today.live ? t('daily.tagLeft', { time: spokenTimeLeft(today.endsAt) }) : t('daily.tagNone'), found: false };
}

/**
 * "Today's sticker": a paper tag at the corner of the globe, and the field
 * telegram it opens. The telegram has the hints, the time left, today's misses
 * and yesterday's answer. It is not a dialog that takes over: the globe behind
 * it can still be turned while reading.
 */
export default function DailyNote({ disabled }: { disabled: boolean }) {
  const daily = useDaily();
  const [open, setOpen] = useState(false);
  const tag = useRef<HTMLButtonElement>(null);
  const note = useRef<HTMLElement>(null);
  useTicking();

  const shown = open && !disabled;
  useEffect(() => {
    if (!shown) return;
    note.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      tag.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shown]);

  const news = tagNews(daily);
  return (
    <>
      <button
        ref={tag}
        type="button"
        className="today"
        aria-expanded={shown}
        aria-controls="telegram"
        disabled={disabled}
        onClick={() => setOpen(!open)}
      >
        <strong>{t('daily.tag')}</strong>
        {news && <span className={news.found ? 'today__found' : 'today__left'}>{news.text}</span>}
      </button>
      {shown && (
        <section id="telegram" className="telegram" ref={note} tabIndex={-1} aria-label={t('daily.tag')}>
          <header className="telegram__head">
            <div>
              <h2 className="telegram__title">{t('daily.noteTitle')}</h2>
              <p className="telegram__to">{t('daily.noteTo')}</p>
            </div>
            {daily.today && <Postmark day={daily.today.day} />}
          </header>
          <News {...daily} />
          {/* Outside the news, and never swapped for something else, so that a peeled sticker finishes its flight. */}
          <WaitingStickers unpeeled={daily.unpeeled} />
          <button
            type="button"
            className="btn btn--small telegram__close"
            onClick={() => {
              setOpen(false);
              tag.current?.focus();
            }}
          >
            {t('common.close')}
          </button>
        </section>
      )}
    </>
  );
}

/** The stickers found earlier and left behind. Each goes on being shown while it is peeled. */
function WaitingStickers({ unpeeled }: Pick<DailyState, 'unpeeled'>) {
  const [shown, setShown] = useState(unpeeled);
  const more = unpeeled.filter((find) => !shown.some(({ digId }) => digId === find.digId));
  if (more.length > 0) setShown([...shown, ...more]);
  return shown.map((find) => <DailySticker key={find.digId} {...find} where="note" />);
}
