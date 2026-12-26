import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { DailyDig } from '../data/dailyDigs';
import { t } from '../i18n';
import { collectSticker, usePassport } from '../lib/passport';

/** Where the peeled sticker starts, and how far it flies to the passport's corner. */
interface Flight {
  left: number;
  top: number;
  width: number;
  dx: number;
  dy: number;
}

interface PeelProps {
  image: string;
  /** What pressing it does, for screen readers. */
  label: string;
  /** Takes the sticker. False means it would not come off, and stays where it is. */
  onPeel: () => boolean | Promise<boolean>;
  /** Called when the picture cannot be loaded. */
  onImageError?: () => void;
  /** Shown beside the sticker while it is still there. */
  children?: ReactNode;
}

/**
 * A sticker that can be peeled off whatever it is stuck to. Clicking it lifts
 * it away, then flings it to the bottom-right corner, where the passport is
 * kept on the globe view.
 */
export function PeelSticker({ image, label, onPeel, onImageError, children }: PeelProps) {
  const [flight, setFlight] = useState<Flight | null>(null);
  const [state, setState] = useState<'stuck' | 'lifting' | 'gone'>('stuck');
  const button = useRef<HTMLButtonElement>(null);

  const peel = async () => {
    if (state !== 'stuck') return;
    // Measured now: once it is taken, the sticker may be off the page before the next line runs.
    const box = button.current?.getBoundingClientRect();
    setState('lifting');
    const taken = await onPeel();
    if (!taken) {
      setState('stuck');
      return;
    }
    setState('gone');
    if (box && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setFlight({
        left: box.left,
        top: box.top,
        width: box.width,
        dx: window.innerWidth - 80 - (box.left + box.width / 2),
        dy: window.innerHeight - 80 - (box.top + box.height / 2),
      });
    }
  };

  return (
    <>
      {state !== 'gone' && (
        <>
          <button
            ref={button}
            type="button"
            className={state === 'lifting' ? 'sticker sticker--lifting' : 'sticker'}
            onClick={() => void peel()}
            aria-label={label}
            aria-disabled={state === 'lifting'}
          >
            <img src={image} alt="" draggable={false} onError={onImageError} />
          </button>
          {children}
        </>
      )}
      {flight &&
        createPortal(
          <img
            className="sticker-fly"
            src={image}
            alt=""
            style={
              {
                left: flight.left,
                top: flight.top,
                width: flight.width,
                '--dx': `${flight.dx}px`,
                '--dy': `${flight.dy}px`,
              } as CSSProperties
            }
            onAnimationEnd={() => setFlight(null)}
          />,
          document.body,
        )}
    </>
  );
}

interface Props {
  dig: DailyDig;
}

/** The permanent sticker stuck to a place's bedrock card, such as Madison's. */
export default function StickerFind({ dig }: Props) {
  const held = usePassport().some((sticker) => sticker.id === dig.id);
  // Kept at once, so closing the card mid-flight cannot lose it.
  const keep = () => {
    collectSticker({ id: dig.id, image: dig.sticker, place: dig.name });
    return true;
  };

  return (
    <div className="sticker-find">
      {held && (
        <p className="sticker-find__note" role="status">
          <strong>{t('daily.keepsakePeeled')}</strong> {t('daily.keepsakePeeledNote')}
        </p>
      )}
      {/* Stays mounted once peeled, so that the sticker can finish its flight. */}
      <Peelable held={held}>
        <PeelSticker image={dig.sticker} label={t('daily.keepsakePeel', { place: dig.name })} onPeel={keep}>
          <p className="sticker-find__note">
            <strong>{t('daily.keepsakeFound')}</strong> {t('daily.keepsakeFoundNote')}
          </p>
        </PeelSticker>
      </Peelable>
    </div>
  );
}

/** Shows its children unless the sticker was already in the passport when this appeared. */
function Peelable({ held, children }: { held: boolean; children: ReactNode }) {
  const [heldAtFirst] = useState(held);
  return heldAtFirst ? null : children;
}
