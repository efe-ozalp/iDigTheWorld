import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type RefObject } from 'react';
import Globe, { type GlobeMethods } from 'react-globe.gl';
import type { LatLon } from '../../shared/types';
import { APPROACH_MS, GLOBE_PICTURES, type Flight, type GlobeViewHandle, type GlobeViewProps } from './GlobeView';
import { createMarkerElement, type MarkerKind } from './markers';

/**
 * The turning Earth itself. The globe library is by far the largest part of the
 * app, so this file is loaded separately, by GlobeView, after the page is up.
 */

interface Props extends GlobeViewProps {
  /** The last camera move asked for while this was still loading, if any. */
  missed: RefObject<Flight | null>;
}

interface Marker extends LatLon {
  kind: MarkerKind;
}

// globe.gl rebuilds every marker whenever these accessors change identity, so
// they are defined once here instead of inline in the JSX.
const markerElement = (d: object) => createMarkerElement((d as Marker).kind);

// By default the library hides far-side markers with display: none, which
// restarts their drop-in animation each time they come back round. Fading the
// opacity keeps the element alive.
const fadeMarker = (el: HTMLElement, isVisible: boolean) => {
  el.style.opacity = isVisible ? '1' : '0';
};

const GLOBE_RADIUS = 100; // globe.gl's fixed scene units
const FLY_MS = 1100;

/** How close the approach to a picked spot ends (in globe radii above the surface). */
const APPROACH_ALTITUDE = 0.42;
const CRUISE_ALTITUDE = 2;

export default function Globe3D({ origin, exit, locked, paused, onPick, ref, missed }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const globeRef = useRef<GlobeMethods | undefined>(undefined);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);

  // react-globe.gl needs explicit pixel dimensions, so follow the wrapper's size.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) setSize({ width: Math.round(width), height: Math.round(height) });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // One-time camera setup, as soon as the globe exists.
  const hasGlobe = size !== null;
  useEffect(() => {
    const globe = globeRef.current;
    const el = wrapRef.current;
    if (!hasGlobe || !globe || !el) return;

    const controls = globe.controls();
    controls.enablePan = false;
    controls.minDistance = GLOBE_RADIUS * 1.35;
    controls.maxDistance = GLOBE_RADIUS * 5.2;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.5;
    const stopSpinning = () => {
      controls.autoRotate = false;
    };
    controls.addEventListener('start', stopSpinning);

    // Pull back on tall, narrow screens so the whole globe stays in frame.
    const aspect = el.clientWidth / el.clientHeight;
    globe.pointOfView({ lat: 22, lng: -35, altitude: Math.max(2, 2.1 / aspect) }, 0);

    return () => controls.removeEventListener('start', stopSpinning);
  }, [hasGlobe]);

  useEffect(() => {
    const globe = globeRef.current;
    if (hasGlobe && globe) globe.controls().enableRotate = !locked;
  }, [hasGlobe, locked]);

  useEffect(() => {
    const globe = globeRef.current;
    if (!hasGlobe || !globe) return;
    if (paused) globe.pauseAnimation();
    else globe.resumeAnimation();
  }, [hasGlobe, paused]);

  const flyTo = useCallback((point: LatLon, ms = FLY_MS, altitude?: number) => {
    const globe = globeRef.current;
    if (!globe) {
      missed.current ??= [point, ms, altitude];
      return;
    }
    globe.controls().autoRotate = false;
    globe.pointOfView({ lat: point.lat, lng: point.lon, ...(altitude === undefined ? {} : { altitude }) }, ms);
  }, [missed]);

  useImperativeHandle<GlobeViewHandle, GlobeViewHandle>(ref, () => ({ flyTo }), [flyTo]);

  // Zoom slowly in on a freshly placed explorer; pull back out when the spot is cleared.
  useEffect(() => {
    if (origin) flyTo(origin, APPROACH_MS, APPROACH_ALTITUDE);
    else globeRef.current?.pointOfView({ altitude: CRUISE_ALTITUDE }, FLY_MS);
  }, [origin, flyTo]);

  // On a slow connection a spot can be picked, or even dug from, before the globe
  // is here. Once it is, make the camera move that was asked for in the meantime.
  useEffect(() => {
    if (!hasGlobe || !missed.current) return;
    flyTo(...missed.current);
    missed.current = null;
  }, [hasGlobe, missed, flyTo]);

  const markers = useMemo<Marker[]>(
    () => (origin && exit ? [{ ...origin, kind: 'explorer' }, { ...exit, kind: 'flag' }] : []),
    [origin, exit],
  );

  const handleClick = useCallback(
    ({ lat, lng }: { lat: number; lng: number }) => onPick({ lat, lon: lng }),
    [onPick],
  );

  return (
    <div className="globe" ref={wrapRef}>
      {size && (
        <Globe
          ref={globeRef}
          width={size.width}
          height={size.height}
          backgroundColor="rgba(0,0,0,0)"
          globeImageUrl={GLOBE_PICTURES.surface}
          bumpImageUrl={GLOBE_PICTURES.relief}
          atmosphereColor="#8fc1ff"
          atmosphereAltitude={0.14}
          onGlobeClick={handleClick}
          htmlElementsData={markers}
          htmlLng="lon"
          htmlAltitude={0}
          htmlElement={markerElement}
          htmlElementVisibilityModifier={fadeMarker}
          htmlTransitionDuration={0}
        />
      )}
    </div>
  );
}
