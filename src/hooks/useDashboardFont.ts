import { useEffect } from 'react';

const GOOGLE_SANS_LINK_ID = 'google-sans-dashboard-font';
const GOOGLE_SANS_HREF =
  'https://fonts.googleapis.com/css2?family=Google+Sans:wght@400;500;600;700&display=swap';

/**
 * Dynamically loads Google Sans and activates the scoped dashboard design-system
 * typography class on document.body ONLY while inside Admin or Account dashboards.
 * Public storefront pages never download this font, preserving storefront LCP and
 * storefront theme typography presets.
 */
export function useDashboardFont() {
  useEffect(() => {
    if (typeof document === 'undefined') return;

    if (!document.getElementById(GOOGLE_SANS_LINK_ID)) {
      const link = document.createElement('link');
      link.id = GOOGLE_SANS_LINK_ID;
      link.rel = 'stylesheet';
      link.href = GOOGLE_SANS_HREF;
      document.head.appendChild(link);
    }

    document.body.classList.add('admin-dashboard-active');
    return () => {
      document.body.classList.remove('admin-dashboard-active');
    };
  }, []);
}
