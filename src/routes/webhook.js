import express from 'express';
import { verifySignature } from '../middlewares/verifySignature.js';
import { handleWebhookGet, handleWebhookPost } from '../handlers/messageHandler.js';

const router = express.Router();

// GET /webhook - Verification endpoint (Meta never signs this request)
router.get('/', handleWebhookGet);

// POST /webhook - Receive messages (signed with X-Hub-Signature-256)
router.post('/', verifySignature, handleWebhookPost);

export default router;
