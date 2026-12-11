import express from 'express';
import { slugifyCatalogName } from '../utils/masterCatalogStore.js';
import { authenticate, requireAdmin } from '../middleware/verifyToken.js';
import { parsePositiveInt } from '../utils/inputValidation.js';

/**
 * Creates CRUD + active/admin endpoints for Services Master and Features Master.
 */
export function createCatalogRouter({ store, entityLabel, listKey, itemKey }) {
  const router = express.Router();

  function validatePayload(body = {}, { isUpdate = false } = {}) {
    const errors = {};
    const hasName = body.name !== undefined;

    if (!isUpdate || hasName) {
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (!name) {
        errors.name = `${entityLabel} name is required.`;
      } else if (name.length < 2 || name.length > 75) {
        errors.name = `${entityLabel} name must be between 2 and 75 characters.`;
      } else if (!slugifyCatalogName(name)) {
        errors.name = `${entityLabel} name must include letters or numbers.`;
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

  // GET / - Active items for Client Management dropdowns and filters
  router.get('/', authenticate, async (req, res) => {
    try {
      const all = await store.getAll();
      const activeItems = all.filter((item) => item.status !== 'inactive');
      return res.json({ [listKey]: activeItems });
    } catch (error) {
      console.error(`Get active ${listKey} error:`, error);
      return res.status(500).json({ error: `Failed to load ${listKey}.` });
    }
  });

  // GET /admin - All items (active & inactive) for Admin Masters
  router.get('/admin', requireAdmin, async (req, res) => {
    try {
      const items = await store.getAll();
      return res.json({ [listKey]: items });
    } catch (error) {
      console.error(`Get admin ${listKey} error:`, error);
      return res.status(500).json({ error: `Failed to load ${listKey}.` });
    }
  });

  // POST / - Create new master item (admin only)
  router.post('/', requireAdmin, async (req, res) => {
    try {
      const errors = validatePayload(req.body, { isUpdate: false });
      if (Object.keys(errors).length > 0) {
        return res.status(400).json({ error: Object.values(errors)[0], errors });
      }

      const name = String(req.body.name || '').trim();
      const conflict = await store.findConflict(name);
      if (conflict) {
        return res.status(409).json({
          error: `${entityLabel} "${conflict.name}" already exists.`,
        });
      }

      const created = await store.add({
        name,
        description: req.body.description || '',
        status:
          String(req.body.status || 'active').toLowerCase() === 'inactive'
            ? 'inactive'
            : 'active',
        sortOrder: req.body.sortOrder,
        createdBy: req.user?.name || req.user?.mobileNumber || 'Admin',
      });

      return res.status(201).json({
        message: `${entityLabel} added successfully.`,
        [itemKey]: created,
      });
    } catch (error) {
      console.error(`Create ${itemKey} error:`, error);
      return res.status(500).json({ error: `Failed to create ${itemKey}.` });
    }
  });

  // PUT /:id - Update master item (admin only)
  router.put('/:id', requireAdmin, async (req, res) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        return res.status(400).json({ error: `Invalid ${itemKey} ID.` });
      }
      const existing = await store.findById(id);
      if (!existing) {
        return res.status(404).json({ error: `${entityLabel} not found.` });
      }

      const errors = validatePayload(req.body, { isUpdate: true });
      if (Object.keys(errors).length > 0) {
        return res.status(400).json({ error: Object.values(errors)[0], errors });
      }

      if (req.body.name !== undefined) {
        const conflict = await store.findConflict(req.body.name, existing.id);
        if (conflict) {
          return res.status(409).json({
            error: `${entityLabel} "${conflict.name}" already exists.`,
          });
        }
      }

      const updates = {};
      if (req.body.name !== undefined) updates.name = String(req.body.name).trim();
      if (req.body.description !== undefined) {
        updates.description = String(req.body.description).trim();
      }
      if (req.body.status !== undefined) {
        updates.status =
          String(req.body.status).toLowerCase() === 'inactive' ? 'inactive' : 'active';
      }
      if (req.body.sortOrder !== undefined) updates.sortOrder = req.body.sortOrder;

      const updated = await store.update(existing.id, updates);
      return res.json({
        message: `${entityLabel} updated successfully.`,
        [itemKey]: updated,
      });
    } catch (error) {
      console.error(`Update ${itemKey} error:`, error);
      return res.status(500).json({ error: `Failed to update ${itemKey}.` });
    }
  });

  // PATCH /:id/status - Toggle status ('active' | 'inactive') (admin only)
  router.patch('/:id/status', requireAdmin, async (req, res) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        return res.status(400).json({ error: `Invalid ${itemKey} ID.` });
      }
      const existing = await store.findById(id);
      if (!existing) {
        return res.status(404).json({ error: `${entityLabel} not found.` });
      }

      const requested = req.body?.status
        ? String(req.body.status).trim().toLowerCase()
        : existing.status === 'active'
        ? 'inactive'
        : 'active';

      if (!['active', 'inactive'].includes(requested)) {
        return res.status(400).json({ error: 'Status must be active or inactive.' });
      }

      const updated = await store.update(existing.id, { status: requested });
      return res.json({
        message: `${entityLabel} "${updated.name}" marked ${requested}.`,
        [itemKey]: updated,
      });
    } catch (error) {
      console.error(`Toggle ${itemKey} status error:`, error);
      return res.status(500).json({ error: `Failed to update ${itemKey} status.` });
    }
  });

  // DELETE /:id - Delete master item (admin only)
  router.delete('/:id', requireAdmin, async (req, res) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        return res.status(400).json({ error: `Invalid ${itemKey} ID.` });
      }
      const removed = await store.remove(id);
      if (!removed) {
        return res.status(404).json({ error: `${entityLabel} not found.` });
      }

      return res.json({
        message: `${entityLabel} deleted successfully.`,
        [itemKey]: removed,
      });
    } catch (error) {
      console.error(`Delete ${itemKey} error:`, error);
      return res.status(500).json({ error: `Failed to delete ${itemKey}.` });
    }
  });

  return router;
}
