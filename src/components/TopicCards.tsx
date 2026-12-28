import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { MAX_TOPIC_DEPTH, type Place, type Topic, type TopicCard } from '../../shared/types';
import type { DailyDig } from '../data/dailyDigs';
import { t } from '../i18n';
import { getCard, type CardResult } from '../lib/ai';
import { findCard } from '../lib/cards';
import CardFootnote, { ExtractFootnote, siteName } from './cards/CardFootnote';
import CardWaiting from './cards/CardWaiting';
import StickerFind from './StickerFind';

interface Props {
  place: Place;
  /** The topic whose object was clicked: the top of the trail. */
  topic: Topic;
  /** The topic's display name, e.g. "Biosphere". */
  topicName: string;
  /** Encyclopedia text about the place, which the cards are written from. */
  grounding: string;
  /** Cards that come with the app for its sample digs. Shown when the server has none. */
  prepared: readonly TopicCard[];
  /** Where the card sits on a wide screen. */
  position?: CSSProperties;
  /** Set when this is the day's place and topic: its bedrock card carries the sticker. */
  sticker?: DailyDig;
  onClose: () => void;
}

/**
 * The card a topic object opens, and every card below it. Each card offers two
 * or three narrower things to dig into; choosing one opens the next card down.
 * The fifth card is bedrock: there is nothing further to dig.
 */
export default function TopicCards({ place, topic, topicName, grounding, prepared, position, sticker, onClose }: Props) {
  const [trail, setTrail] = useState<string[]>([topic]);
  const depth = trail.length;

  // The card for the current trail. Keyed by the trail, so a late answer for an
  // earlier card can never be shown under a newer one.
  const trailKey = trail.join(' > ');
  const [loaded, setLoaded] = useState<{ key: string; result: CardResult } | null>(null);
  useEffect(() => {
    let current = true;
    void getCard(place, trail, grounding).then((answer) => {
      const sample = answer.kind === 'card' ? undefined : findCard(prepared, place.name, trail);
      if (current) setLoaded({ key: trailKey, result: sample ? { kind: 'card', card: sample } : answer });
    });
    return () => {
      current = false;
    };
    // The trail's contents are captured by trailKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place, trailKey, grounding, prepared]);
  const result = loaded?.key === trailKey ? loaded.result : null;

  // A long card may have been scrolled; the next one starts at its top.
  const plate = useRef<HTMLElement>(null);
  useEffect(() => {
    plate.current?.scrollTo({ top: 0 });
  }, [trailKey]);

  return (
    <aside
      ref={plate}
      className={`topic-plate topic-plate--${topic}`}
      style={position}
      aria-label={t('cards.label', { topic: topicName })}
    >
      <div className="topic-plate__bar">
        <p className="eyebrow">{t('cards.layer', { topic: topicName, depth, max: MAX_TOPIC_DEPTH })}</p>
        <div className="topic-plate__buttons">
          {depth > 1 && (
            <button type="button" className="btn btn--small" onClick={() => setTrail(trail.slice(0, -1))}>
              {t('cards.back')}
            </button>
          )}
          <button type="button" className="btn btn--small" onClick={onClose}>
            {t('cards.close')}
          </button>
        </div>
      </div>

      {depth > 1 && <p className="topic-plate__trail">{trail.slice(1).join(' › ')}</p>}

      <div aria-live="polite" aria-busy={result === null}>
        {result === null ? (
          <CardWaiting key={trailKey} subject={depth > 1 ? trail[depth - 1] : place.name} />
        ) : result.kind === 'card' ? (
          <>
            <h3 className="topic-plate__title">{result.card.title}</h3>
            <p className="topic-plate__hook">{result.card.hook}</p>
            <ol className="facts">
              {result.card.facts.map((fact) => (
                <li key={fact}>{fact}</li>
              ))}
            </ol>

            {depth >= MAX_TOPIC_DEPTH || result.card.subtopics.length === 0 ? (
              <>
                {sticker && <StickerFind dig={sticker} />}
                <div className="topic-plate__bedrock">
                  <p>
                    <strong>{t('cards.bedrock')}</strong> {t('cards.bedrockText')}
                  </p>
                  <button type="button" className="btn btn--small" onClick={() => setTrail([topic])}>
                    {t('cards.toTop')}
                  </button>
                </div>
              </>
            ) : (
              <div className="topic-plate__deeper">
                <p className="topic-plate__next">{t('cards.deeper')}</p>
                {result.card.subtopics.map((subtopic) => (
                  <button key={subtopic} type="button" className="btn btn--small" onClick={() => setTrail([...trail, subtopic])}>
                    {subtopic}
                  </button>
                ))}
              </div>
            )}

            {'sources' in result.card && <CardFootnote key={result.card.id} card={result.card} />}
          </>
        ) : result.kind === 'encyclopedia' ? (
          <>
            <p className="card-extract__label">{t('cards.extract')}</p>
            <h3 className="topic-plate__title">{result.card.title}</h3>
            <p className="card-extract__text">{result.card.text}</p>
            <p className="topic-plate__next">{t('cards.extractNote', { site: siteName(result.card.source.site) })}</p>
            <ExtractFootnote sources={[result.card.source]} />
          </>
        ) : !result.text ? (
          <>
            <h3 className="topic-plate__title">{place.name}</h3>
            <p>{t('cards.nothing', { place: place.name })}</p>
          </>
        ) : (
          <>
            <p className="card-extract__label">{t('cards.extract')}</p>
            <h3 className="topic-plate__title">{place.name}</h3>
            <p className="card-extract__text">{result.text}</p>
            <p className="topic-plate__next">{t('cards.summaryNote', { place: place.name })}</p>
            {result.url && <ExtractFootnote sources={[{ title: place.name, url: result.url }]} />}
          </>
        )}
      </div>
    </aside>
  );
}
