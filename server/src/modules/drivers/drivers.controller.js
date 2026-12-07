const driversService = require('./drivers.service');

/**
 * POST /api/drivers/register
 */
async function register(req, res, next) {
  try {
    const driver = await driversService.registerDriver(req.body, req.files);
    return res.status(201).json({
      success: true,
      message: 'Pendaftaran driver berhasil dikirim. Akun Anda akan aktif setelah disetujui oleh Admin.',
      data: driver,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * POST /api/drivers/login
 */
async function login(req, res, next) {
  try {
    const result = await driversService.loginDriver(req.body);
    return res.status(200).json({
      success: true,
      message: 'Login driver berhasil.',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/drivers
 */
async function listDrivers(req, res, next) {
  try {
    const drivers = await driversService.listAllDrivers(req.query);
    return res.status(200).json({
      success: true,
      data: drivers,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * PATCH /api/drivers/:id/approval
 */
async function approveDriver(req, res, next) {
  try {
    const { status, rejectionReason } = req.body;
    const updated = await driversService.updateDriverApproval(req.params.id, {
      status,
      rejectionReason,
    });
    return res.status(200).json({
      success: true,
      message: `Status persetujuan driver berhasil diperbarui menjadi ${status}.`,
      data: updated,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/drivers/me
 */
async function getMyProfile(req, res, next) {
  try {
    const profile = await driversService.getMyDriverProfile(req.user.id);
    return res.status(200).json({
      success: true,
      data: profile,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/drivers/me/tasks
 */
async function getMyTasks(req, res, next) {
  try {
    const filter = req.query.filter || 'today';
    const tasks = await driversService.getDriverTasks(req.user.id, filter);
    return res.status(200).json({
      success: true,
      data: tasks,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * PATCH /api/drivers/me/ready
 */
async function setReadyStatus(req, res, next) {
  try {
    const profile = await driversService.updateReadyStatus(req.user.id, req.body);
    return res.status(200).json({
      success: true,
      message: profile.isReady ? 'Status driver: Siap Jalan (GPS Aktif)' : 'Status driver: Nonaktif',
      data: profile,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * PATCH /api/drivers/me/tasks/:orderId/start
 */
async function startTask(req, res, next) {
  try {
    const updatedOrder = await driversService.startTask(req.user.id, req.params.orderId, req.body);
    const isSelfDrive = updatedOrder?.serviceType === 'SELF_DRIVE';
    return res.status(200).json({
      success: true,
      message: isSelfDrive
        ? 'Pengantaran lepas kunci dimulai. Lakukan foto serah terima kunci setibanya di lokasi client.'
        : 'Tugas berhasil dimulai. Pengiriman lokasi GPS berkala aktif.',
      data: updatedOrder,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * PATCH /api/drivers/me/tasks/:orderId/complete
 */
async function completeTask(req, res, next) {
  try {
    const updatedOrder = await driversService.completeTask(req.user.id, req.params.orderId, req.body);
    return res.status(200).json({
      success: true,
      message: 'Tugas selesai. Terima kasih!',
      data: updatedOrder,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/drivers/me/photo
 */
async function getMyPhoto(req, res, next) {
  try {
    const filePath = await driversService.getDriverProfilePhotoPath(req.user.id);
    res.set('Cache-Control', 'private, no-store');
    return res.type('image/webp').sendFile(filePath);
  } catch (error) {
    return next(error);
  }
}

/**
 * POST /api/drivers/me/tasks/:orderId/condition-photos
 */
async function uploadConditionPhotos(req, res, next) {
  try {
    const metadata = await driversService.saveConditionPhotos(
      req.user.id,
      req.params.orderId,
      req.files,
      { notes: req.body?.notes }
    );
    return res.status(201).json({
      success: true,
      message: `4 foto kondisi fisik untuk Order #${metadata.orderCode} berhasil disimpan.`,
      data: metadata,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/drivers/me/tasks/:orderId/condition-photos
 */
async function getConditionPhotos(req, res, next) {
  try {
    const metadata = await driversService.getConditionPhotos(req.user, req.params.orderId);
    return res.status(200).json({
      success: true,
      data: metadata,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/drivers/me/tasks/:orderId/condition-photos/:slot
 */
async function getConditionPhotoFile(req, res, next) {
  try {
    const filePath = await driversService.getConditionPhotoFilePath(
      req.user,
      req.params.orderId,
      req.params.slot
    );
    res.set('Cache-Control', 'private, no-store');
    return res.type('image/webp').sendFile(filePath);
  } catch (error) {
    return next(error);
  }
}

// ---------- Absen driver (masuk pool → jemput → pulang pool) ----------

/** GET /api/drivers/me/tasks/:orderId/attendance — driver yang ditugaskan atau admin */
async function getOrderAttendance(req, res, next) {
  try {
    return res.json({ success: true, data: await driversService.getOrderAttendance(req.user, req.params.orderId) });
  } catch (error) {
    return next(error);
  }
}

/** POST /api/drivers/me/tasks/:orderId/attendance (multipart: type, photo, lat, lng, accuracy, notes) */
async function recordAttendance(req, res, next) {
  try {
    const data = await driversService.recordAttendance(req.user.id, req.params.orderId, req.body, req.file);
    return res.status(201).json({ success: true, message: 'Absen tersimpan dan menunggu verifikasi admin.', data });
  } catch (error) {
    return next(error);
  }
}

/** POST /api/drivers/me/tasks/:orderId/attendance/condition (multipart: photo, odometerKm, notes) */
async function recordCheckInCondition(req, res, next) {
  try {
    const data = await driversService.recordCheckInCondition(req.user.id, req.params.orderId, req.body, req.file);
    return res.status(201).json({ success: true, message: 'Foto kondisi mobil tersimpan.', data });
  } catch (error) {
    return next(error);
  }
}

/** GET /api/drivers/attendance/:id/photo?kind=face|condition — pemilik absen atau admin */
async function getAttendancePhoto(req, res, next) {
  try {
    const kind = req.query.kind === 'condition' ? 'condition' : 'face';
    const filePath = await driversService.getAttendancePhotoPath(req.user, req.params.id, kind);
    res.set('Cache-Control', 'private, no-store');
    return res.type('image/webp').sendFile(filePath);
  } catch (error) {
    return next(error);
  }
}

/** GET /api/drivers/attendance?status=PENDING|APPROVED|REJECTED|ALL&type=&driverId= — admin */
async function listAttendance(req, res, next) {
  try {
    return res.json({ success: true, data: await driversService.listAttendanceForAdmin(req.query) });
  } catch (error) {
    return next(error);
  }
}

/** PATCH /api/drivers/attendance/:id/review { status, reviewNote } — admin */
async function reviewAttendance(req, res, next) {
  try {
    const data = await driversService.reviewAttendance(req.user.id, req.params.id, req.body || {});
    return res.json({ success: true, message: data.status === 'APPROVED' ? 'Absen disetujui.' : 'Absen ditolak.', data });
  } catch (error) {
    return next(error);
  }
}

/** GET /api/drivers/:id/photo — foto profil driver untuk pembanding verifikasi absen (admin) */
async function getDriverPhotoForAdmin(req, res, next) {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, message: 'ID driver tidak valid.' });
    const filePath = await driversService.getDriverProfilePhotoPath(id);
    res.set('Cache-Control', 'private, no-store');
    return res.type('image/webp').sendFile(filePath);
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  getOrderAttendance,
  recordAttendance,
  recordCheckInCondition,
  getAttendancePhoto,
  listAttendance,
  reviewAttendance,
  getDriverPhotoForAdmin,
  register,
  login,
  listDrivers,
  approveDriver,
  getMyProfile,
  getMyPhoto,
  getMyTasks,
  setReadyStatus,
  startTask,
  completeTask,
  uploadConditionPhotos,
  getConditionPhotos,
  getConditionPhotoFile,
};
