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
        const apply = async () => {
          await i18n.changeLanguage(lang);
          document.documentElement.lang = lang;
          set({ lang });
          // Beri React waktu menampilkan teks baru sebelum browser mengambil gambar "sesudah".
          await new Promise((r) => setTimeout(r, 30));
        };
        // View Transition: browser memudarkan gambar sebelum → sesudah di GPU (halus, tidak patah-patah).
        // Bagian yang tidak berubah (ikon, latar, foto, logo) terlihat diam; hanya teks yang berganti.
        const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        if (!document.startViewTransition || reduce) return apply();
        document.startViewTransition(apply);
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
