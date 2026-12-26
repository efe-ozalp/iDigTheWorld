import { CREDITS, type Credit } from '../data/credits';
import { t } from '../i18n';

function Line({ what, who, licence, url, licenceUrl }: Credit) {
  const by = t('common.credits.by', { who });
  return (
    <li>
      <span>
        {what}, {url ? <a href={url}>{by}</a> : by}
      </span>
      <span className="leaf__licence">{licenceUrl ? <a href={licenceUrl}>{licence}</a> : licence}</span>
    </li>
  );
}

/** Where everything comes from, set like the colophon at the back of an old atlas. */
export default function Credits() {
  return (
    <>
      <p className="leaf__lead">{t('common.credits.lead')}</p>
      {CREDITS.map(({ heading, items }) => (
        <section key={heading}>
          <h3>{t(`common.credits.${heading}`)}</h3>
          {heading === 'pictures' && <p>{t('common.credits.pictures.note')}</p>}
          <ul className="leaf__list">
            {items.map((item) => (
              <Line key={item.what} {...item} />
            ))}
          </ul>
          {heading === 'places' && <p className="leaf__note">{t('common.credits.names')}</p>}
          {heading === 'words' && <p className="leaf__note">{t('common.credits.words.note')}</p>}
          {heading === 'pictures' && <p className="leaf__note">{t('common.credits.team')}</p>}
        </section>
      ))}
      <p className="leaf__imprint">{t('common.credits.built')}</p>
    </>
  );
}
