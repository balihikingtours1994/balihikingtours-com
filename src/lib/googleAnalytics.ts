// Google Analytics Service (Hardened: GA4 Measurement ID allowlist only, no raw arbitrary script injection)
import { db, doc, getDoc } from './convexDb';

export interface GAEvent {
  action: string;
  category?: string;
  label?: string;
  value?: number;
}

declare global {
  interface Window {
    dataLayer: any[];
    gtag: (...args: any[]) => void;
  }
}

const GA4_ID_REGEX = /^G-[A-Z0-9]{6,16}$/;
const SENSITIVE_ROUTE_PREFIXES = ['/admin', '/login', '/checkout', '/supplier', '/agent'];

export function isValidGAMeasurementId(raw: string | null | undefined): boolean {
  return GA4_ID_REGEX.test(String(raw || '').trim().toUpperCase());
}

export function normalizeGAMeasurementId(raw: string | null | undefined): string {
  const cleaned = String(raw || '').trim().toUpperCase();
  return GA4_ID_REGEX.test(cleaned) ? cleaned : '';
}

function isSensitiveRoute(pathname?: string): boolean {
  const path = (pathname ?? (typeof window !== 'undefined' ? window.location.pathname : '')).toLowerCase();
  return SENSITIVE_ROUTE_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

// Memory logging of GA events for the interactive demo preview list
export const recordedGAEvents: Array<{
  timestamp: string;
  type: 'pageview' | 'event';
  name: string;
  params: any;
}> = [];

// Helper to push to our interactive dashboard stream
const logToInteractiveStream = (type: 'pageview' | 'event', name: string, params: any) => {
  recordedGAEvents.unshift({
    timestamp: new Date().toLocaleTimeString(),
    type,
    name,
    params,
  });

  if (recordedGAEvents.length > 50) {
    recordedGAEvents.pop();
  }

  window.dispatchEvent(new CustomEvent('ga-event-logged'));
};

export const getGAMeasurementId = (): string => {
  return normalizeGAMeasurementId(localStorage.getItem('ga_measurement_id'));
};

export const getGACustomScript = (): string => {
  // Raw custom script injection is disabled for security; only validated GA4 IDs are supported.
  return '';
};

export const setGAMeasurementId = (id: string) => {
  const safeId = normalizeGAMeasurementId(id);
  if (safeId) {
    localStorage.setItem('ga_measurement_id', safeId);
    setupGATags(safeId);
  } else {
    localStorage.removeItem('ga_measurement_id');
  }
};

// Arbitrary raw <script> HTML injection is permanently disabled to prevent stored XSS.
export const injectCustomScript = (_htmlSnippet: string) => {
  if (typeof document === 'undefined') return;
  const existingBlock = document.getElementById('ga-custom-script-injection');
  if (existingBlock) existingBlock.remove();
};

// Low level runner to inject and configure GTAG tags (validated GA4 Measurement ID only, skipped on sensitive routes)
export const setupGATags = (measurementId: string) => {
  const safeId = normalizeGAMeasurementId(measurementId);
  if (!safeId || isSensitiveRoute()) return;

  try {
    const existingScriptId = 'ga-gtag-script';
    let script = document.getElementById(existingScriptId) as HTMLScriptElement | null;
    const gtagSrc = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(safeId)}`;

    if (!script) {
      script = document.createElement('script');
      script.id = existingScriptId;
      script.async = true;
      script.src = gtagSrc;
      document.head.appendChild(script);
    } else if (script.src !== gtagSrc) {
      script.src = gtagSrc;
    }

    window.dataLayer = window.dataLayer || [];
    if (!window.gtag) {
      window.gtag = function () {
        window.dataLayer.push(arguments);
      };
      window.gtag('js', new Date());
    }

    window.gtag('config', safeId, {
      page_path: window.location.pathname + window.location.search,
      send_page_view: true,
    });

    logToInteractiveStream('pageview', window.location.pathname, {
      title: document.title,
      measurementId: safeId,
    });
  } catch (error) {
    console.error('[Google Analytics] GTAG setup error:', error);
  }
};

// Synchronizes validated GA4 Measurement ID with database settings (never executes arbitrary HTML/script blocks)
export const initGA = async () => {
  if (isSensitiveRoute()) return;

  const cachedId = getGAMeasurementId();
  if (cachedId) {
    setupGATags(cachedId);
  }

  try {
    const docRef = doc(db, 'settings', 'analytics');
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      const remoteId = normalizeGAMeasurementId(snap.data()?.measurementId);
      if (remoteId !== cachedId) {
        if (remoteId) {
          localStorage.setItem('ga_measurement_id', remoteId);
          setupGATags(remoteId);
        } else {
          localStorage.removeItem('ga_measurement_id');
        }
      }
    }
  } catch (error) {
    console.warn('[Google Analytics] Remote config sync postponed:', error);
  }
};

export const trackGAPageview = (path: string) => {
  if (isSensitiveRoute(path)) return;
  const measurementId = getGAMeasurementId();
  if (!measurementId) return;

  try {
    if (!document.getElementById('ga-gtag-script')) {
      setupGATags(measurementId);
      return;
    }
    if (window.gtag) {
      window.gtag('config', measurementId, {
        page_path: path,
        send_page_view: true,
      });
    }

    logToInteractiveStream('pageview', path, {
      title: document.title,
      measurementId,
    });
  } catch (error) {
    console.warn('[Google Analytics] Pageview track error:', error);
  }
};

export const trackGAEvent = (
  action: string,
  category: string = 'engagement',
  label?: string,
  value?: number
) => {
  if (isSensitiveRoute()) return;
  const measurementId = getGAMeasurementId();
  if (!measurementId) return;

  try {
    if (window.gtag) {
      window.gtag('event', action, {
        event_category: category,
        event_label: label,
        value: value,
      });
    }

    logToInteractiveStream('event', action, {
      category,
      label,
      value,
    });
  } catch (error) {
    console.warn('[Google Analytics] Event track error:', error);
  }
};
