import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { checkKey } from '../../shared/passport';
import { t } from '../i18n';
import { answered, deletePassport, exportPassport, makePassportKey, openWithKey, type PassportCopy } from '../lib/passport';
import { DiskFigure, KeyFigure } from './PassportFigures';

/** A question asked in place of the button that raised it, with the safe answer offered first to the keyboard. */
function Sure({ title, question, children, yes, no, onYes, onNo, busy = false, blocked = false }: {
  title?: string;
  question: string;
  /** Anything that has to be filled in first. */
  children?: ReactNode;
  yes: string;
  no: string;
  onYes: () => void;
  onNo: () => void;
  busy?: boolean;
  blocked?: boolean;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  // Once answered, the keyboard carries on from the page the question was on.
  useEffect(() => {
    const asked = box.current;
    const page = asked?.closest<HTMLElement>('.passport__page');
    return () => {
      setTimeout(() => {
        if (!asked?.isConnected && document.activeElement === document.body) page?.focus();
      });
    };
  }, []);
  return (
    <div className="passport__sure" role="group" aria-labelledby={id} ref={box}>
      <div id={id}>
        {title && <strong className="passport__sure-title">{title}</strong>}
        <p>{question}</p>
      </div>
      {children}
      <p className="passport__actions">
        <button type="button" className="btn btn--small" autoFocus onClick={onNo} disabled={busy}>
          {no}
        </button>
        <button type="button" className="btn btn--small btn--primary" onClick={onYes} disabled={busy || blocked}>
          {yes}
        </button>
      </p>
    </div>
  );
}

interface KeyProps {
  copy: PassportCopy;
  /** The key just made. Kept by the passport, so that turning a page does not lose it. */
  fresh: string | null;
  onFresh: (key: string | null) => void;
}

/** Making a key for this passport, and using one made on another device. */
export function KeyPage({ copy, fresh, onFresh }: KeyProps) {
  const [step, setStep] = useState<'idle' | 'replace' | 'making' | 'failed' | 'unsure'>('idle');
  const [copied, setCopied] = useState(false);
  const exists = copy.player !== null || copy.unsent.length > 0;

  // A key just made is read out, and is where the keyboard carries on.
  const ticket = useRef<HTMLDivElement>(null);
  const waiting = useRef(false);
  useEffect(() => {
    if (fresh && waiting.current) ticket.current?.focus();
    waiting.current = false;
  }, [fresh]);

  const make = async () => {
    waiting.current = true;
    setStep('making');
    const answer = await makePassportKey();
    // With no answer, the old key may already have been replaced by one that nobody saw.
    setStep(answer.ok ? 'idle' : answered(answer) ? 'failed' : 'unsure');
    setCopied(false);
    if (answer.ok) onFresh(answer.data.key);
  };
  const copyWords = () => {
    navigator.clipboard?.writeText(fresh ?? '').then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };

  return (
    <>
      <h2 className="passport__heading">{t('passport.key')}</h2>
      <p>{t('passport.key.about')}</p>
      {fresh ? (
        <div className="passport__ticket" role="group" aria-label={t('passport.key.words')} tabIndex={-1} ref={ticket}>
          <ol>
            {fresh.split(' ').map((word, i) => (
              <li key={i}>{word}</li>
            ))}
          </ol>
          <p>{t('passport.key.once')}</p>
          <button type="button" className="btn btn--small" onClick={copyWords}>
            {t(copied ? 'passport.key.copied' : 'passport.key.copy')}
          </button>
        </div>
      ) : step === 'replace' ? (
        <Sure
          question={t('passport.key.new.sure')}
          yes={t('passport.key.new')}
          no={t('passport.key.new.no')}
          onYes={make}
          onNo={() => setStep('idle')}
        />
      ) : exists ? (
        <>
          {copy.player?.hasKey && <p className="passport__aside">{t('passport.key.has')}</p>}
          <button
            type="button"
            className="btn btn--small"
            disabled={step === 'making'}
            onClick={() => (copy.player?.hasKey ? setStep('replace') : void make())}
          >
            {t(step === 'making' ? 'passport.key.making' : copy.player?.hasKey ? 'passport.key.new' : 'passport.key.make')}
          </button>
        </>
      ) : (
        <p className="passport__aside">{t('passport.key.none')}</p>
      )}
      {(step === 'failed' || step === 'unsure') && (
        <p className="passport__trouble" role="alert">
          {t(step === 'unsure' ? 'passport.key.unsure' : 'passport.unreachable')}
        </p>
      )}
      <UseKey />
      <KeyFigure />
    </>
  );
}

function UseKey() {
  const [typed, setTyped] = useState('');
  const [step, setStep] = useState<'typing' | 'sure' | 'joining'>('typing');
  const [trouble, setTrouble] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();

  const check = async (event: FormEvent) => {
    event.preventDefault();
    setDone(null);
    setTrouble(null);
    // The word list is only fetched when somebody uses a key.
    const words = await import('../../shared/passportWords').then((file) => file.PASSPORT_WORDS).catch(() => null);
    const result = words ? checkKey(typed, words) : ({ ok: true } as const);
    if (result.ok) return setStep('sure');
    if ('count' in result) setTrouble(result.count === 0 ? t('passport.use.count.0') : t('passport.use.count', { count: result.count }));
    else if (result.meant) setTrouble(t('passport.use.meant', { word: result.word, meant: result.meant }));
    else setTrouble(t('passport.use.unknown', { word: result.word }));
    input.current?.focus();
  };

  const join = async () => {
    setStep('joining');
    const answer = await openWithKey(typed);
    setStep('typing');
    if (answer.ok) {
      setTyped('');
      const { stickers, stamps } = answer.data.added;
      setDone(t(stickers + stamps > 0 ? 'passport.use.done.added' : 'passport.use.done'));
    } else if (answer.status === 404) setTrouble(t('passport.use.wrong'));
    else if (answer.status === 429) setTrouble(t('passport.use.wait', { minutes: Math.ceil((answer.retryAfterMs ?? 3_600_000) / 60_000) }));
    else setTrouble(t(answered(answer) ? 'passport.unreachable' : 'passport.use.unsure'));
  };

  return (
    <section className="passport__section">
      <h3>{t('passport.use')}</h3>
      {step === 'typing' ? (
        <form onSubmit={check}>
          <label htmlFor={`${id}-key`}>{t('passport.use.label')}</label>
          <div className="passport__field">
            <input
              ref={input}
              id={`${id}-key`}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              maxLength={200}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              aria-invalid={trouble !== null}
              aria-describedby={trouble ? `${id}-trouble` : undefined}
            />
            <button type="submit" className="btn btn--small">
              {t('passport.use.go')}
            </button>
          </div>
        </form>
      ) : (
        <Sure
          title={t('passport.use.sure.title')}
          question={t('passport.use.sure')}
          yes={t(step === 'joining' ? 'passport.use.joining' : 'passport.use.sure.yes')}
          no={t('passport.use.sure.no')}
          busy={step === 'joining'}
          onYes={join}
          onNo={() => setStep('typing')}
        />
      )}
      {trouble && step === 'typing' && (
        <p className="passport__trouble" role="alert" id={`${id}-trouble`}>
          {trouble}
        </p>
      )}
      {done && (
        <p className="passport__good" role="status">
          {done}
        </p>
      )}
    </section>
  );
}

/** Hands the browser a file to save. */
function saveFile(name: string, text: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

/** Saving a copy of the passport, and deleting it. */
export function KeepingPage({ copy }: { copy: PassportCopy }) {
  const [saved, setSaved] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle');
  const [step, setStep] = useState<'idle' | 'sure' | 'busy' | 'failed' | 'gone'>('idle');
  const [typed, setTyped] = useState('');
  const id = useId();
  const exists = copy.player !== null || copy.stickers.length > 0;
  const word = t('passport.delete.word');

  const save = async () => {
    setSaved('busy');
    const answer = await exportPassport();
    if (answer.ok) saveFile(`idigtheworld-passport-${answer.data.exportedAt.slice(0, 10)}.json`, JSON.stringify(answer.data, null, 2));
    setSaved(answer.ok ? 'done' : 'failed');
  };
  const remove = async () => {
    setStep('busy');
    const gone = await deletePassport();
    setTyped('');
    setSaved('idle');
    setStep(gone ? 'gone' : 'failed');
  };

  return (
    <>
      <h2 className="passport__heading">{t('passport.save')}</h2>
      {exists ? (
        <>
          <p>{t('passport.save.about')}</p>
          <button type="button" className="btn btn--small" onClick={save} disabled={saved === 'busy'}>
            {t('passport.save.go')}
          </button>
        </>
      ) : (
        <p>{t('passport.save.none')}</p>
      )}
      {saved === 'done' && (
        <p className="passport__good" role="status">
          {t('passport.save.done')}
        </p>
      )}
      {saved === 'failed' && (
        <p className="passport__trouble" role="alert">
          {t('passport.unreachable')}
        </p>
      )}

      <section className="passport__section">
        <h3>{t('passport.delete')}</h3>
        {step === 'sure' || step === 'busy' ? (
          <Sure
            question={t('passport.delete.sure')}
            yes={t('passport.delete.yes')}
            no={t('passport.delete.no')}
            busy={step === 'busy'}
            blocked={typed.trim().toLowerCase() !== word}
            onYes={remove}
            onNo={() => {
              setTyped('');
              setStep('idle');
            }}
          >
            <label htmlFor={`${id}-word`}>{t('passport.delete.type', { word })}</label>
            <input
              id={`${id}-word`}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
            />
          </Sure>
        ) : step === 'gone' && !exists ? (
          <p className="passport__good" role="status">
            {t('passport.delete.done')}
          </p>
        ) : (
          <>
            <p>{t('passport.delete.about')}</p>
            <button type="button" className="btn btn--small" onClick={() => setStep('sure')} disabled={!exists}>
              {t('passport.delete.go')}
            </button>
          </>
        )}
        {step === 'failed' && (
          <p className="passport__trouble" role="alert">
            {t('passport.delete.unsure')}
          </p>
        )}
      </section>
      <DiskFigure />
    </>
  );
}
