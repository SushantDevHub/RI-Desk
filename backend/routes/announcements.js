import express from 'express';
import {
  getAllAnnouncements,
  findAnnouncementById,
  addAnnouncement,
  updateAnnouncement,
  deleteAnnouncement,
} from '../utils/announcementStore.js';
import { authenticate, requireAdmin } from '../middleware/verifyToken.js';
import { parsePositiveInt } from '../utils/inputValidation.js';

const router = express.Router();

// -------------------------------------------------------------
// GET /api/announcements - Get active announcements for current user
// -------------------------------------------------------------
router.get('/', authenticate, (req, res) => {
  try {
    const all = getAllAnnouncements();
    const userRole = (req.user?.role || '').toLowerCase();

    // Filter to active announcements relevant to the user's audience
    const announcements = all.filter((item) => {
      if (item.status && item.status.toLowerCase() === 'inactive') {
        return false;
      }

      const aud = (item.audience || 'all').toLowerCase();
      if (userRole === 'admin') return true;
      if (aud === 'all') return true;
      if (userRole === 'employee' && (aud === 'employees' || aud === 'internal')) return true;
      if (userRole === 'client' && aud === 'clients') return true;
      return false;
    });

    return res.json({ announcements });
  } catch (error) {
    console.error('Get announcements error:', error);
    return res.status(500).json({ error: 'Failed to load announcements.' });
  }
});

// -------------------------------------------------------------
// GET /api/announcements/admin - Admin view of all announcements
// -------------------------------------------------------------
router.get('/admin', requireAdmin, (req, res) => {
  try {
    const announcements = getAllAnnouncements();
    return res.json({ announcements });
  } catch (error) {
    console.error('Admin get announcements error:', error);
    return res.status(500).json({ error: 'Failed to load announcements.' });
  }
});

// -------------------------------------------------------------
// POST /api/announcements - Publish a new announcement (Admin only)
// -------------------------------------------------------------
router.post('/', requireAdmin, (req, res) => {
  try {
    const { title, category, audience, priority, content, status } = req.body || {};

    if (typeof content !== 'string') {
      return res.status(400).json({ error: 'Announcement content is required.' });
    }
    if (title !== undefined && title !== null && typeof title !== 'string') {
      return res.status(400).json({ error: 'Announcement title must be a text string.' });
    }

    const trimmedContent = content.trim();
    const trimmedTitle = (typeof title === 'string' && title.trim() ? title : trimmedContent).trim();

    if (!trimmedContent) {
      return res.status(400).json({ error: 'Announcement content is required.' });
    }
    if (trimmedContent.length > 2000) {
      return res.status(400).json({ error: 'Announcement content cannot exceed 2000 characters.' });
    }
    if (!trimmedTitle) {
      return res.status(400).json({ error: 'Announcement title is required.' });
    }
    if (trimmedTitle.length > 200) {
      return res.status(400).json({ error: 'Announcement title cannot exceed 200 characters.' });
    }

    const newAnnouncement = {
      id: Date.now(),
      title: trimmedTitle,
      category: category || 'General',
      audience: audience || 'All',
      priority: priority || 'Normal',
      content: trimmedContent,
      status: status || 'Active',
      author: req.user?.name || req.user?.mobileNumber || 'Admin',
      authorRole: req.user?.role || 'admin',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const saved = addAnnouncement(newAnnouncement);
    return res.status(201).json({
      message: 'Announcement published successfully.',
      announcement: saved,
    });
  } catch (error) {
    console.error('Create announcement error:', error);
    return res.status(500).json({ error: 'Failed to publish announcement.' });
  }
});

// -------------------------------------------------------------
// PUT /api/announcements/:id - Update an announcement (Admin only)
// -------------------------------------------------------------
router.put('/:id', requireAdmin, (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid announcement ID.' });
    }
    const existing = findAnnouncementById(id);
    if (!existing) {
      return res.status(404).json({ error: 'Announcement not found.' });
    }

    const { title, category, audience, priority, content, status } = req.body || {};

    const updates = {};
    if (title !== undefined) {
      if (typeof title !== 'string' || !title.trim() || title.trim().length > 200) {
        return res.status(400).json({ error: 'Announcement title must be between 1 and 200 characters.' });
      }
      updates.title = title.trim();
    }
    if (category !== undefined) updates.category = String(category || 'General').slice(0, 60);
    if (audience !== undefined) updates.audience = String(audience || 'All').slice(0, 60);
    if (priority !== undefined) updates.priority = String(priority || 'Normal').slice(0, 30);
    if (content !== undefined) {
      if (typeof content !== 'string' || !content.trim() || content.trim().length > 2000) {
        return res.status(400).json({ error: 'Announcement content must be between 1 and 2000 characters.' });
      }
      updates.content = content.trim();
    }
    if (status !== undefined) updates.status = String(status || 'Active').slice(0, 30);

    const updated = updateAnnouncement(id, updates);
    return res.json({
      message: 'Announcement updated successfully.',
      announcement: updated,
    });
  } catch (error) {
    console.error('Update announcement error:', error);
    return res.status(500).json({ error: 'Failed to update announcement.' });
  }
});

// -------------------------------------------------------------
// PATCH /api/announcements/:id/toggle-status - Toggle Active / Inactive
// -------------------------------------------------------------
router.patch('/:id/toggle-status', requireAdmin, (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid announcement ID.' });
    }
    const existing = findAnnouncementById(id);
    if (!existing) {
      return res.status(404).json({ error: 'Announcement not found.' });
    }

    const nextStatus = existing.status === 'Active' ? 'Inactive' : 'Active';
    const updated = updateAnnouncement(id, { status: nextStatus });

    return res.json({
      message: `Announcement marked as ${nextStatus}.`,
      announcement: updated,
    });
  } catch (error) {
    console.error('Toggle announcement status error:', error);
    return res.status(500).json({ error: 'Failed to toggle status.' });
  }
});

// -------------------------------------------------------------
// DELETE /api/announcements/:id - Delete an announcement (Admin only)
// -------------------------------------------------------------
router.delete('/:id', requireAdmin, (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid announcement ID.' });
    }
    const existing = findAnnouncementById(id);
    if (!existing) {
      return res.status(404).json({ error: 'Announcement not found.' });
    }

    deleteAnnouncement(id);
    return res.json({ message: 'Announcement deleted successfully.' });
  } catch (error) {
    console.error('Delete announcement error:', error);
    return res.status(500).json({ error: 'Failed to delete announcement.' });
  }
});

export default router;
