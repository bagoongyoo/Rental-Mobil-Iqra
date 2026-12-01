// Satu-satunya pembuat error HTTP untuk semua modul.
// Error handler global (middleware/security.js) membaca statusCode dan details.
function httpError(statusCode, message, details) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (details) err.details = details;
  return err;
}

module.exports = { httpError };
