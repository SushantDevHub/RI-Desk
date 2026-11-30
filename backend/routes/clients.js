import express from 'express';
import {
  getAllClients,
  findClientById,
  addClient,
  updateClient,
  deleteClient,
  bulkUpsertClients,
} from '../utils/clientStore.js';
import { authenticate } from '../middleware/verifyToken.js';

const router = express.Router();
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sanitizeWebsiteUrl(raw = '') {
  const s = String(raw || '').trim();
  if (!s) return { valid: true, value: '' };
  if (s.length > 500) return { valid: false, value: '' };
  const lower = s.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:')
  ) {
    return { valid: false, value: '' };
  }
  const candidate = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, value: '' };
    }
    return { valid: true, value: s };
  } catch {
    return { valid: false, value: '' };
  }
}

function isCommonFeature(str = '') {
  const s = String(str).toLowerCase();
  return (
    s.includes('support') ||
    s.includes('backup') ||
    s.includes('ssl') ||
    s.includes('portal') ||
    s.includes('api') ||
    s.includes('monitoring') ||
    s.includes('ivr') ||
    s.includes('recording') ||
    s.includes('security')
  );
}

// --------------------------------------------------
// GET /api/clients - list all clients
// --------------------------------------------------
router.get('/', authenticate, async (req, res) => {
  try {
    const rawClients = await getAllClients();
    const clients = rawClients
      .map((client) => {
        const services = Array.isArray(client.services)
          ? client.services
          : Array.isArray(client.servicesFeatures)
          ? client.servicesFeatures.filter((s) => !isCommonFeature(s))
          : [];

        const features = Array.isArray(client.features)
          ? client.features
          : Array.isArray(client.servicesFeatures)
          ? client.servicesFeatures.filter((s) => isCommonFeature(s))
          : [];

        return {
          ...client,
          services,
          features,
          servicesFeatures: Array.from(
            new Set([...(client.servicesFeatures || []), ...services, ...features])
          ),
        };
      })
      .sort((a, b) => {
        const timeA = new Date(a.createdAt || 0).getTime();
        const timeB = new Date(b.createdAt || 0).getTime();
        if (!isNaN(timeA) && !isNaN(timeB) && timeB !== timeA) {
          return timeB - timeA;
        }
        return String(b.id || '').localeCompare(String(a.id || ''), undefined, {
          numeric: true,
        });
      });
    return res.json({ clients });
  } catch (error) {
    console.error('Get clients error:', error);
    return res.status(500).json({ error: 'Failed to load clients.' });
  }
});

// --------------------------------------------------
// POST /api/clients/bulk - bulk import clients from CSV / Excel
// --------------------------------------------------
router.post('/bulk', authenticate, async (req, res) => {
  try {
    const { clients: rawRows, duplicateMode = 'skip' } = req.body || {};

    if (!Array.isArray(rawRows) || rawRows.length === 0) {
      return res.status(400).json({ error: 'No client rows provided for import.' });
    }
    if (rawRows.length > 5000) {
      return res.status(400).json({ error: 'Bulk import cannot exceed 5,000 rows per request.' });
    }

    const result = await bulkUpsertClients(rawRows, {
      duplicateMode: duplicateMode === 'update' ? 'update' : 'skip',
      createdBy: req.user?.name || 'Bulk Import',
    });

    const parts = [];
    if (result.importedCount > 0) parts.push(`${result.importedCount} imported`);
    if (result.updatedCount > 0) parts.push(`${result.updatedCount} updated`);
    if (result.skippedCount > 0) parts.push(`${result.skippedCount} duplicate(s) skipped`);
    if (result.errorCount > 0) parts.push(`${result.errorCount} row(s) had errors`);

    const message =
      parts.length > 0
        ? `Bulk import finished: ${parts.join(', ')}.`
        : 'Bulk import completed with no changes.';

    return res.status(result.importedCount > 0 ? 201 : 200).json({
      message,
      ...result,
    });
  } catch (error) {
    console.error('Bulk import clients error:', error);
    return res.status(500).json({ error: error.message || 'Failed to import clients.' });
  }
});

// --------------------------------------------------
// POST /api/clients - create a new client
// --------------------------------------------------
router.post('/', authenticate, async (req, res) => {
  try {
    const {
      name,
      companyName,
      address = '',
      website = '',
      mobileNumber,
      email = '',
      whatsappNumber = '',
      cityState = '',
      monthlyRental = 0,
      services = [],
      features = [],
      servicesFeatures = [],
      status = 'active',
    } = req.body;

    const trimmedName = String(name || '').trim();
    if (!trimmedName || trimmedName.length > 150) {
      return res.status(400).json({ error: 'Client contact person name is required (max 150 chars).' });
    }

    const trimmedCompany = String(companyName || '').trim();
    if (!trimmedCompany || trimmedCompany.length > 150) {
      return res.status(400).json({ error: 'Company name is required (max 150 chars).' });
    }

    const trimmedMobile = String(mobileNumber || '').trim();
    const digitsMobile = trimmedMobile.replace(/\D/g, '');
    if (!trimmedMobile || digitsMobile.length < 7 || digitsMobile.length > 15) {
      return res.status(400).json({ error: 'Valid mobile number (7-15 digits) is required.' });
    }

    const trimmedEmail = String(email || '').trim();
    if (trimmedEmail && (!EMAIL_REGEX.test(trimmedEmail) || trimmedEmail.length > 150)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    const websiteCheck = sanitizeWebsiteUrl(website);
    if (!websiteCheck.valid) {
      return res.status(400).json({ error: 'Please enter a valid HTTP/HTTPS website URL.' });
    }

    const parsedRental = Number(monthlyRental);
    if (
      monthlyRental !== undefined &&
      monthlyRental !== null &&
      monthlyRental !== '' &&
      (!Number.isFinite(parsedRental) || parsedRental < 0 || parsedRental > 100000000)
    ) {
      return res.status(400).json({ error: 'Monthly rental must be a valid non-negative amount.' });
    }

    const cleanedServices = Array.isArray(services)
      ? Array.from(
          new Set(
            services
              .map((s) => String(s || '').trim())
              .filter(Boolean)
          )
        )
      : [];

    const cleanedFeatures = Array.isArray(features)
      ? Array.from(
          new Set(
            features
              .map((f) => String(f || '').trim())
              .filter(Boolean)
          )
        )
      : [];

    const mergedAll = Array.from(
      new Set([
        ...cleanedServices,
        ...cleanedFeatures,
        ...(Array.isArray(servicesFeatures)
          ? servicesFeatures.map((x) => String(x || '').trim())
          : []),
      ])
    ).filter(Boolean);

    const clients = await getAllClients();
    const nextNumber =
      clients.reduce((max, client) => {
        const match = String(client.id || '').match(/^CLI-(\d+)$/i);
        return match ? Math.max(max, Number(match[1])) : max;
      }, 1000) + 1;

    const newClient = {
      id: `CLI-${nextNumber}`,
      name: trimmedName,
      companyName: trimmedCompany,
      address: String(address || '').trim(),
      website: String(website || '').trim(),
      mobileNumber: trimmedMobile,
      email: String(email || '').trim(),
      whatsappNumber: String(whatsappNumber || '').trim() || trimmedMobile,
      cityState: String(cityState || '').trim(),
      monthlyRental: Number(monthlyRental) || 0,
      services: cleanedServices,
      features: cleanedFeatures,
      servicesFeatures: mergedAll,
      status: status === 'inactive' ? 'inactive' : 'active',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      createdBy: req.user?.name || 'Admin User',
    };

    const created = await addClient(newClient);

    return res.status(201).json({
      message: 'Client created successfully.',
      client: created,
    });
  } catch (error) {
    console.error('Create client error:', error);
    return res.status(500).json({ error: 'Failed to create client.' });
  }
});

// --------------------------------------------------
// PUT & PATCH /api/clients/:id - update an existing client
// --------------------------------------------------
const handleUpdateClient = async (req, res) => {
  try {
    const existing = await findClientById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Client not found.' });
    }

    const {
      name,
      companyName,
      address,
      website,
      mobileNumber,
      email,
      whatsappNumber,
      cityState,
      monthlyRental,
      services,
      features,
      servicesFeatures,
      status,
    } = req.body;

    const updates = {};

    if (name !== undefined) {
      const trimmed = String(name || '').trim();
      if (!trimmed) {
        return res.status(400).json({ error: 'Client contact person name cannot be empty.' });
      }
      updates.name = trimmed;
    }

    if (companyName !== undefined) {
      const trimmed = String(companyName || '').trim();
      if (!trimmed) {
        return res.status(400).json({ error: 'Company name cannot be empty.' });
      }
      updates.companyName = trimmed;
    }

    if (mobileNumber !== undefined) {
      const trimmed = String(mobileNumber || '').trim();
      const digits = trimmed.replace(/\D/g, '');
      if (!trimmed || digits.length < 7 || digits.length > 15) {
        return res.status(400).json({ error: 'Valid mobile number (7-15 digits) is required.' });
      }
      updates.mobileNumber = trimmed;
    }

    if (address !== undefined) updates.address = String(address || '').trim().slice(0, 500);
    if (website !== undefined) {
      const websiteCheck = sanitizeWebsiteUrl(website);
      if (!websiteCheck.valid) {
        return res.status(400).json({ error: 'Please enter a valid HTTP/HTTPS website URL.' });
      }
      updates.website = websiteCheck.value;
    }
    if (email !== undefined) {
      const trimmedEmail = String(email || '').trim();
      if (trimmedEmail && (!EMAIL_REGEX.test(trimmedEmail) || trimmedEmail.length > 150)) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      updates.email = trimmedEmail;
    }
    if (whatsappNumber !== undefined) updates.whatsappNumber = String(whatsappNumber || '').trim().slice(0, 32);
    if (cityState !== undefined) updates.cityState = String(cityState || '').trim().slice(0, 150);
    if (monthlyRental !== undefined) {
      const parsedRental = Number(monthlyRental);
      if (
        monthlyRental !== null &&
        monthlyRental !== '' &&
        (!Number.isFinite(parsedRental) || parsedRental < 0 || parsedRental > 100000000)
      ) {
        return res.status(400).json({ error: 'Monthly rental must be a valid non-negative amount.' });
      }
      updates.monthlyRental = Number.isFinite(parsedRental) ? parsedRental : 0;
    }
    if (status !== undefined) updates.status = status === 'inactive' ? 'inactive' : 'active';

    if (services !== undefined) {
      updates.services = Array.isArray(services)
        ? Array.from(
            new Set(
              services
                .map((s) => String(s || '').trim())
                .filter(Boolean)
            )
          )
        : [];
    }

    if (features !== undefined) {
      updates.features = Array.isArray(features)
        ? Array.from(
            new Set(
              features
                .map((f) => String(f || '').trim())
                .filter(Boolean)
            )
          )
        : [];
    }

    const currentServices = updates.services !== undefined ? updates.services : (existing.services || []);
    const currentFeatures = updates.features !== undefined ? updates.features : (existing.features || []);

    updates.servicesFeatures = Array.from(
      new Set([
        ...currentServices,
        ...currentFeatures,
        ...(Array.isArray(servicesFeatures) ? servicesFeatures : []),
      ])
    ).filter(Boolean);

    const updated = await updateClient(req.params.id, updates);

    return res.json({
      message: 'Client updated successfully.',
      client: updated,
    });
  } catch (error) {
    console.error('Update client error:', error);
    return res.status(500).json({ error: 'Failed to update client.' });
  }
};

router.put('/:id', authenticate, handleUpdateClient);
router.patch('/:id', authenticate, handleUpdateClient);

// --------------------------------------------------
// DELETE /api/clients/:id - delete a client
// --------------------------------------------------
router.delete('/:id', authenticate, async (req, res) => {
  try {
    const existing = await findClientById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Client not found.' });
    }

    await deleteClient(req.params.id);

    return res.json({
      message: `Client "${existing.name}" (${existing.companyName}) deleted successfully.`,
      deletedId: req.params.id,
    });
  } catch (error) {
    console.error('Delete client error:', error);
    return res.status(500).json({ error: 'Failed to delete client.' });
  }
});

export default router;
