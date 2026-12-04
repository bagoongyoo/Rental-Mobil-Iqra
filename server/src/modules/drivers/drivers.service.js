// Modul driver (Dev 3). Dipecah per tanggung jawab; file ini meneruskan semua fungsi supaya
// pemanggil lama (controller, modul lain) tetap memakai require('./drivers.service').
module.exports = {
  ...require('./drivers.account.service'),
  ...require('./drivers.tasks.service'),
  ...require('./drivers.photos.service'),
  ...require('./drivers.attendance.service'),
};
