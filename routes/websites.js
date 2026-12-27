import { Router } from 'express';
import * as sites from '../controllers/websites.js';
import { requireSession } from '../services/session.js';

const router = Router();
router.use(requireSession()); // Mọi đường dẫn bên dưới đều cần mở khóa.
router.get('/', sites.list);
router.post('/', sites.create);
router.put('/order', sites.order);
router.post('/import', sites.importList);
router.post('/icons', sites.uploadIcon);
router.get('/icons/:id', sites.getIcon);
router.get('/:id/credential', sites.credential);
router.put('/:id', sites.update);
router.delete('/:id', sites.remove);
export default router;
