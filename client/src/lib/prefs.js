import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import i18n from './i18n';

const media = window.matchMedia('(prefers-color-scheme: dark)');

const isDark = (theme) => theme === 'dark' || (theme === 'system' && media.matches);

export function applyTheme(theme) {
  const dark = isDark(theme);
  document.documentElement.classList.toggle('dark', dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0f1915' : '#2d5b45');
}

/**
 * Ganti terang/gelap dengan pudar silang halus (View Transition, di GPU) di semua dashboard.
 * Bila tampilan tidak berubah (mis. pilih "Ikuti perangkat" yang hasilnya sama), browser lama,
 * atau prefers-reduced-motion: langsung diterapkan tanpa animasi.
 */
function applyThemeAnimated(theme) {
  const root = document.documentElement;
  const changes = isDark(theme) !== root.classList.contains('dark');
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (!changes || !document.startViewTransition || reduce) return applyTheme(theme);
  root.classList.add('theme-vt');
  const vt = document.startViewTransition(() => applyTheme(theme));
  vt.finished.finally(() => root.classList.remove('theme-vt'));
}

export const usePrefs = create(
  persist(
    (set) => ({
      // Default terang untuk semua dashboard; pengguna bisa memilih gelap atau ikuti perangkat.
      theme: 'light', // light | dark | system
      lang: 'id',
      setTheme: (theme) => {
        applyThemeAnimated(theme);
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

media.addEventListener('change', () => applyThemeAnimated(usePrefs.getState().theme));

// Sinkron antar tab: tema/bahasa yang dipilih di satu tab (mis. dashboard driver) langsung dipakai tab lain
// di alamat yang sama. Tanpa ini, tab lain yang masih menyimpan pilihan lama akan menimpanya saat ia
// menyimpan pengaturan (mis. ganti bahasa), sehingga pilihan tema terlihat hilang setelah dimuat ulang.
window.addEventListener('storage', (e) => {
  if (e.key !== 'iqra-prefs' || !e.newValue) return;
  try {
    const next = JSON.parse(e.newValue).state || {};
    const cur = usePrefs.getState();
    if (next.theme && next.theme !== cur.theme) {
      applyThemeAnimated(next.theme);
      usePrefs.setState({ theme: next.theme });
    }
    if (next.lang && next.lang !== cur.lang) {
      i18n.changeLanguage(next.lang);
      document.documentElement.lang = next.lang;
      usePrefs.setState({ lang: next.lang });
    }
  } catch {
    /* data rusak: abaikan */
  }
});
