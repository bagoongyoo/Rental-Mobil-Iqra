const { Router } = require('express');
const controller = require('./auth.controller');
const { requireAuth } = require('../../middleware/auth.middleware');

const router = Router();

router.post('/register', controller.register);
router.post('/login', controller.login);
// 2FA admin (kode ke email): langkah kedua & kirim ulang
router.post('/login/verify', controller.verifyLogin);
router.post('/login/resend', controller.resendLoginCode);
router.get('/me', requireAuth, controller.me);

module.exports = router;
