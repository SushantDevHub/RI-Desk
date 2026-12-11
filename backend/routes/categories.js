import express from 'express';
import {
  VALID_PROVIDER_TYPES,
  slugifyCategoryName,
  getAllCategories,
  findCategoryById,
  findCategoryConflict,
  addCategory,
  updateCategory,
  deleteCategory,
} from '../utils/categoryStore.js';
import { requireAdmin } from '../middleware/verifyToken.js';
import { parsePositiveInt } from '../utils/inputValidation.js';

const router = express.Router();

function validateCategoryPayload(body = {}, { isUpdate = false } = {}) {
  const errors = {};
  const hasName = body.name !== undefined;

  if (!isUpdate || hasName) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) {
      errors.name = 'Category name is required.';
    } else if (name.length < 2 || name.length > 75) {
      errors.name = 'Category name must be between 2 and 75 characters.';
    } else if (!slugifyCategoryName(name)) {
      errors.name = 'Category name must include letters or numbers.';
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
    body.providerType !== undefined &&
    !VALID_PROVIDER_TYPES.has(String(body.providerType || '').trim())
  ) {
    errors.providerType = 'Invalid provider type selection.';
  }

  if (
    body.status !== undefined &&
    !['active', 'inactive'].includes(String(body.status).trim().toLowerCase())
  ) {
    errors.status = 'Status must be active or inactive.';
  }

  return errors;
}

// GET /api/categories - Public list of active categories for ticket forms & filters
router.get('/', async (req, res) => {
  try {
    const all = await getAllCategories();
    const categories = all.filter((c) => c.status !== 'inactive');
    return res.json({ categories });
  } catch (error) {
    console.error('Get public categories error:', error);
    return res.status(500).json({ error: 'Failed to load categories.' });
  }
});

// GET /api/categories/admin - Admin list of all categories (active & inactive)
router.get('/admin', requireAdmin, async (req, res) => {
  try {
    const categories = await getAllCategories();
    return res.json({ categories });
  } catch (error) {
    console.error('Get admin categories error:', error);
    return res.status(500).json({ error: 'Failed to load categories.' });
  }
});

// POST /api/categories - Create a new category master item (admin only)
router.post('/', requireAdmin, async (req, res) => {
  try {
    const errors = validateCategoryPayload(req.body, { isUpdate: false });
    if (Object.keys(errors).length > 0) {
      const firstErr = Object.values(errors)[0];
      return res.status(400).json({ error: firstErr, errors });
    }

    const name = String(req.body.name || '').trim();
    const conflict = await findCategoryConflict(name);
    if (conflict) {
      return res.status(409).json({ error: `Category "${conflict.name}" already exists.` });
    }

    const created = await addCategory({
      name,
      description: req.body.description || '',
      isTransaction: Boolean(req.body.isTransaction),
      providerType: String(req.body.providerType || '').trim(),
      status: String(req.body.status || 'active').toLowerCase() === 'inactive' ? 'inactive' : 'active',
      sortOrder: req.body.sortOrder,
      createdBy: req.user?.name || req.user?.mobileNumber || 'Admin',
    });

    return res.status(201).json({
      message: 'Category added successfully.',
      category: created,
    });
  } catch (error) {
    console.error('Create category error:', error);
    return res.status(500).json({ error: 'Failed to create category.' });
  }
});

// PUT /api/categories/:id - Update category master item (admin only)
router.put('/:id', requireAdmin, async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid category ID.' });
    }
    const existing = await findCategoryById(id);
    if (!existing) {
      return res.status(404).json({ error: 'Category not found.' });
    }

    const errors = validateCategoryPayload(req.body, { isUpdate: true });
    if (Object.keys(errors).length > 0) {
      const firstErr = Object.values(errors)[0];
      return res.status(400).json({ error: firstErr, errors });
    }

    if (req.body.name !== undefined) {
      const conflict = await findCategoryConflict(req.body.name, existing.id);
      if (conflict) {
        return res.status(409).json({ error: `Category "${conflict.name}" already exists.` });
      }
    }

    const updates = {};
    if (req.body.name !== undefined) updates.name = String(req.body.name).trim();
    if (req.body.description !== undefined) updates.description = String(req.body.description).trim();
    if (req.body.isTransaction !== undefined) updates.isTransaction = Boolean(req.body.isTransaction);
    if (req.body.providerType !== undefined) updates.providerType = String(req.body.providerType || '').trim();
    if (req.body.status !== undefined) {
      updates.status = String(req.body.status).toLowerCase() === 'inactive' ? 'inactive' : 'active';
    }
    if (req.body.sortOrder !== undefined) updates.sortOrder = req.body.sortOrder;

    const updated = await updateCategory(existing.id, updates);
    return res.json({
      message: 'Category updated successfully.',
      category: updated,
    });
  } catch (error) {
    console.error('Update category error:', error);
    return res.status(500).json({ error: 'Failed to update category.' });
  }
});

// PATCH /api/categories/:id/status - Toggle or set category status (admin only)
router.patch('/:id/status', requireAdmin, async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid category ID.' });
    }
    const existing = await findCategoryById(id);
    if (!existing) {
      return res.status(404).json({ error: 'Category not found.' });
    }

    const requested = req.body?.status
      ? String(req.body.status).trim().toLowerCase()
      : existing.status === 'active'
      ? 'inactive'
      : 'active';

    if (!['active', 'inactive'].includes(requested)) {
      return res.status(400).json({ error: 'Status must be active or inactive.' });
    }

    const updated = await updateCategory(existing.id, { status: requested });
    return res.json({
      message: `Category marked ${requested}.`,
      category: updated,
    });
  } catch (error) {
    console.error('Toggle category status error:', error);
    return res.status(500).json({ error: 'Failed to update category status.' });
  }
});

// DELETE /api/categories/:id - Delete a category master item (admin only)
router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid category ID.' });
    }
    const removed = await deleteCategory(id);
    if (!removed) {
      return res.status(404).json({ error: 'Category not found.' });
    }

    return res.json({
      message: 'Category deleted successfully.',
      category: removed,
    });
  } catch (error) {
    console.error('Delete category error:', error);
    return res.status(500).json({ error: 'Failed to delete category.' });
  }
});

export default router;
