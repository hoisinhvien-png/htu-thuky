import { Router } from 'express';
import * as secretary from '../controllers/secretary.js';
import { requireSession } from '../services/session.js';

const router = Router();
router.get('/cron', secretary.cron); // Tự kiểm tra CRON_SECRET.
router.use(requireSession());
router.get('/tasks', secretary.list);
router.post('/parse', secretary.parse);
router.post('/tasks', secretary.create);
router.put('/tasks/:id', secretary.update);
router.put('/tasks/:id/status', secretary.status);
router.put('/tasks/:id/response', secretary.respond);
router.delete('/tasks/:id', secretary.remove);
router.get('/badge', secretary.badge);
router.get('/report', secretary.report);
router.get('/mail', secretary.mailStatus);
router.post('/mail', secretary.mailStart);
router.post('/mail/confirm', secretary.mailConfirm);
router.delete('/mail', secretary.mailStop);
export default router;
