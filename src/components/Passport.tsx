import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { t, type MessageKey } from '../i18n';
import { refreshPassport, startNewPassport, usePassportCopy } from '../lib/passport';
import { useMediaQuery } from '../lib/useMediaQuery';
import { RecordPage, STAMPS_PER_PAGE, VisaPage } from './PassportPages';
import { KeepingPage, KeyPage } from './PassportSafekeeping';
import { InkFilter } from './PassportStamp';
import PassportStickers from './PassportStickers';

interface Props {
  onClose: () => void;
}

type Page = { kind: 'record' } | { kind: 'visas'; page: number } | { kind: 'key' } | { kind: 'keeping' };
type Section = 'stickers' | 'travels' | 'safe';
/** What the passport shows when it lies open: the two sticker pages, or a left and a right page. On a phone, one page. */
interface Opening {
  section: Section;
  pages: Page[] | null;
}

const TABS: readonly { section: Section; label: MessageKey }[] = [
  { section: 'stickers', label: 'passport.tab.stickers' },
  { section: 'travels', label: 'passport.tab.travels' },
  { section: 'safe', label: 'passport.tab.safe' },
];

/** Binds the pages into the book, in order. */
function bind(stampCount: number, compact: boolean): Opening[] {
  let visas = Math.max(1, Math.ceil(stampCount / STAMPS_PER_PAGE));
  // The record page faces the first visas, so an odd number of visa pages leaves no page without a partner.
  if (!compact && visas % 2 === 0) visas += 1;
  const travels: Page[] = [{ kind: 'record' }, ...Array.from({ length: visas }, (_, page): Page => ({ kind: 'visas', page }))];
  const safe: Page[] = [{ kind: 'key' }, { kind: 'keeping' }];
  const open = (section: Section, pages: Page[]): Opening[] => {
    const openings: Opening[] = [];
    for (let i = 0; i < pages.length; i += compact ? 1 : 2) openings.push({ section, pages: pages.slice(i, i + (compact ? 1 : 2)) });
    return openings;
  };
  return [{ section: 'stickers', pages: null }, ...open('travels', travels), ...open('safe', safe)];
}

/** The whole turn, a little over passport-turn in passport.css, in case the end of the animation is never reported. */
const TURN_MS = 900;

/**
 * The open passport, laid over the globe view. The first two pages hold the
 * stickers; the pages after them hold the explorer's record, an ink stamp for
 * every place surfaced, and what is needed to keep the passport safe.
 */
export default function Passport({ onClose }: Props) {
  const copy = usePassportCopy();
  const compact = useMediaQuery('(max-width: 820px)');
  const still = useMediaQuery('(prefers-reduced-motion: reduce)');
  const [at, setAt] = useState(0);
  const [turning, setTurning] = useState<{ from: number; id: number } | null>(null);
  const [freshKey, setFreshKey] = useState<string | null>(null);
  const dialog = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  const openings = bind(copy.stampCount, compact);
  const now = Math.min(at, openings.length - 1);

  const turnTo = useCallback(
    (to: number) => {
      const next = Math.max(0, Math.min(openings.length - 1, to));
      if (next === now) return;
      setTurning(still ? null : (last) => ({ from: now, id: (last?.id ?? 0) + 1 }));
      setAt(next);
    },
    [now, openings.length, still],
  );
  useEffect(() => {
    if (!turning) return;
    const landed = setTimeout(() => setTurning(null), TURN_MS);
    return () => clearTimeout(landed);
  }, [turning]);

  useEffect(() => void refreshPassport(), []);

  // The keyboard starts on Close and goes back to where it was afterwards.
  useEffect(() => {
    const before = document.activeElement;
    closeButton.current?.focus();
    return () => {
      if (before instanceof HTMLElement) before.focus();
    };
  }, []);

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      // If what had the focus is gone, Tab must still not wander off to the page behind.
      if (event.key === 'Tab' && !dialog.current?.contains(document.activeElement)) {
        event.preventDefault();
        closeButton.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'PageDown' || event.key === 'PageUp') {
      event.preventDefault();
      turnTo(now + (event.key === 'PageDown' ? 1 : -1));
    }
    if (event.key !== 'Tab') return;
    // Tab goes round inside the passport, not out to the page behind it.
    const stops = [...(dialog.current?.querySelectorAll<HTMLElement>('button, input, a[href]') ?? [])].filter(
      (stop) => !stop.closest('[inert]') && !stop.matches(':disabled'),
    );
    const edge = event.shiftKey ? stops[0] : stops.at(-1);
    if (document.activeElement !== edge) return;
    event.preventDefault();
    (event.shiftKey ? stops.at(-1) : stops[0])?.focus();
  };

  const draw = (index: number, live: boolean): ReactNode => {
    const opening = openings[Math.min(index, openings.length - 1)];
    if (!opening.pages) return <PassportStickers stickers={copy.stickers} compact={compact} />;
    return (
      <div className="passport__spread">
        {opening.pages.map((page, i) => (
          <div key={i} className={i === 1 ? 'passport__page passport__page--right' : 'passport__page'} data-page={page.kind} tabIndex={-1}>
            {page.kind === 'record' && <RecordPage copy={copy} />}
            {page.kind === 'visas' && <VisaPage copy={copy} page={page.page} live={live} />}
            {page.kind === 'key' && <KeyPage copy={copy} fresh={freshKey} onFresh={setFreshKey} />}
            {page.kind === 'keeping' && <KeepingPage copy={copy} />}
          </div>
        ))}
      </div>
    );
  };

  const section = openings[now].section;
  const inSection = openings.filter((opening) => opening.section === section);
  const name = t(TABS.find((tab) => tab.section === section)!.label);
  const where =
    inSection.length === 1
      ? name
      : t('passport.where', { section: name, n: inSection.indexOf(openings[now]) + 1, count: inSection.length });

  return (
    <div className="passport-veil" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <section
        ref={dialog}
        className={compact ? 'passport-desk passport-desk--compact' : 'passport-desk'}
        role="dialog"
        aria-modal="true"
        aria-label={t('passport.dialog')}
        onKeyDown={onKeyDown}
      >
        {copy.lost && <LostSlip onKey={() => turnTo(openings.findIndex((opening) => opening.section === 'safe'))} />}

        <nav className="passport__tabs" aria-label={t('passport.sections')}>
          {TABS.map((tab) => (
            <button
              key={tab.section}
              type="button"
              className={`passport__tab passport__tab--${tab.section}`}
              aria-current={tab.section === section ? 'page' : undefined}
              onClick={() => turnTo(openings.findIndex((opening) => opening.section === tab.section))}
            >
              {t(tab.label)}
            </button>
          ))}
        </nav>

        <div className="passport">
          <InkFilter />
          <div className="passport__pages">
            {draw(now, true)}
          </div>
          {turning && <Turn key={turning.id} from={turning.from} to={now} compact={compact} draw={draw} onDone={() => setTurning(null)} />}
          <button ref={closeButton} type="button" className="btn btn--small passport__close" onClick={onClose}>
            {t('common.close')}
          </button>
        </div>

        <div className="passport__foot">
          <button type="button" className="btn btn--small" aria-disabled={now === 0} onClick={() => turnTo(now - 1)}>
            <span aria-hidden="true">◀ </span>
            {t('passport.back')}
          </button>
          <p role="status">{where}</p>
          <button type="button" className="btn btn--small" aria-disabled={now === openings.length - 1} onClick={() => turnTo(now + 1)}>
            {t('passport.forward')}
            <span aria-hidden="true"> ▶</span>
          </button>
        </div>
        {copy.behind && !copy.lost && <p className="passport__behind">{t('passport.behind')}</p>}
      </section>
    </div>
  );
}

/**
 * A page on its way over. The new pages already lie underneath: this covers one
 * side of them with the old page, and swings a leaf across with the old page on
 * its one face and the new page on the other. On a phone the single page swings
 * away, or back in.
 */
function Turn({ from, to, compact, draw, onDone }: {
  from: number;
  to: number;
  compact: boolean;
  draw: (index: number, live: boolean) => ReactNode;
  onDone: () => void;
}) {
  const forward = to > from;
  const half = (index: number, side: 'left' | 'right' | 'whole') => (
    <div className={`passport__half passport__half--${side}`}>{draw(index, false)}</div>
  );
  return (
    <div className="passport__turn" inert aria-hidden="true">
      {compact ? !forward && half(from, 'whole') : half(from, forward ? 'left' : 'right')}
      <div
        className={`passport__leaf passport__leaf--${forward ? 'over' : 'back'}`}
        // The pages inside may have animations of their own.
        onAnimationEnd={(event) => event.target === event.currentTarget && onDone()}
      >
        {compact ? (
          <div className="passport__face">{half(forward ? from : to, 'whole')}</div>
        ) : (
          <>
            <div className="passport__face">{half(forward ? from : to, 'right')}</div>
            <div className="passport__face passport__face--under">{half(forward ? to : from, 'left')}</div>
          </>
        )}
      </div>
    </div>
  );
}

/** A slip of paper laid on the passport when the server no longer has it. */
function LostSlip({ onKey }: { onKey: () => void }) {
  const [sure, setSure] = useState(false);
  return (
    <div className="passport__slip" role="alert">
      <p>{t(sure ? 'passport.lost.new.sure' : 'passport.lost')}</p>
      <p className="passport__actions">
        <button type="button" className="btn btn--small" onClick={sure ? () => setSure(false) : onKey}>
          {t(sure ? 'passport.lost.new.no' : 'passport.lost.key')}
        </button>
        <button type="button" className={sure ? 'btn btn--small btn--primary' : 'btn btn--small'} onClick={sure ? startNewPassport : () => setSure(true)}>
          {t('passport.lost.new')}
        </button>
      </p>
    </div>
  );
}

