import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import './lib/i18n';
import './lib/prefs';
import { App } from './app/App';

// Setelah website di-update, file JS lama sudah tidak ada di server. Tab yang masih membuka
// versi lama akan gagal memuat halaman berikutnya; muat ulang sekali supaya mendapat versi baru.
window.addEventListener('vite:preloadError', (event) => {
  try {
    const last = Number(sessionStorage.getItem('iqra-reloaded-at') || 0);
    if (Date.now() - last < 10_000) return; // hindari muat ulang berulang
    sessionStorage.setItem('iqra-reloaded-at', String(Date.now()));
  } catch {
    /* sessionStorage diblokir: tetap muat ulang */
  }
  event.preventDefault();
  window.location.reload();
});

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
