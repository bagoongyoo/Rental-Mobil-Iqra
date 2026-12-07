import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import i18n from './i18n';

const media = window.matchMedia('(prefers-color-scheme: dark)');

export function applyTheme(theme) {
  const dark = theme === 'dark' || (theme === 'system' && media.matches);
  document.documentElement.classList.toggle('dark', dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#020617' : '#0b6b55');
}

export const usePrefs = create(
  persist(
    (set) => ({
      // Default terang untuk semua dashboard; pengguna bisa memilih gelap atau ikuti perangkat.
      theme: 'light', // light | dark | system
      lang: 'id',
      setTheme: (theme) => {
        applyTheme(theme);
        set({ theme });
      },
      setLang: (lang) => {
        const apply = () => {
          i18n.changeLanguage(lang);
          document.documentElement.lang = lang;
          set({ lang });
        };
        // Transisi hanya pada teks: huruf memudar, bahasa berganti, huruf muncul lagi.
        // Ikon, gambar, latar, dan tata letak tidak ikut memudar.
        const root = document.documentElement;
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || root.classList.contains('lang-switch')) return apply();
        root.classList.add('lang-switch', 'lang-out');
        setTimeout(() => {
          apply();
          root.classList.remove('lang-out');
          setTimeout(() => root.classList.remove('lang-switch'), 280);
        }, 140);
      },
    }),
    {
      name: 'iqra-prefs',
      // v1: default berubah dari 'system' ke 'light'. Data lama 'system' adalah default lama (bukan pilihan), jadi diubah ke terang.
      version: 1,
      migrate: (state, version) => (version < 1 && state?.theme === 'system' ? { ...state, theme: 'light' } : state),
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        applyTheme(state.theme);
        i18n.changeLanguage(state.lang);
        document.documentElement.lang = state.lang;
      },
    },
  ),
);

media.addEventListener('change', () => applyTheme(usePrefs.getState().theme));
