import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { t } from '../i18n';
import { moveSticker, STICKER_BOUNDS, type PassportSticker } from '../lib/passport';

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** How far an arrow key moves a sticker, as a fraction of the passport. */
const NUDGE = 0.02;
/** Up to this many stickers are shown full size. More of them shrink a little, so the pages never fill up. */
const ROOMY = 8;
const LISTED = 8;

/**
 * The first two pages, with every sticker found so far. A sticker can be
 * dragged (or moved with the arrow keys) to anywhere on the two pages, and
 * stays where it is put.
 */
export default function PassportStickers({ stickers, compact }: { stickers: readonly PassportSticker[]; compact: boolean }) {
  const pages = useRef<HTMLDivElement>(null);
  const size = 21 * Math.min(1, Math.sqrt(ROOMY / Math.max(1, stickers.length)));
  const newest = stickers.slice(-LISTED);

  const entries = stickers.length > 0 && (
    <div className="passport__entries">
      <ol start={stickers.length - newest.length + 1}>
        {newest.map((sticker) => (
          <li key={sticker.id}>{sticker.place}</li>
        ))}
      </ol>
      {stickers.length > LISTED && <p>{t('passport.entries.more', { count: stickers.length - LISTED })}</p>}
    </div>
  );
  const invitation = stickers.length === 0 && (
    <div className="passport__invite">
      <svg viewBox="0 0 200 170" aria-hidden="true">
        {/* The outline a sticker leaves, waiting to be filled. */}
        <path
          d="M100 14c26-10 58 2 66 28 22 8 28 40 12 58 4 26-22 46-46 38-20 22-52 22-66 2-26 6-48-14-44-40C2 82 8 50 32 42 40 18 74 6 100 14z"
          fill="#fffdf7"
          stroke="#b7ab8d"
          strokeWidth="2.5"
          strokeDasharray="7 6"
          strokeLinecap="round"
        />
        <path d="M84 72q0-17 16-17t16 15q0 9-9 14-7 4-7 12" fill="none" stroke="#c9bd9e" strokeWidth="8" strokeLinecap="round" />
        <circle cx="100" cy="112" r="5.5" fill="#c9bd9e" />
      </svg>
      <p className="passport__invite-title">{t('passport.stickers.empty.title')}</p>
      <p>{t('passport.stickers.empty.text')}</p>
    </div>
  );

  return (
    <div className="passport__spread passport__spread--stickers">
      <div className="passport__board" ref={pages} style={{ '--sticker': `${size.toFixed(2)}%` } as CSSProperties}>
        <div className="passport__page">
          <h2 className="passport__title">{t('passport.title')}</h2>
          {/* With more than these on the pages, the list would only show between them. */}
          {!compact && stickers.length <= LISTED && entries}
        </div>
        <div className="passport__page passport__page--right">{!compact && invitation}</div>
        {stickers.map((sticker) => (
          <PlacedSticker key={sticker.id} sticker={sticker} pages={pages} />
        ))}
      </div>
      {compact && (
        <div className="passport__under">
          {invitation}
          {entries}
        </div>
      )}
    </div>
  );
}

function PlacedSticker({ sticker, pages }: { sticker: PassportSticker; pages: RefObject<HTMLDivElement | null> }) {
  // While a sticker is in the hand it follows the pointer; it is saved when it is put down.
  const [held, setHeld] = useState<{ x: number; y: number } | null>(null);
  /** Where on the sticker it was picked up, so it does not jump to the pointer. */
  const grip = useRef({ x: 0, y: 0 });
  const at = held ?? sticker;

  const follow = (event: PointerEvent) => {
    const box = pages.current?.getBoundingClientRect();
    if (!box) return null;
    return {
      x: clamp((event.clientX - grip.current.x - box.left) / box.width, STICKER_BOUNDS.minX, STICKER_BOUNDS.maxX),
      y: clamp((event.clientY - grip.current.y - box.top) / box.height, STICKER_BOUNDS.minY, STICKER_BOUNDS.maxY),
    };
  };

  const pickUp = (event: PointerEvent<HTMLButtonElement>) => {
    const box = pages.current?.getBoundingClientRect();
    if (!box) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    grip.current = {
      x: event.clientX - (box.left + sticker.x * box.width),
      y: event.clientY - (box.top + sticker.y * box.height),
    };
    setHeld({ x: sticker.x, y: sticker.y });
  };

  const carry = (event: PointerEvent) => {
    if (held) setHeld(follow(event) ?? held);
  };

  const putDown = () => {
    if (!held) return;
    if (held.x !== sticker.x || held.y !== sticker.y) moveSticker(sticker.id, held.x, held.y);
    setHeld(null);
  };

  const nudge = (event: KeyboardEvent) => {
    const step = { ArrowLeft: [-NUDGE, 0], ArrowRight: [NUDGE, 0], ArrowUp: [0, -NUDGE], ArrowDown: [0, NUDGE] }[event.key];
    if (!step) return;
    event.preventDefault();
    moveSticker(sticker.id, sticker.x + step[0], sticker.y + step[1]);
  };

  return (
    <button
      type="button"
      className={held ? 'passport__sticker passport__sticker--held' : 'passport__sticker'}
      style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%`, '--tilt': `${sticker.tilt}deg` } as CSSProperties}
      aria-label={t('passport.sticker', { place: sticker.place })}
      title={sticker.place}
      onPointerDown={pickUp}
      onPointerMove={carry}
      onPointerUp={putDown}
      onPointerCancel={putDown}
      onKeyDown={nudge}
    >
      <img src={sticker.image} alt="" draggable={false} />
    </button>
  );
}
