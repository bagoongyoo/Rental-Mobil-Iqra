// Aturan kata sandi di form (sengaja file terpisah dan ringan, tanpa data telepon).
/**
 * Atribut `pattern` kata sandi baru: 8–100 karakter, ada huruf dan angka.
 * Server (utils/password.js) juga menolak kata sandi umum & yang memuat email.
 */
export const PASSWORD_PATTERN = '(?=.*[A-Za-z])(?=.*\\d).{8,100}';
