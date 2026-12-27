import { Router } from 'express';
import * as auth from '../controllers/auth.js';
import { requireSession } from '../services/session.js';

const router = Router();
router.get('/status', auth.status);
router.post('/setup', auth.setup);
router.post('/login', auth.login);
router.post('/recover', auth.recover);
router.post('/reset', requireSession('recovery'), auth.reset);
router.post('/logout', auth.logout);
router.post('/ping', requireSession(), auth.ping);
router.post('/verify', requireSession(), auth.verify);
router.get('/keys', requireSession(), auth.keys);
router.post('/password', requireSession(), auth.changePassword);
router.post('/recovery', requireSession(), auth.changeRecovery);
export default router;
