// Leaflet dari paket npm (di-bundle bersama aplikasi), BUKAN dari CDN unpkg.
// Dengan begitu Content-Security-Policy tidak perlu mengizinkan domain luar untuk skrip/style peta.
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';

// Saat di-bundle, Leaflet tidak bisa menebak lokasi gambar ikon marker bawaan dari CSS-nya,
// jadi path ikon diisi manual dengan file hasil build (domain sendiri).
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({ iconUrl: markerIcon, iconRetinaUrl: markerIcon2x, shadowUrl: markerShadow });

export const OSM_TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
export const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

/** Teks dari data pengguna yang masuk ke HTML popup Leaflet wajib di-escape (cegah XSS). */
export const escapeHtml = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export default L;
