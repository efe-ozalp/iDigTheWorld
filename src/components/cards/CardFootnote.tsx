import { Fragment, useState, type ReactNode } from 'react';
import type { CardReport, CardSource, WrittenCard } from '../../../shared/contracts';
import { t, type MessageKey } from '../../i18n';
import { reportCard, type ReportOutcome } from '../../lib/ai';

const LICENCE_URL = 'https://creativecommons.org/licenses/by-sa/4.0/';

const SITES: Record<CardSource['site'], MessageKey> = { wikipedia: 'cards.wikipedia', wikivoyage: 'cards.wikivoyage' };

export const siteName = (site: CardSource['site']): string => t(SITES[site] ?? 'cards.wikipedia');

const REASONS: readonly { reason: CardReport['reason']; label: MessageKey }[] = [
  { reason: 'wrong', label: 'cards.reportWrong' },
  { reason: 'unkind', label: 'cards.reportUnkind' },
  { reason: 'broken', label: 'cards.reportBroken' },
  { reason: 'other', label: 'cards.reportOther' },
];

const OUTCOMES: Record<ReportOutcome, MessageKey> = {
  sent: 'cards.reportSent',
  no_player: 'cards.reportNoPlayer',
  failed: 'cards.reportFailed',
};

const Link = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer">
    {children}
  </a>
);

/** Titles of the pages a text came from, each a link, and the licence they are under. */
function SourceLine({ label, sources }: { label: MessageKey; sources: readonly { title: string; url: string }[] }) {
  return (
    <p>
      {t(label)}{' '}
      {sources.map((source, i) => (
        <Fragment key={source.url}>
          {i > 0 && ', '}
          <Link href={source.url}>{source.title}</Link>
        </Fragment>
      ))}
      , {t('cards.textUnder')} <Link href={LICENCE_URL}>{t('cards.licence')}</Link>.
    </p>
  );
}

function formatDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return new Intl.DateTimeFormat('en', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);
}

/** The footnote of a text that is the encyclopedia's own. */
export function ExtractFootnote({ sources }: { sources: readonly { title: string; url: string }[] }) {
  return (
    <footer className="card-note">
      <SourceLine label="cards.source" sources={sources} />
    </footer>
  );
}

/** The footnote of a written card: who wrote it, from what, and a way to say it is wrong. */
export default function CardFootnote({ card }: { card: WrittenCard }) {
  const [step, setStep] = useState<'closed' | 'asking' | 'sending' | ReportOutcome>('closed');
  const sites = [...new Set(card.sources.map((source) => siteName(source.site)))];

  const send = async (reason: CardReport['reason']) => {
    setStep('sending');
    setStep(await reportCard(card, reason));
  };

  return (
    <footer className="card-note">
      <p>
        {t('cards.writtenBy', {
          sites: sites.length > 1 ? t('cards.and', { first: sites[0], second: sites[1] }) : sites[0],
          date: formatDay(card.writtenOn),
        })}
      </p>
      <SourceLine label="cards.sources" sources={card.sources} />

      {step === 'closed' ? (
        <button type="button" className="card-note__report" onClick={() => setStep('asking')}>
          {t('cards.report')}
        </button>
      ) : step === 'asking' ? (
        <div className="card-note__ask" role="group" aria-label={t('cards.reportAsk')}>
          <p>{t('cards.reportAsk')}</p>
          {REASONS.map(({ reason, label }, i) => (
            <button key={reason} type="button" className="btn btn--small" autoFocus={i === 0} onClick={() => void send(reason)}>
              {t(label)}
            </button>
          ))}
          <button type="button" className="card-note__report" onClick={() => setStep('closed')}>
            {t('cards.reportCancel')}
          </button>
        </div>
      ) : (
        <p className="card-note__outcome" role="status">
          {t(step === 'sending' ? 'cards.reportSending' : OUTCOMES[step])}
        </p>
      )}
    </footer>
  );
}
