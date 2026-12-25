import { lazy, Suspense, useImperativeHandle, useRef, type Ref } from 'react';
import type { LatLon } from '../../shared/types';
import { t } from '../i18n';

declare const __BUILD_ID__: string;

export interface GlobeViewHandle {
  /** Swings the camera round until it looks straight down at a point, optionally changing its height. */
  flyTo: (point: LatLon, ms?: number, altitude?: number) => void;
}

/** One camera move, as given to flyTo. */
export type Flight = Parameters<GlobeViewHandle['flyTo']>;

export interface GlobeViewProps {
  /** Where the explorer stands, or null before a spot is picked. */
  origin: LatLon | null;
  /** The antipode of origin, marked with a flag. */
  exit: LatLon | null;
  /**
   * Stops dragging from turning the globe, so a downward flick can mean "dig"
   * instead. Clicking a spot and camera moves made by the app still work.
   */
  locked: boolean;
  /** Stops rendering while another screen covers the globe. */
  paused: boolean;
  onPick: (point: LatLon) => void;
  ref?: Ref<GlobeViewHandle>;
}

/** The slow push in on a newly picked spot. */
export const APPROACH_MS = 3600;

/** Lighter copies of the .jpg and .png beside them, which are kept as the originals. */
export const GLOBE_PICTURES = {
  surface: `/textures/earth-blue-marble.webp?v=${__BUILD_ID__}`,
  relief: `/textures/earth-topology.webp?v=${__BUILD_ID__}`,
};

const RETRY_MS = 1500;

/** The globe library, asked for a second time if the connection drops the first. */
const loadGlobe = () =>
  import('./Globe3D').catch(async () => {
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    return import('./Globe3D');
  });

// Both start now, side by side with the page, instead of one after the other once it is drawn.
const arriving = loadGlobe();
arriving.catch(() => {
  // Reported where it is drawn, below: the error boundary around the globe takes over.
});
const Globe3D = lazy(() => arriving);

/** Stands where the globe will be, at the same size, while its library loads. */
function GlobeOutline() {
  return (
    <div className="globe globe-outline" role="status" aria-label={t('platform.globeLoading')}>
      <svg className="globe-outline__sphere" viewBox="-101 -101 202 202" aria-hidden="true">
        <circle r="100" />
        {/* Parallels and meridians, as on a map's title page. */}
        {[-60, -30, 0, 30, 60].map((lat) => {
          const angle = (lat * Math.PI) / 180;
          const [x, y] = [100 * Math.cos(angle), -100 * Math.sin(angle)];
          return <line key={lat} x1={-x} x2={x} y1={y} y2={y} />;
        })}
        {[30, 60, 90].map((lon) => (
          <ellipse key={lon} rx={100 * Math.sin((lon * Math.PI) / 180)} ry="100" />
        ))}
        <line y1="-100" y2="100" />
      </svg>
      <p className="globe-outline__caption">{t('platform.globeLoading')}</p>
    </div>
  );
}

/**
 * The globe on the first screen. This part is small and comes with the page;
 * the library that draws the Earth follows in its own file (Globe3D).
 */
export default function GlobeView({ ref, ...props }: GlobeViewProps) {
  const globe = useRef<GlobeViewHandle>(null);
  const missed = useRef<Flight | null>(null);
  useImperativeHandle(
    ref,
    () => ({
      flyTo: (...flight) => {
        if (globe.current) globe.current.flyTo(...flight);
        else missed.current = flight;
      },
    }),
    [],
  );
  return (
    <Suspense fallback={<GlobeOutline />}>
      <Globe3D {...props} ref={globe} missed={missed} />
    </Suspense>
  );
}
