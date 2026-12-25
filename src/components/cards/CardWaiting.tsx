import { useEffect, useState } from 'react';
import { t } from '../../i18n';

/** After this long it is clear that the card is being written, not fetched. */
const LONG_WAIT_MS = 6000;

interface Props {
  /** What the card is about, as it will be read aloud: "Madrid" or "San Isidro". */
  subject: string;
}

/** A page of the encyclopedia being ruled and written, line by line, while the card is on its way. */
export default function CardWaiting({ subject }: Props) {
  const [long, setLong] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLong(true), LONG_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className="card-waiting">
      <p className="card-waiting__caption">{t('cards.writing', { subject })}</p>
      <div className="card-waiting__page" aria-hidden="true">
        <span />
        <span />
        <span />
        <span />
      </div>
      {long && <p className="card-waiting__long">{t('cards.writingLong')}</p>}
    </div>
  );
}
