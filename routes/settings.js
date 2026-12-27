import { Router } from 'express';
import * as settings from '../controllers/settings.js';
import { requireSession } from '../services/session.js';

const router = Router();
router.use(requireSession());
router.get('/', settings.get);
router.put('/', settings.put);
router.post('/groups', settings.createGroup);
router.put('/groups/order', settings.orderGroups);
router.put('/groups/:id', settings.renameGroup);
router.delete('/groups/:id', settings.deleteGroup);
router.get('/backup', settings.backupData);
router.post('/backup', settings.backupStore);
router.post('/restore', settings.backupRestore);
export default router;
