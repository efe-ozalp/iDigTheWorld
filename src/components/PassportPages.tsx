import { useEffect } from 'react';
import { t } from '../i18n';
import { loadMoreStamps, type PassportCopy } from '../lib/passport';
import Explorer from './Explorer';
import PassportStamp, { longDate } from './PassportStamp';

/** How many stamps fit on a visa page. */
export const STAMPS_PER_PAGE = 6;

/** One page of ink stamps, newest first. */
export function VisaPage({ copy, page, live }: { copy: PassportCopy; page: number; live: boolean }) {
  const from = page * STAMPS_PER_PAGE;
  const stamps = copy.stamps.slice(from, from + STAMPS_PER_PAGE);
  const expected = Math.min(STAMPS_PER_PAGE, Math.max(0, copy.stampCount - from));

  // Two pages ahead, so that turning the page rarely has to wait.
  const wanted = Math.min(copy.stampCount, from + 3 * STAMPS_PER_PAGE);
  const short = live && copy.stamps.length < wanted && copy.nextStamps !== null && !copy.behind;
  useEffect(() => {
    if (short) void loadMoreStamps();
  }, [short, copy.stamps.length]);

  return (
    <>
      <h2 className="passport__heading">{t('passport.visas')}</h2>
      {copy.stampCount === 0 && page === 0 ? (
        <div className="passport__invite">
          <svg viewBox="0 0 200 160" aria-hidden="true">
            <g fill="none" stroke="#b7ab8d" strokeWidth="2.5" strokeDasharray="7 6" strokeLinecap="round" transform="rotate(-7 100 80)">
              <circle cx="100" cy="80" r="70" />
              <circle cx="100" cy="80" r="58" strokeWidth="1.5" />
              <path d="M48 66h104M48 96h104" strokeWidth="1.5" />
            </g>
          </svg>
          <p className="passport__invite-title">{t('passport.visas.empty.title')}</p>
          <p>{t('passport.visas.empty.text')}</p>
        </div>
      ) : (
        <ol className="passport__stamps" start={from + 1}>
          {stamps.map((stamp) => (
            <li key={stamp.placeId}>
              <PassportStamp stamp={stamp} />
            </li>
          ))}
        </ol>
      )}
      {stamps.length < expected && (
        <p className="passport__note">{t(copy.behind ? 'passport.visas.behind' : 'passport.visas.loading')}</p>
      )}
    </>
  );
}

/** Who the passport belongs to, set out like the first page of a real one. */
export function RecordPage({ copy }: { copy: PassportCopy }) {
  const { player, stickers, stampCount } = copy;
  const lines: [string, string | number][] = [
    [t('passport.record.bearer'), t('passport.record.bearer.value')],
    [t('passport.record.issued'), player ? longDate(player.since) : t('passport.record.issued.never')],
    [t('passport.record.digs'), player?.digs ?? 0],
    [t('passport.record.places'), stampCount],
    [t('passport.record.stickers'), stickers.length],
  ];
  const strip = (text: string) => text.padEnd(30, '<').slice(0, 30);
  return (
    <>
      <h2 className="passport__heading">{t('passport.record')}</h2>
      <div className="passport__bearer">
        <div className="passport__photo">
          <svg viewBox="4 2 40 50" aria-hidden="true">
            <rect x="4" y="2" width="40" height="50" fill="#cfe0ee" />
            <Explorer />
          </svg>
        </div>
        <dl className="passport__lines">
          {lines.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      {/* The strip a machine would read. Decoration only. */}
      <p className="passport__strip" aria-hidden="true">
        {strip('P<EARTH<EXPLORER<<THE')}
        <br />
        {strip(`${(player?.since ?? '').replace(/-/g, '')}<DIG<STRAIGHT<DOWN`)}
      </p>
    </>
  );
}
