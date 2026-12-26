import { t } from '../i18n';

/** Two cut-out objects for the quiet pages at the back, each with a caption on a thin leader line. */

export function KeyFigure() {
  return (
    <figure className="passport__figure">
      <svg viewBox="0 0 260 120" aria-hidden="true">
        <g className="passport__cutout" transform="rotate(-9 130 60)">
          {/* The label, tied on with string */}
          <path d="M66 66q26 34 58 26" fill="none" stroke="#8a5a2b" strokeWidth="2" />
          <path d="M122 80l13-8h84v32h-84l-13-8z" fill="#fffdf7" stroke="#c9bd9e" strokeWidth="1.5" />
          <circle cx="131" cy="88" r="3" fill="none" stroke="#8a5a2b" strokeWidth="1.5" />
          <path d="M144 82h26M178 82h30M144 90h34M186 90h20M144 98h18M170 98h32" stroke="#62594a" strokeWidth="2" strokeLinecap="round" />
          {/* The key */}
          <path d="M80 34h118v10h-8v18h-9V52h-7v14h-10V48H80z" fill="#c98a16" stroke="#7d530a" strokeWidth="1.5" strokeLinejoin="round" />
          <path d="M82 36.5h114" stroke="#f3cf7a" strokeWidth="2" />
          <path fillRule="evenodd" d="M56 12a29 29 0 1 1 0 58 29 29 0 0 1 0-58zm0 14a15 15 0 1 0 0 30 15 15 0 0 0 0-30z" fill="#c98a16" stroke="#7d530a" strokeWidth="1.5" />
          <path d="M35 30a24 24 0 0 1 32-11" fill="none" stroke="#f3cf7a" strokeWidth="3" strokeLinecap="round" />
          <rect x="84" y="29" width="7" height="24" rx="2" fill="#dba53a" stroke="#7d530a" strokeWidth="1.5" />
        </g>
      </svg>
      <figcaption>{t('passport.figure.key')}</figcaption>
    </figure>
  );
}

export function DiskFigure() {
  return (
    <figure className="passport__figure">
      <svg viewBox="0 0 260 130" aria-hidden="true">
        <g className="passport__cutout" transform="rotate(7 130 65)">
          <path d="M78 10h96l10 10v96a4 4 0 0 1-4 4H78a4 4 0 0 1-4-4V14a4 4 0 0 1 4-4z" fill="#24407f" stroke="#13244d" strokeWidth="1.5" />
          {/* The metal shutter */}
          <path d="M96 10h62v34H96z" fill="#c3c8ce" stroke="#7d848c" />
          <path d="M136 15h13v24h-13z" fill="#24407f" />
          <path d="M100 13v28" stroke="#eef1f4" strokeWidth="2" />
          {/* The paper label */}
          <path d="M88 58h82v62H88z" fill="#fffdf7" stroke="#c9bd9e" />
          <path d="M88 58h82v9H88z" fill="#d2342a" />
          <path d="M96 80h66M96 91h66M96 102h66" stroke="#d8cdb4" strokeWidth="1.5" />
          <text x="98" y="89" fontSize="13" className="passport__scrawl">my passport</text>
          <path d="M78 110h6v6h-6z" fill="#13244d" />
        </g>
      </svg>
      <figcaption>{t('passport.figure.disk')}</figcaption>
    </figure>
  );
}
