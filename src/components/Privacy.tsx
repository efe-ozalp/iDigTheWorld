import { CONTACT_ADDRESS } from '../data/credits';
import { t } from '../i18n';

const CHILDREN = ['common.privacy.kids.1', 'common.privacy.kids.2', 'common.privacy.kids.3', 'common.privacy.kids.4'] as const;
const PARENTS = ['cookie', 'kept', 'key', 'network', 'others', 'rights'] as const;

/** What is stored and what is not: first for a ten-year-old, then in full. It must stay true to docs/ARCHITECTURE.md, section 7. */
export default function Privacy() {
  return (
    <>
      <p className="leaf__draft">{t('common.privacy.draft')}</p>
      <section>
        <h3>{t('common.privacy.kids')}</h3>
        {CHILDREN.map((key) => (
          <p key={key} className="leaf__plain">
            {t(key)}
          </p>
        ))}
      </section>
      <section>
        <h3>{t('common.privacy.parents')}</h3>
        <p>{t('common.privacy.parents.lead')}</p>
        <dl className="leaf__terms">
          {PARENTS.map((name) => (
            <div key={name}>
              <dt>{t(`common.privacy.${name}`)}</dt>
              <dd>{t(`common.privacy.${name}.text`)}</dd>
            </div>
          ))}
          <div>
            <dt>{t('common.privacy.contact')}</dt>
            <dd>{t('common.privacy.contact.text', { contact: CONTACT_ADDRESS })}</dd>
          </div>
        </dl>
      </section>
    </>
  );
}
