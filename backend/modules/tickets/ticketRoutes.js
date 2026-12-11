import express from 'express';
import {
  raiseTicketController,
  getTrackedTicketController,
  addTrackedTicketCommentController,
} from './ticketController.js';
import {
  raiseTicketRateLimiter,
  trackTicketReadLimiter,
  trackTicketCommentLimiter,
} from './rateLimiter.js';

const router = express.Router();

/**
 * Public route to raise a support ticket.
 * Accessible without login with validation and rate limiting.
 *
 * Endpoint: POST /api/tickets/raise
 */
router.post('/raise', raiseTicketRateLimiter, raiseTicketController);

/**
 * Public routes for tracking a ticket and posting client comments
 * using a 48-character secret code (no login required).
 */
router.get('/track/:token', trackTicketReadLimiter, getTrackedTicketController);
router.post('/track/:token/comments', trackTicketCommentLimiter, addTrackedTicketCommentController);

export default router;
