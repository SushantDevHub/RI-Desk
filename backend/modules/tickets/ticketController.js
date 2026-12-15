import {
  raiseNewTicket,
  getPublicTicketByTrackingToken,
  addPublicCommentByTrackingToken,
} from './ticketService.js';
import { getAllCategories } from '../../utils/categoryStore.js';
import { findActiveCategoryByName, validateRaiseTicket } from './ticketValidation.js';

function resolvePublicAppUrl(req) {
  const configured = String(process.env.PUBLIC_APP_URL || '').trim().replace(/\/+$/, '');
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured;
  }

  const originHeader = String(req.headers?.origin || '').trim().replace(/\/+$/, '');
  if (originHeader && /^https?:\/\//i.test(originHeader)) {
    try {
      const parsed = new URL(originHeader);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return `${parsed.protocol}//${parsed.host}`;
      }
    } catch {
      // Ignore malformed origin header
    }
  }

  const firstAllowed = String(process.env.ALLOWED_ORIGINS || 'http://localhost:5173')
    .split(',')[0]
    .trim()
    .replace(/\/+$/, '');
  return /^https?:\/\//i.test(firstAllowed) ? firstAllowed : 'http://localhost:5173';
}

/**
 * Controller handler for raising a public ticket.
 * POST /api/tickets/raise
 */
export async function raiseTicketController(req, res) {
  try {
    const categories = await getAllCategories();
    const categoryMaster = findActiveCategoryByName(categories, req.body?.category);
    if (!categoryMaster) {
      const errors = {
        category: 'Please select an active category from Category Master.',
      };
      return res.status(400).json({
        success: false,
        error: errors.category,
        errors,
      });
    }

    const { isValid, errors, data } = validateRaiseTicket(req.body, categoryMaster);

    if (!isValid) {
      return res.status(400).json({
        success: false,
        error: 'Please fix the errors below before submitting.',
        errors,
      });
    }

    const { ticket, secretCode, trackingPath, trackingUrl, trackingExpiresAt, deliveryStatus } =
      await raiseNewTicket(data, { publicAppUrl: resolvePublicAppUrl(req) });

    res.setHeader('Cache-Control', 'no-store');
    return res.status(201).json({
      success: true,
      message: `Ticket raised successfully! Your Ticket ID is #${ticket.id}.`,
      ticketId: ticket.id,
      ticket,
      secretCode,
      trackingCode: secretCode,
      trackingPath,
      trackingUrl,
      trackingExpiresAt,
      deliveryStatus,
    });
  } catch (error) {
    console.error('Error in raiseTicketController:', error);
    return res.status(500).json({
      success: false,
      error: 'An internal error occurred while raising the ticket. Please try again.',
    });
  }
}

/**
 * Controller handler for public ticket access via 48-char tracking secret code.
 * GET /api/tickets/track/:token
 */
export async function getTrackedTicketController(req, res) {
  try {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');

    const result = await getPublicTicketByTrackingToken(req.params.token);
    if (!result.valid) {
      return res.status(result.statusCode || 400).json({
        success: false,
        code: result.code,
        error: result.error,
      });
    }

    return res.json({
      success: true,
      ticket: result.ticket,
    });
  } catch (error) {
    console.error('Error in getTrackedTicketController:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to load ticket tracking details.',
    });
  }
}

/**
 * Controller handler for adding a client comment via tracking URL.
 * POST /api/tickets/track/:token/comments
 */
export async function addTrackedTicketCommentController(req, res) {
  try {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');

    const result = await addPublicCommentByTrackingToken(req.params.token, req.body);
    if (!result.valid) {
      return res.status(result.statusCode || 400).json({
        success: false,
        code: result.code,
        error: result.error,
      });
    }

    return res.status(201).json({
      success: true,
      message: 'Comment added successfully.',
      comment: result.comment,
    });
  } catch (error) {
    console.error('Error in addTrackedTicketCommentController:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to save your comment. Please try again.',
    });
  }
}
