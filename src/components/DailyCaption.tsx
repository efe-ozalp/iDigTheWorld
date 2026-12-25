import type { DailyResult } from '../../shared/contracts';
import { t } from '../i18n';

interface Props {
  daily: DailyResult;
  /** True while the explorer is swimming for the coast. */
  swimming: boolean;
}

const TREND = { warmer: t('daily.warmer'), colder: t('daily.colder'), same: t('daily.same'), first: '' } as const;

/** One line under the place's name: how near this dig came to the day's sticker. */
export default function DailyCaption({ daily, swimming }: Props) {
  let text: string;
  switch (daily.status) {
    case 'missed':
      text = t('daily.missed', { km: daily.distanceKm.toLocaleString('en-US') });
      break;
    case 'ashore':
      text = swimming ? t('daily.ashoreSwimming') : t('daily.ashore');
      break;
    case 'claimed':
      text = t('daily.alreadyHeld');
      break;
    default:
      return null;
  }
  const trend = daily.status === 'missed' ? TREND[daily.trend] : '';
  return (
    <p className={`daily-caption daily-caption--${daily.status}`} role="status">
      {text} {trend && <strong className={`daily-caption__trend daily-caption__trend--${daily.status === 'missed' ? daily.trend : ''}`}>{trend}</strong>}
    </p>
  );
}
