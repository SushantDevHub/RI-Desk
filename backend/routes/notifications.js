import express from 'express';
import {
  getNotificationsForUser,
  getUnreadCountForUser,
  getChannelNotificationsForUser,
  getChannelUnreadCountForUser,
  isChannelNotification,
  isChannelRecipient,
  createChannelNotification,
  findNotificationById,
  isUserRecipient,
  markNotificationRead,
  markAllNotificationsRead,
  deleteNotification,
  sendMobileNotification,
  getMobileNotificationsHistory,
  deleteMobileNotification,
} from '../utils/notificationStore.js';
import { authenticate, requireAdmin } from '../middleware/verifyToken.js';
import { isSafeStringId } from '../utils/inputValidation.js';
import { recordEmployeeTicketActionById } from '../modules/tickets/inactivityMonitorService.js';

const router = express.Router();

// GET /api/notifications - List notifications for current user + unread count
router.get('/', authenticate, (req, res) => {
  try {
    const userId = req.user.id;
    const userRole = req.user.role || 'employee';
    const notifications = getNotificationsForUser(userId, userRole);
    const unreadCount = getUnreadCountForUser(userId, userRole);

    const whatsappNotifications = getChannelNotificationsForUser(userId, userRole, 'whatsapp');
    const whatsappUnreadCount = getChannelUnreadCountForUser(userId, userRole, 'whatsapp');
    const emailNotifications = getChannelNotificationsForUser(userId, userRole, 'email');
    const emailUnreadCount = getChannelUnreadCountForUser(userId, userRole, 'email');

    return res.json({
      notifications,
      unreadCount,
      whatsappNotifications,
      whatsappUnreadCount,
      emailNotifications,
      emailUnreadCount,
    });
  } catch (error) {
    console.error('Fetch notifications error:', error);
    return res.status(500).json({ error: 'Failed to fetch notifications.' });
  }
});

// POST /api/notifications/channel - Log a WhatsApp or Email notification
router.post('/channel', authenticate, async (req, res) => {
  try {
    const {
      channel,
      ticketId = null,
      ticketNumber = null,
      ticketSubject = '',
      title = '',
      message = '',
      contactInfo = '',
      clientName = '',
      recipientId = null,
      recipientName = 'Admin',
      recipientRole = '',
    } = req.body || {};

    const normChannel = String(channel || '').trim().toLowerCase();
    if (normChannel !== 'whatsapp' && normChannel !== 'email') {
      return res.status(400).json({ error: 'Valid channel ("whatsapp" or "email") is required.' });
    }

    const isAdminSender = String(req.user.role || '').toLowerCase() === 'admin';
    const targetRole = String(recipientRole || '').trim().toLowerCase();
    if (!isAdminSender && targetRole && targetRole !== 'admin') {
      return res.status(403).json({ error: 'Admin access required to notify other users via channel.' });
    }

    const notification = createChannelNotification({
      channel: normChannel,
      senderId: req.user.id,
      senderName: req.user.name || 'Team Member',
      senderRole: req.user.role || 'employee',
      recipientId,
      recipientName: String(recipientName || 'Admin').slice(0, 100),
      recipientRole: isAdminSender ? targetRole : 'admin',
      ticketId,
      ticketNumber,
      ticketSubject: String(ticketSubject || '').slice(0, 200),
      title: String(title || '').slice(0, 200),
      message: String(message || '').slice(0, 1000),
      contactInfo: String(contactInfo || '').slice(0, 150),
      clientName: String(clientName || '').slice(0, 150),
    });

    if (ticketId && isSafeStringId(ticketId) && String(req.user.role || '').toLowerCase() === 'employee') {
      await recordEmployeeTicketActionById(
        ticketId,
        req.user,
        `Sent ${normChannel === 'whatsapp' ? 'WhatsApp' : 'Email'} query`
      );
    }

    return res.status(201).json({
      success: true,
      notification,
    });
  } catch (error) {
    console.error('Create channel notification error:', error);
    return res.status(500).json({ error: 'Failed to record notification.' });
  }
});

// POST /api/notifications/send-mobile - Dispatch mobile push notification (Admin only)
router.post('/send-mobile', requireAdmin, (req, res) => {
  try {
    const {
      target = 'All Users',
      targetId = null,
      targetName = null,
      title = '',
      message = '',
      priority = 'Normal',
      ticketId = null,
      ticketNumber = null,
    } = req.body || {};

    if (!message || !String(message).trim()) {
      return res.status(400).json({ error: 'Notification message is required.' });
    }
    if (String(message).trim().length > 1000 || String(title || '').trim().length > 200) {
      return res.status(400).json({ error: 'Title (max 200) or message (max 1000) is too long.' });
    }

    const senderId = req.user.id;
    const senderName = req.user.name || 'Admin User';
    const senderRole = req.user.role || 'admin';

    const result = sendMobileNotification({
      target,
      targetId,
      targetName,
      title: String(title || '').trim(),
      message: String(message || '').trim(),
      priority,
      senderId,
      senderName,
      senderRole,
      ticketId,
      ticketNumber,
    });

    const history = getMobileNotificationsHistory();

    return res.json({
      success: true,
      message: `Mobile push notification dispatched successfully to ${target}!`,
      notification: result.broadcast,
      inAppNotification: result.inAppNotification,
      history,
    });
  } catch (error) {
    console.error('Send mobile notification error:', error);
    return res.status(500).json({
      error: 'Failed to dispatch mobile notification.',
    });
  }
});

// GET /api/notifications/mobile-history - Fetch dispatch history (Admin only)
router.get('/mobile-history', requireAdmin, (req, res) => {
  try {
    const history = getMobileNotificationsHistory();
    return res.json({
      success: true,
      history,
    });
  } catch (error) {
    console.error('Fetch mobile history error:', error);
    return res.status(500).json({ error: 'Failed to load dispatch history.' });
  }
});

// DELETE /api/notifications/mobile-history/:id - Delete entry from history (Admin only)
router.delete('/mobile-history/:id', requireAdmin, (req, res) => {
  try {
    const { id } = req.params;
    if (!isSafeStringId(id)) {
      return res.status(400).json({ error: 'Invalid notification ID.' });
    }
    const deleted = deleteMobileNotification(id);
    if (!deleted) {
      return res.status(404).json({ error: 'Notification entry not found.' });
    }
    const history = getMobileNotificationsHistory();
    return res.json({
      success: true,
      message: 'Notification removed from dispatch history.',
      history,
    });
  } catch (error) {
    console.error('Delete mobile history error:', error);
    return res.status(500).json({ error: 'Failed to delete history item.' });
  }
});

// PATCH /api/notifications/:id/read - Mark single notification as read (authorized recipient or Admin)
router.patch('/:id/read', authenticate, (req, res) => {
  try {
    const userId = req.user.id;
    const userRole = req.user.role || 'employee';
    const isAdminUser = String(userRole).toLowerCase() === 'admin';
    const notificationId = req.params.id;
    if (!isSafeStringId(notificationId)) {
      return res.status(400).json({ error: 'Invalid notification ID.' });
    }

    const existing = findNotificationById(notificationId);
    if (!existing) {
      return res.status(404).json({ error: 'Notification not found.' });
    }

    const isChNotif =
      isChannelNotification(existing, 'whatsapp') || isChannelNotification(existing, 'email');
    const canAccess = isChNotif
      ? isChannelRecipient(existing, userId, userRole)
      : isUserRecipient(existing, userId, userRole);

    if (!canAccess) {
      return res.status(403).json({ error: 'Access denied for this notification.' });
    }

    const updated = markNotificationRead(notificationId, userId);
    const unreadCount = getUnreadCountForUser(userId, userRole);
    const whatsappUnreadCount = getChannelUnreadCountForUser(userId, userRole, 'whatsapp');
    const emailUnreadCount = getChannelUnreadCountForUser(userId, userRole, 'email');

    return res.json({
      success: true,
      notification: updated,
      unreadCount,
      whatsappUnreadCount,
      emailUnreadCount,
    });
  } catch (error) {
    console.error('Mark notification read error:', error);
    return res.status(500).json({ error: 'Failed to mark notification read.' });
  }
});

// POST /api/notifications/mark-all-read - Mark all notifications (or a channel) as read
router.post('/mark-all-read', authenticate, (req, res) => {
  try {
    const userId = req.user.id;
    const userRole = req.user.role || 'employee';
    const rawChannel = req.body?.channel || req.query?.channel || null;
    const channel =
      rawChannel && ['whatsapp', 'email'].includes(String(rawChannel).toLowerCase())
        ? String(rawChannel).toLowerCase()
        : null;

    const count = markAllNotificationsRead(userId, userRole, channel);
    const unreadCount = getUnreadCountForUser(userId, userRole);
    const whatsappUnreadCount = getChannelUnreadCountForUser(userId, userRole, 'whatsapp');
    const emailUnreadCount = getChannelUnreadCountForUser(userId, userRole, 'email');

    return res.json({
      success: true,
      markedCount: count,
      unreadCount,
      whatsappUnreadCount,
      emailUnreadCount,
    });
  } catch (error) {
    console.error('Mark all read error:', error);
    return res.status(500).json({ error: 'Failed to mark all as read.' });
  }
});

// DELETE /api/notifications/:id - Delete single notification (Admin or owner only)
router.delete('/:id', authenticate, (req, res) => {
  try {
    const userId = req.user.id;
    const userRole = req.user.role || 'employee';
    const notificationId = req.params.id;
    if (!isSafeStringId(notificationId)) {
      return res.status(400).json({ error: 'Invalid notification ID.' });
    }

    const result = deleteNotification(notificationId, userId, userRole);
    if (!result.deleted) {
      if (result.reason === 'forbidden') {
        return res.status(403).json({ error: 'Access denied to delete this notification.' });
      }
      return res.status(404).json({ error: 'Notification not found.' });
    }

    const unreadCount = getUnreadCountForUser(userId, userRole);
    const whatsappUnreadCount = getChannelUnreadCountForUser(userId, userRole, 'whatsapp');
    const emailUnreadCount = getChannelUnreadCountForUser(userId, userRole, 'email');

    return res.json({
      success: true,
      unreadCount,
      whatsappUnreadCount,
      emailUnreadCount,
    });
  } catch (error) {
    console.error('Delete notification error:', error);
    return res.status(500).json({ error: 'Failed to delete notification.' });
  }
});

export default router;
