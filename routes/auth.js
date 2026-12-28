import { Router } from 'express';
import * as auth from '../controllers/auth.js';
import { requireSession } from '../services/session.js';

const router = Router();
router.get('/status', auth.status);
router.post('/prelogin', auth.prelogin);
router.post('/available', auth.checkAvailable);
router.post('/register', auth.register);
router.post('/login', auth.login);
router.post('/recover', auth.recover);
router.post('/reset', requireSession('recovery'), auth.reset);
router.post('/logout', auth.logout);
router.get('/google', auth.googleStart);
router.get('/google/callback', auth.googleCallback);

router.use(requireSession()); // Từ đây trở xuống đều cần đăng nhập.
router.post('/ping', auth.ping);
router.post('/verify', auth.verify);
router.get('/keys', auth.keys);
router.post('/vault', auth.createVault);
router.post('/password', auth.changePassword);
router.post('/recovery', auth.changeRecovery);
router.put('/profile', auth.updateProfile);
router.delete('/google', auth.googleUnlink);
export default router;
