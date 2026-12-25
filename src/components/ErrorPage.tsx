import { t } from '../i18n';
import Explorer from './Explorer';

/**
 * Shown instead of a blank screen when the app itself breaks. It leans on as
 * little as possible: plain markup, one drawing, and a button that starts over.
 */
export default function ErrorPage() {
  return (
    <main className="error-page">
      <figure className="error-page__plate">
        <svg viewBox="0 0 360 250" role="img" aria-label={t('platform.errorPicture')}>
          {/* The ground, cut open: grass, soil, clay */}
          <path d="M0 44q60-9 120-3t120-1 120 2v26H0z" fill="#7f9a4a" />
          <path d="M0 53q90-7 180-1t180 0v77q-90 9-180 1T0 131z" fill="#a8733f" />
          <path d="M0 129q90 9 180 1t180-1v121H0z" fill="#8a5a33" />
          <g fill="#6f4626" opacity=".55">
            <circle cx="38" cy="86" r="3" />
            <circle cx="92" cy="110" r="2.2" />
            <circle cx="286" cy="82" r="2.6" />
            <circle cx="330" cy="116" r="3.2" />
            <circle cx="52" cy="190" r="3.4" />
            <circle cx="318" cy="205" r="2.6" />
          </g>
          {/* The shaft, open to the sky */}
          <path d="M141 38q2 60-2 124h82q-5-62-1-124z" fill="#fbf7ec" />
          <path d="M141 38q2 60-2 124M220 38q-4 62 1 124" fill="none" stroke="#5d3a1d" strokeWidth="2" />
          {/* The rock */}
          <path d="M96 218l14-40 32-22 44 3 38-6 32 26 12 42-30 18H126z" fill="#a9a59b" stroke="#57534a" strokeWidth="2" strokeLinejoin="round" />
          <path d="M110 178l38 12 38-31M148 190l-22 49M148 190l64 10 44-21M212 200l26 39" fill="none" stroke="#57534a" strokeWidth="1.4" strokeLinejoin="round" />
          <path d="M142 156l44 3-38 31-38-12z" fill="#c9c5ba" />
          {/* A bent spade and the ring of the blow */}
          <path d="M204 146l7-9M212 152l10-5M196 143l1-10" stroke="#d2342a" strokeWidth="2" strokeLinecap="round" />
          <g transform="translate(153 97)">
            <Explorer />
          </g>
          {/* Leader lines */}
          <g className="error-page__label">
            <path d="M205 118H262" />
            <text x="267" y="122">{t('platform.errorExplorer')}</text>
            <path d="M118 204H84" />
            <text x="79" y="208" textAnchor="end">{t('platform.errorRock')}</text>
          </g>
        </svg>
        <figcaption>{t('platform.errorCaption')}</figcaption>
      </figure>
      <div className="error-page__text" role="alert">
        <h1>{t('platform.errorTitle')}</h1>
        <p>{t('platform.errorText')}</p>
        <p>{t('platform.errorSafe')}</p>
        <button type="button" className="btn btn--primary" onClick={() => window.location.assign('/')}>
          {t('platform.errorBack')}
        </button>
      </div>
    </main>
  );
}
