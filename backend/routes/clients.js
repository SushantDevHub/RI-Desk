import express from 'express';
import {
  getAllClients,
  findClientById,
  addClient,
  updateClient,
  deleteClient,
  bulkUpsertClients,
  normalizeClientStatus,
} from '../utils/clientStore.js';
import {
  isValidEntityStatusValue,
  getStatusesByEntity,
  slugifyStatusValue,
} from '../utils/statusStore.js';
import { authenticate, requireAdmin } from '../middleware/verifyToken.js';
import { dispatchEventNotification } from '../utils/eventNotificationService.js';
import {
  EMAIL_REGEX,
  isSafeStringId,
  cleanBoundedStringArray,
} from '../utils/inputValidation.js';

const router = express.Router();
const AADHAAR_REGEX = /^\d{12}$/;
const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const GST_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

function parseKycTaxFields({ aadhaarNumber, panNumber, gstNumber }) {
  const aadhaar = aadhaarNumber !== undefined ? String(aadhaarNumber || '').trim() : undefined;
  const pan = panNumber !== undefined ? String(panNumber || '').trim().toUpperCase() : undefined;
  const gst = gstNumber !== undefined ? String(gstNumber || '').trim().toUpperCase() : undefined;

  if (aadhaar && !AADHAAR_REGEX.test(aadhaar)) {
    return { error: 'Aadhaar number must contain exactly 12 digits.' };
  }
  if (pan && !PAN_REGEX.test(pan)) {
    return { error: 'Enter a valid 10-character PAN number (e.g. ABCDE1234F).' };
  }
  if (gst && !GST_REGEX.test(gst)) {
    return { error: 'Enter a valid 15-character GST number (e.g. 24ABCDE1234F1Z5).' };
  }

  return { aadhaar, pan, gst };
}

function sanitizeRegistrationDate(raw = '') {
  const s = String(raw || '').trim();
  if (!s) return { valid: true, value: '' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return { valid: false, value: '' };
  }
  const [year, month, day] = s.split('-').map(Number);
  if (year < 1900 || year > 2100) {
    return { valid: false, value: '' };
  }
  const d = new Date(year, month - 1, day);
  if (d.getFullYear() !== year || d.getMonth() + 1 !== month || d.getDate() !== day) {
    return { valid: false, value: '' };
  }
  return { valid: true, value: s };
}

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

    const effectiveDuplicateMode =
      req.user?.role === 'admin' && duplicateMode === 'update' ? 'update' : 'skip';

    const result = await bulkUpsertClients(rawRows, {
      duplicateMode: effectiveDuplicateMode,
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
    return res.status(500).json({ error: 'Failed to import clients.' });
  }
});

// --------------------------------------------------
// POST /api/clients - create a new client (Admin only)
// --------------------------------------------------
router.post('/', requireAdmin, async (req, res) => {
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
      registrationDate = '',
      aadhaarNumber = '',
      panNumber = '',
      gstNumber = '',
      services = [],
      features = [],
      servicesFeatures = [],
      status = 'active',
    } = req.body;

    const trimmedName = typeof name === 'string' ? name.trim() : '';
    if (!trimmedName || trimmedName.length > 150) {
      return res.status(400).json({ error: 'Client contact person name is required (max 150 chars).' });
    }

    const trimmedCompany = typeof companyName === 'string' ? companyName.trim() : '';
    if (!trimmedCompany || trimmedCompany.length > 150) {
      return res.status(400).json({ error: 'Company name is required (max 150 chars).' });
    }

    const trimmedMobile =
      typeof mobileNumber === 'string' || typeof mobileNumber === 'number'
        ? String(mobileNumber).trim()
        : '';
    const digitsMobile = trimmedMobile.replace(/\D/g, '');
    if (!trimmedMobile || digitsMobile.length < 7 || digitsMobile.length > 15) {
      return res.status(400).json({ error: 'Valid mobile number (7-15 digits) is required.' });
    }

    const trimmedWhatsapp =
      typeof whatsappNumber === 'string' || typeof whatsappNumber === 'number'
        ? String(whatsappNumber).trim()
        : '';
    if (!trimmedWhatsapp || !/^\d{10}$/.test(trimmedWhatsapp)) {
      return res.status(400).json({ error: 'Valid 10-digit WhatsApp number is required.' });
    }

    const trimmedEmail = typeof email === 'string' ? email.trim() : '';
    if (!trimmedEmail || !EMAIL_REGEX.test(trimmedEmail) || trimmedEmail.length > 150) {
      return res.status(400).json({ error: 'Valid email address is required.' });
    }
    if (typeof website !== 'string' || !website.trim()) {
      return res.status(400).json({ error: 'Website URL is required.' });
    }
    if (typeof address !== 'string' || !address.trim() || address.trim().length > 500) {
      return res.status(400).json({ error: 'Office address is required (max 500 chars).' });
    }
    if (typeof cityState !== 'string' || !cityState.trim()) {
      return res.status(400).json({ error: 'State is required.' });
    }

    const websiteCheck = sanitizeWebsiteUrl(website);
    if (!websiteCheck.valid || !websiteCheck.value) {
      return res.status(400).json({ error: 'Please enter a valid HTTP/HTTPS website URL.' });
    }

    const parsedRental = Number(monthlyRental);
    if (
      monthlyRental === undefined ||
      monthlyRental === null ||
      String(monthlyRental).trim() === '' ||
      !Number.isFinite(parsedRental) ||
      parsedRental < 0 ||
      parsedRental > 100000000
    ) {
      return res.status(400).json({ error: 'Monthly rental must be a valid non-negative amount.' });
    }

    const regDateCheck = sanitizeRegistrationDate(registrationDate);
    if (!regDateCheck.valid || !regDateCheck.value) {
      return res.status(400).json({ error: 'Valid registration date (YYYY-MM-DD) is required.' });
    }

    const kycCheck = parseKycTaxFields({ aadhaarNumber, panNumber, gstNumber });
    if (kycCheck.error) {
      return res.status(400).json({ error: kycCheck.error });
    }
    if (!kycCheck.aadhaar) {
      return res.status(400).json({ error: 'Valid 12-digit Aadhaar number is required.' });
    }
    if (!kycCheck.pan) {
      return res.status(400).json({ error: 'Valid 10-character PAN number is required.' });
    }
    if (!kycCheck.gst) {
      return res.status(400).json({ error: 'Valid 15-character GST number is required.' });
    }

    const cleanedServices = cleanBoundedStringArray(services, { maxItems: 100, maxItemLength: 100 });
    const cleanedFeatures = cleanBoundedStringArray(features, { maxItems: 100, maxItemLength: 100 });
    if (cleanedServices.length === 0) {
      return res.status(400).json({ error: 'At least one service is required.' });
    }
    if (cleanedFeatures.length === 0) {
      return res.status(400).json({ error: 'At least one feature is required.' });
    }
    const mergedAll = cleanBoundedStringArray(
      [
        ...cleanedServices,
        ...cleanedFeatures,
        ...(Array.isArray(servicesFeatures) ? servicesFeatures : []),
      ],
      { maxItems: 200, maxItemLength: 100 }
    );

    const clients = await getAllClients();
    const nextNumber =
      clients.reduce((max, client) => {
        const match = String(client.id || '').match(/^CLI-(\d+)$/i);
        return match ? Math.max(max, Number(match[1])) : max;
      }, 1000) + 1;

    const activeClientStatuses = await getStatusesByEntity('client', { includeInactive: false });
    const rawClientStatus = String(status || '').trim();
    const requestedClientStatus = slugifyStatusValue(
      rawClientStatus || activeClientStatuses[0]?.value || 'active'
    );
    const finalClientStatus =
      activeClientStatuses.length === 0
        ? 'active'
        : (await isValidEntityStatusValue('client', requestedClientStatus))
        ? requestedClientStatus
        : activeClientStatuses[0].value;

    const newClient = {
      id: `CLI-${nextNumber}`,
      name: trimmedName,
      companyName: trimmedCompany,
      address: String(address || '').trim(),
      website: String(website || '').trim(),
      mobileNumber: trimmedMobile,
      email: String(email || '').trim(),
      whatsappNumber:
        trimmedWhatsapp || (/^\d{10}$/.test(digitsMobile) ? digitsMobile : ''),
      cityState: String(cityState || '').trim(),
      monthlyRental: Number(monthlyRental) || 0,
      registrationDate: regDateCheck.value,
      aadhaarNumber: kycCheck.aadhaar || '',
      panNumber: kycCheck.pan || '',
      gstNumber: kycCheck.gst || '',
      services: cleanedServices,
      features: cleanedFeatures,
      servicesFeatures: mergedAll,
      status: finalClientStatus,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      createdBy: req.user?.name || 'Admin User',
    };

    const created = await addClient(newClient);

    void dispatchEventNotification({
      eventKey: 'new_client_created',
      recipient: {
        name: created.name,
        email: created.email,
        mobileNumber: created.mobileNumber,
        whatsappNumber: created.whatsappNumber || created.mobileNumber,
        companyName: created.companyName,
      },
      data: {
        name: created.name,
        email: created.email,
        mobileNumber: created.whatsappNumber || created.mobileNumber,
        companyName: created.companyName,
      },
      triggeredBy: req.user?.name || req.user?.mobileNumber || 'Admin',
    }).catch((notifErr) => {
      console.error('New client notification failed:', notifErr);
    });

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
    if (!isSafeStringId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid client ID.' });
    }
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
      registrationDate,
      aadhaarNumber,
      panNumber,
      gstNumber,
      services,
      features,
      servicesFeatures,
      status,
    } = req.body || {};

    const updates = {};

    if (name !== undefined) {
      const trimmed = typeof name === 'string' ? name.trim() : '';
      if (!trimmed || trimmed.length > 150) {
        return res.status(400).json({ error: 'Client contact person name is required (max 150 chars).' });
      }
      updates.name = trimmed;
    }

    if (companyName !== undefined) {
      const trimmed = typeof companyName === 'string' ? companyName.trim() : '';
      if (!trimmed || trimmed.length > 150) {
        return res.status(400).json({ error: 'Company name is required (max 150 chars).' });
      }
      updates.companyName = trimmed;
    }

    if (mobileNumber !== undefined) {
      const trimmed =
        typeof mobileNumber === 'string' || typeof mobileNumber === 'number'
          ? String(mobileNumber).trim()
          : '';
      const digits = trimmed.replace(/\D/g, '');
      if (!trimmed || digits.length < 7 || digits.length > 15) {
        return res.status(400).json({ error: 'Valid mobile number (7-15 digits) is required.' });
      }
      updates.mobileNumber = trimmed;
    }

    if (address !== undefined) {
      if (address !== null && typeof address !== 'string') {
        return res.status(400).json({ error: 'Invalid address format.' });
      }
      updates.address = String(address || '').trim().slice(0, 500);
    }
    if (website !== undefined) {
      if (website !== null && typeof website !== 'string') {
        return res.status(400).json({ error: 'Please enter a valid HTTP/HTTPS website URL.' });
      }
      const websiteCheck = sanitizeWebsiteUrl(website);
      if (!websiteCheck.valid) {
        return res.status(400).json({ error: 'Please enter a valid HTTP/HTTPS website URL.' });
      }
      updates.website = websiteCheck.value;
    }
    if (email !== undefined) {
      if (email !== null && typeof email !== 'string') {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      const trimmedEmail = String(email || '').trim();
      if (trimmedEmail && (!EMAIL_REGEX.test(trimmedEmail) || trimmedEmail.length > 150)) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      updates.email = trimmedEmail;
    }
    if (whatsappNumber !== undefined) {
      if (whatsappNumber !== null && typeof whatsappNumber !== 'string' && typeof whatsappNumber !== 'number') {
        return res.status(400).json({ error: 'WhatsApp number must contain exactly 10 digits.' });
      }
      const trimmedWhatsapp = String(whatsappNumber || '').trim();
      if (trimmedWhatsapp && !/^\d{10}$/.test(trimmedWhatsapp)) {
        return res.status(400).json({ error: 'WhatsApp number must contain exactly 10 digits.' });
      }
      updates.whatsappNumber = trimmedWhatsapp;
    }
    if (cityState !== undefined) {
      if (cityState !== null && typeof cityState !== 'string') {
        return res.status(400).json({ error: 'Invalid state format.' });
      }
      updates.cityState = String(cityState || '').trim().slice(0, 150);
    }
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
    if (registrationDate !== undefined) {
      const regDateCheck = sanitizeRegistrationDate(registrationDate);
      if (!regDateCheck.valid) {
        return res.status(400).json({ error: 'Please enter a valid registration date (YYYY-MM-DD).' });
      }
      updates.registrationDate = regDateCheck.value;
    }

    const kycCheck = parseKycTaxFields({ aadhaarNumber, panNumber, gstNumber });
    if (kycCheck.error) {
      return res.status(400).json({ error: kycCheck.error });
    }
    if (kycCheck.aadhaar !== undefined) updates.aadhaarNumber = kycCheck.aadhaar;
    if (kycCheck.pan !== undefined) updates.panNumber = kycCheck.pan;
    if (kycCheck.gst !== undefined) updates.gstNumber = kycCheck.gst;
    if (status !== undefined) {
      const normalizedStatus = slugifyStatusValue(status);
      if (!(await isValidEntityStatusValue('client', normalizedStatus, existing.status))) {
        return res.status(400).json({
          error: 'Invalid client status selection.',
        });
      }
      updates.status = normalizedStatus;
    }

    if (services !== undefined) {
      updates.services = cleanBoundedStringArray(services, { maxItems: 100, maxItemLength: 100 });
    }

    if (features !== undefined) {
      updates.features = cleanBoundedStringArray(features, { maxItems: 100, maxItemLength: 100 });
    }

    const currentServices = updates.services !== undefined ? updates.services : (existing.services || []);
    const currentFeatures = updates.features !== undefined ? updates.features : (existing.features || []);

    updates.servicesFeatures = cleanBoundedStringArray(
      [
        ...currentServices,
        ...currentFeatures,
        ...(Array.isArray(servicesFeatures) ? servicesFeatures : []),
      ],
      { maxItems: 200, maxItemLength: 100 }
    );

    const updated = await updateClient(req.params.id, updates);
    if (!updated) {
      return res.status(404).json({ error: 'Client no longer exists.' });
    }

    return res.json({
      message: 'Client updated successfully.',
      client: updated,
    });
  } catch (error) {
    console.error('Update client error:', error);
    return res.status(500).json({ error: 'Failed to update client.' });
  }
};

router.put('/:id', requireAdmin, handleUpdateClient);
router.patch('/:id', requireAdmin, handleUpdateClient);

// --------------------------------------------------
// DELETE /api/clients/:id - delete a client (Admin only)
// --------------------------------------------------
router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    if (!isSafeStringId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid client ID.' });
    }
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
