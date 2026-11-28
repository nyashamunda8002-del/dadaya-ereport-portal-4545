import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Ensure no offline service worker or cached app shell remains active
if (typeof window !== 'undefined') {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .getRegistrations()
      .then((registrations) => {
        registrations.forEach((registration) => {
          registration.unregister();
        });
      })
      .catch(() => {});
  }
  if ('caches' in window) {
    caches
      .keys()
      .then((keys) => {
        keys.forEach((key) => {
          caches.delete(key);
        });
      })
      .catch(() => {});
  }
}

createRoot(document.getElementById('root')!).render(<App />);
