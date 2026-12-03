import express from 'express';
import {
  VALID_ENTITY_TYPES,
  VALID_ROW_STATUSES_BY_ENTITY,
  HEX_COLOR_REGEX,
  slugifyStatusValue,
  normalizeMasterRowStatus,
  getAllStatuses,
  getStatusesByEntity,
  findStatusById,
  findStatusConflict,
  addStatus,
  updateStatus,
  deleteStatus,
} from '../utils/statusStore.js';
import { requireAdmin } from '../middleware/verifyToken.js';

const router = express.Router();

function validateStatusPayload(body = {}, { isUpdate = false, existing = null } = {}) {
  const errors = {};
  const resolvedEntity =
    body.entityType !== undefined
      ? String(body.entityType || '').trim().toLowerCase()
      : String(existing?.entityType || 'ticket').trim().toLowerCase();

  if (!isUpdate || body.entityType !== undefined) {
    if (!VALID_ENTITY_TYPES.has(resolvedEntity)) {
      errors.entityType = 'Module must be Ticket, Client, or Employee.';
    }
  }

  if (!isUpdate || body.label !== undefined) {
    const label = String(body.label || '').trim();
    if (!label) {
      errors.label = 'Status name is required.';
    } else if (label.length < 2 || label.length > 50) {
      errors.label = 'Status name must be between 2 and 50 characters.';
    } else if (!slugifyStatusValue(label)) {
      errors.label = 'Status name must include letters or numbers.';
    }
  }

  if (body.value !== undefined && String(body.value).trim() !== '') {
    const slug = slugifyStatusValue(body.value);
    if (!slug) {
      errors.value = 'Status key must include letters or numbers.';
    }
  }

  if (body.color !== undefined && String(body.color).trim() !== '') {
    if (!HEX_COLOR_REGEX.test(String(body.color).trim())) {
      errors.color = 'Color must be a valid hex value (e.g. #2563eb).';
    }
  }

  if (body.description !== undefined && String(body.description).trim().length > 255) {
    errors.description = 'Description cannot exceed 255 characters.';
  }

  if (body.status !== undefined) {
    const allowedStates =
      VALID_ROW_STATUSES_BY_ENTITY[resolvedEntity] ||
      VALID_ROW_STATUSES_BY_ENTITY.ticket;
    const normState = String(body.status).trim().toLowerCase();
    if (!allowedStates.has(normState)) {
      errors.status =
        resolvedEntity === 'client'
          ? 'Status must be active, inactive, suspended, or terminated.'
          : 'Status must be active or inactive.';
    }
  }

  return errors;
}

// GET /api/statuses - Public list of active statuses for Tickets, Clients, and Employees
router.get('/', async (req, res) => {
  try {
    const entityType = req.query.entityType
      ? String(req.query.entityType).trim().toLowerCase()
      : '';
    if (entityType && !VALID_ENTITY_TYPES.has(entityType)) {
      return res.status(400).json({ error: 'Invalid entityType filter.' });
    }
    const statuses = await getStatusesByEntity(entityType, { includeInactive: false });
    return res.json({ statuses });
  } catch (error) {
    console.error('Get active statuses error:', error);
    return res.status(500).json({ error: 'Failed to load statuses.' });
  }
});

// GET /api/statuses/admin - Admin list of all statuses (active & inactive)
router.get('/admin', requireAdmin, async (req, res) => {
  try {
    const entityType = req.query.entityType
      ? String(req.query.entityType).trim().toLowerCase()
      : '';
    if (entityType && !VALID_ENTITY_TYPES.has(entityType)) {
      return res.status(400).json({ error: 'Invalid entityType filter.' });
    }
    const statuses = entityType
      ? await getStatusesByEntity(entityType, { includeInactive: true })
      : await getAllStatuses();
    return res.json({ statuses });
  } catch (error) {
    console.error('Get admin statuses error:', error);
    return res.status(500).json({ error: 'Failed to load statuses.' });
  }
});

// POST /api/statuses - Create a new status master item (admin only)
router.post('/', requireAdmin, async (req, res) => {
  try {
    const errors = validateStatusPayload(req.body, { isUpdate: false });
    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ error: Object.values(errors)[0], errors });
    }

    const entityType = String(req.body.entityType).trim().toLowerCase();
    const label = String(req.body.label || '').trim();
    const value = slugifyStatusValue(req.body.value || label);

    const conflict = await findStatusConflict(entityType, label, value);
    if (conflict) {
      return res.status(409).json({
        error: `Status "${conflict.label}" (${conflict.value}) already exists for ${entityType}.`,
      });
    }

    const created = await addStatus({
      entityType,
      label,
      value,
      color: req.body.color || '#2563eb',
      description: req.body.description || '',
      status: normalizeMasterRowStatus(req.body.status, entityType),
      sortOrder: req.body.sortOrder,
      createdBy: req.user?.name || req.user?.mobileNumber || 'Admin',
    });

    return res.status(201).json({
      message: 'Status added successfully.',
      statusItem: created,
    });
  } catch (error) {
    console.error('Create status error:', error);
    return res.status(500).json({ error: 'Failed to create status.' });
  }
});

// PUT /api/statuses/:id - Update a status master item (admin only)
router.put('/:id', requireAdmin, async (req, res) => {
  try {
    const existing = await findStatusById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Status entry not found.' });
    }

    const errors = validateStatusPayload(req.body, { isUpdate: true, existing });
    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ error: Object.values(errors)[0], errors });
    }

    const targetEntity =
      req.body.entityType !== undefined
        ? String(req.body.entityType).trim().toLowerCase()
        : existing.entityType;
    const requestedActiveState = normalizeMasterRowStatus(
      req.body.status !== undefined ? req.body.status : existing.status,
      targetEntity
    );
    const targetLabel =
      req.body.label !== undefined ? String(req.body.label).trim() : existing.label;
    const targetValue =
      req.body.value !== undefined && slugifyStatusValue(req.body.value)
        ? slugifyStatusValue(req.body.value)
        : existing.value;

    const conflict = await findStatusConflict(targetEntity, targetLabel, targetValue, existing.id);
    if (conflict) {
      return res.status(409).json({
        error: `Status "${conflict.label}" (${conflict.value}) already exists for ${targetEntity}.`,
      });
    }

    const updates = {
      entityType: targetEntity,
      label: targetLabel,
      value: targetValue,
      status: requestedActiveState,
    };
    if (req.body.color !== undefined) updates.color = String(req.body.color).trim();
    if (req.body.description !== undefined) updates.description = String(req.body.description).trim();
    if (req.body.sortOrder !== undefined) updates.sortOrder = req.body.sortOrder;

    const updated = await updateStatus(existing.id, updates);
    return res.json({
      message: 'Status updated successfully.',
      statusItem: updated,
    });
  } catch (error) {
    console.error('Update status error:', error);
    return res.status(500).json({ error: 'Failed to update status.' });
  }
});

// PATCH /api/statuses/:id/status - Toggle active state of a status master item (admin only)
router.patch('/:id/status', requireAdmin, async (req, res) => {
  try {
    const existing = await findStatusById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Status entry not found.' });
    }

    const allowedStates =
      VALID_ROW_STATUSES_BY_ENTITY[existing.entityType] ||
      VALID_ROW_STATUSES_BY_ENTITY.ticket;

    const requested = req.body?.status
      ? String(req.body.status).trim().toLowerCase()
      : existing.status === 'active'
      ? 'inactive'
      : 'active';

    if (!allowedStates.has(requested)) {
      return res.status(400).json({
        error:
          existing.entityType === 'client'
            ? 'Status must be active, inactive, suspended, or terminated.'
            : 'Status must be active or inactive.',
      });
    }

    const updated = await updateStatus(existing.id, { status: requested });
    return res.json({
      message: `Status "${updated.label}" marked ${requested}.`,
      statusItem: updated,
    });
  } catch (error) {
    console.error('Toggle status active state error:', error);
    return res.status(500).json({ error: 'Failed to update status state.' });
  }
});

// DELETE /api/statuses/:id - Delete a status master item (admin only)
router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    const existing = await findStatusById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Status entry not found.' });
    }

    const removed = await deleteStatus(existing.id);
    return res.json({
      message: 'Status deleted successfully.',
      statusItem: removed,
    });
  } catch (error) {
    console.error('Delete status error:', error);
    return res.status(500).json({ error: 'Failed to delete status.' });
  }
});

export default router;
