import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import { HelmetProvider } from 'react-helmet-async';
import App from './App.tsx';
import './index.css';
import { cleanupChunkReloadParam, triggerChunkRecoveryReload } from './lib/lazyWithRetry';

// Strip one-time cache-busting query param if we just recovered from a stale deployment chunk
cleanupChunkReloadParam();

// Recover seamlessly when a new deployment replaces hashed JS/CSS chunks on an open tab.
// NOTE: Intentionally do NOT call event.preventDefault() — suppressing Vite's preload error
// causes dynamic import() to resolve to `undefined`, which makes React.lazy throw
// "Cannot read properties of undefined (reading 'default')". Letting the rejection propagate
// allows lazyWithRetry() to hold Suspense cleanly while the reload navigates.
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', () => {
    triggerChunkRecoveryReload();
  });

  // Lock pinch-to-zoom on mobile browsers (including iOS Safari which ignores user-scalable=no)
  const preventPinchZoom = (event: Event) => {
    event.preventDefault();
  };
  document.addEventListener('gesturestart', preventPinchZoom, { passive: false });
  document.addEventListener('gesturechange', preventPinchZoom, { passive: false });
  document.addEventListener('gestureend', preventPinchZoom, { passive: false });
  document.addEventListener(
    'touchmove',
    (event: TouchEvent) => {
      if (event.touches.length > 1) {
        event.preventDefault();
      }
    },
    { passive: false }
  );
}

// PWA Service Worker Registration (always revalidate sw.js with server)
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((registration) => {
        console.log('PWA ServiceWorker active:', registration.scope);
        registration.update().catch(() => {});
      })
      .catch((error) => {
        console.error('ServiceWorker registration error:', error);
      });
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HelmetProvider>
      <App />
    </HelmetProvider>
  </StrictMode>,
);
