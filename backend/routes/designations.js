import express from 'express';
import {
  slugifyDesignationTitle,
  getAllDesignations,
  findDesignationById,
  findDesignationConflict,
  addDesignation,
  updateDesignation,
  deleteDesignation,
} from '../utils/designationStore.js';
import { authenticate, requireAdmin } from '../middleware/verifyToken.js';
import { parsePositiveInt } from '../utils/inputValidation.js';

const router = express.Router();

function validateDesignationPayload(body = {}, { isUpdate = false } = {}) {
  const errors = {};
  const hasTitle = body.title !== undefined;

  if (!isUpdate || hasTitle) {
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title) {
      errors.title = 'Designation name is required.';
    } else if (title.length < 2 || title.length > 100) {
      errors.title = 'Designation name must be between 2 and 100 characters.';
    } else if (!slugifyDesignationTitle(title)) {
      errors.title = 'Designation name must include letters or numbers.';
    }
  }

  if (body.code !== undefined && body.code !== null) {
    if (typeof body.code !== 'string') {
      errors.code = 'Code must be a text string.';
    } else if (body.code.trim().length > 20) {
      errors.code = 'Code cannot exceed 20 characters.';
    }
  }

  if (body.department !== undefined && body.department !== null) {
    if (typeof body.department !== 'string') {
      errors.department = 'Department must be a text string.';
    } else if (body.department.trim().length > 60) {
      errors.department = 'Department cannot exceed 60 characters.';
    }
  }

  if (body.description !== undefined && body.description !== null) {
    if (typeof body.description !== 'string') {
      errors.description = 'Description must be a text string.';
    } else if (body.description.trim().length > 255) {
      errors.description = 'Description cannot exceed 255 characters.';
    }
  }

  if (
    body.status !== undefined &&
    !['active', 'inactive'].includes(String(body.status).trim().toLowerCase())
  ) {
    errors.status = 'Status must be active or inactive.';
  }

  return errors;
}

// GET /api/designations - Active designations for Employee creation/editing
router.get('/', authenticate, async (req, res) => {
  try {
    const all = await getAllDesignations();
    const designations = all.filter((d) => d.status !== 'inactive');
    return res.json({ designations });
  } catch (error) {
    console.error('Get designations error:', error);
    return res.status(500).json({ error: 'Failed to load designations.' });
  }
});

// GET /api/designations/admin - All designations (active & inactive) for Masters
router.get('/admin', requireAdmin, async (req, res) => {
  try {
    const designations = await getAllDesignations();
    return res.json({ designations });
  } catch (error) {
    console.error('Get admin designations error:', error);
    return res.status(500).json({ error: 'Failed to load designations.' });
  }
});

// POST /api/designations - Create a new designation (admin only)
router.post('/', requireAdmin, async (req, res) => {
  try {
    const errors = validateDesignationPayload(req.body, { isUpdate: false });
    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ error: Object.values(errors)[0], errors });
    }

    const title = String(req.body.title || '').trim();
    const conflict = await findDesignationConflict(title);
    if (conflict) {
      return res.status(409).json({
        error: `Designation "${conflict.title}" already exists.`,
      });
    }

    const created = await addDesignation({
      title,
      code: req.body.code,
      department: req.body.department,
      description: req.body.description,
      status:
        String(req.body.status || 'active').trim().toLowerCase() === 'inactive'
          ? 'inactive'
          : 'active',
      sortOrder: req.body.sortOrder,
      createdBy: req.user?.name || req.user?.mobileNumber || 'Admin',
    });

    return res.status(201).json({
      message: 'Designation created successfully.',
      designation: created,
    });
  } catch (error) {
    console.error('Create designation error:', error);
    return res.status(500).json({ error: 'Failed to create designation.' });
  }
});

// PUT /api/designations/:id - Update a designation (admin only)
router.put('/:id', requireAdmin, async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid designation ID.' });
    }
    const existing = await findDesignationById(id);
    if (!existing) {
      return res.status(404).json({ error: 'Designation not found.' });
    }

    const errors = validateDesignationPayload(req.body, { isUpdate: true });
    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ error: Object.values(errors)[0], errors });
    }

    if (req.body.title !== undefined) {
      const conflict = await findDesignationConflict(req.body.title, existing.id);
      if (conflict) {
        return res.status(409).json({
          error: `Designation "${conflict.title}" already exists.`,
        });
      }
    }

    const updates = {};
    if (req.body.title !== undefined) updates.title = String(req.body.title).trim();
    if (req.body.code !== undefined) updates.code = req.body.code;
    if (req.body.department !== undefined) updates.department = req.body.department;
    if (req.body.description !== undefined) updates.description = String(req.body.description).trim();
    if (req.body.status !== undefined) {
      updates.status =
        String(req.body.status).trim().toLowerCase() === 'inactive' ? 'inactive' : 'active';
    }
    if (req.body.sortOrder !== undefined) updates.sortOrder = req.body.sortOrder;

    const updated = await updateDesignation(existing.id, updates);
    return res.json({
      message: 'Designation updated successfully.',
      designation: updated,
    });
  } catch (error) {
    console.error('Update designation error:', error);
    return res.status(500).json({ error: 'Failed to update designation.' });
  }
});

// PATCH /api/designations/:id/status - Toggle designation status (admin only)
router.patch('/:id/status', requireAdmin, async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid designation ID.' });
    }
    const existing = await findDesignationById(id);
    if (!existing) {
      return res.status(404).json({ error: 'Designation not found.' });
    }

    const requested = req.body?.status
      ? String(req.body.status).trim().toLowerCase()
      : existing.status === 'active'
      ? 'inactive'
      : 'active';

    if (!['active', 'inactive'].includes(requested)) {
      return res.status(400).json({ error: 'Status must be active or inactive.' });
    }

    const updated = await updateDesignation(existing.id, { status: requested });
    return res.json({
      message: `Designation "${updated.title}" marked ${requested}.`,
      designation: updated,
    });
  } catch (error) {
    console.error('Toggle designation status error:', error);
    return res.status(500).json({ error: 'Failed to update designation status.' });
  }
});

// DELETE /api/designations/:id - Delete a designation (admin only)
router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid designation ID.' });
    }
    const removed = await deleteDesignation(id);
    if (!removed) {
      return res.status(404).json({ error: 'Designation not found.' });
    }

    return res.json({
      message: 'Designation deleted successfully.',
      designation: removed,
    });
  } catch (error) {
    console.error('Delete designation error:', error);
    return res.status(500).json({ error: 'Failed to delete designation.' });
  }
});

export default router;
