import { useState } from 'react';
import { t } from '../i18n';
import { peel, type Unpeeled } from '../lib/daily';
import { PeelSticker } from './StickerFind';

interface Props extends Unpeeled {
  /** "page" lies loose on an arrival page, with a handwritten label. "note" sits in the telegram. */
  where: 'page' | 'note';
}

/** The day's hidden sticker, once it has been found: there to be peeled off. */
export default function DailySticker({ digId, sticker, where }: Props) {
  const [state, setState] = useState<'there' | 'stuck' | 'peeled'>('there');
  const [noPicture, setNoPicture] = useState(false);

  const take = async () => {
    const taken = await peel({ digId });
    setState(taken ? 'peeled' : 'stuck');
    return taken;
  };

  return (
    <div className={`daily-sticker daily-sticker--${where}`}>
      <PeelSticker image={sticker.image} label={t('daily.peelButton', { place: sticker.place })} onPeel={take} onImageError={() => setNoPicture(true)}>
        {/* The art could not be loaded. The claim does not need it, so say what this is and carry on. */}
        {noPicture && <strong className="daily-sticker__name">{sticker.place}</strong>}
        <p className="daily-sticker__label">
          {where === 'page' && <span>{t('daily.stickerLabel')}</span>}
          <small>{t('daily.peelHint')}</small>
        </p>
      </PeelSticker>
      <p className={state === 'there' ? 'visually-hidden' : `daily-sticker__word daily-sticker__word--${state}`} role="status">
        {state === 'peeled' ? t('daily.peeled') : state === 'stuck' ? t('daily.stuck') : ''}
      </p>
    </div>
  );
}
