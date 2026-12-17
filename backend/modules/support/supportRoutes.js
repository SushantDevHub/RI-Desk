import express from 'express';
import {
  authenticateClientSupport,
  requestClientOtpController,
  verifyClientOtpController,
  getClientProfileController,
  listClientTicketsController,
  getClientTicketDetailController,
  addClientTicketCommentController,
} from './supportController.js';
import {
  supportOtpRateLimiter,
  supportCommentLimiter,
} from '../tickets/rateLimiter.js';

const router = express.Router();

router.post('/auth/request-otp', supportOtpRateLimiter, requestClientOtpController);
router.post('/auth/verify-otp', supportOtpRateLimiter, verifyClientOtpController);

router.get('/me', authenticateClientSupport, getClientProfileController);
router.get('/tickets', authenticateClientSupport, listClientTicketsController);
router.get('/tickets/:id', authenticateClientSupport, getClientTicketDetailController);
router.post(
  '/tickets/:id/comments',
  authenticateClientSupport,
  supportCommentLimiter,
  addClientTicketCommentController
);

export default router;
