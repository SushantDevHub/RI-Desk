import express from 'express';
import {
  getAllClients,
  findClientById,
  addClient,
  updateClient,
  deleteClient,
  bulkUpsertClients,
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
import {
  CLIENT_CODE_REGEX,
  isMaskedPlaceholder,
  normalizeClientCode,
  normalizeIndianPhoneDigits,
  normalizeMonetaryAmount,
  normalizeStateValue,
  normalizeWhatsAppDigits,
  parseKycTaxFields,
  redactClientForViewer,
  sanitizeRegistrationDate,
  sanitizeWebsiteUrl,
  stripForbiddenCredentialKeys,
  validateClientCode,
  validateCreateOrImportClientRow,
  MOBILE_10_REGEX,
} from '../modules/clients/clientService.js';
import { generateNextClientCode } from '../modules/clients/clientCodeService.js';

function isSafeClientIdentifier(value) {
  if (isSafeStringId(value)) return true;
  const code = normalizeClientCode(value);
  return Boolean(code && CLIENT_CODE_REGEX.test(code));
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

function formatClientRecordForViewer(client, { isAdmin = false, includeRawKyc = false } = {}) {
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

  const { state, cityState } = normalizeStateValue(client.state, client.cityState);

  return redactClientForViewer(
    {
      ...client,
      clientCode: normalizeClientCode(client.clientCode),
      state,
      cityState,
      services,
      features,
      servicesFeatures: Array.from(
        new Set([...(client.servicesFeatures || []), ...services, ...features])
      ),
    },
    { isAdmin, includeRawKyc }
  );
}

export function createClientsRouter({
  store = {
    getAllClients,
    findClientById,
    addClient,
    updateClient,
    deleteClient,
    bulkUpsertClients,
  },
  statusApi = {
    isValidEntityStatusValue,
    getStatusesByEntity,
    slugifyStatusValue,
  },
  notify = dispatchEventNotification,
} = {}) {
  const router = express.Router();

// --------------------------------------------------
// GET /api/clients - list & search clients by Client Code or fields
// --------------------------------------------------
router.get('/', authenticate, async (req, res) => {
  try {
    const isAdmin = req.user?.role === 'admin';
    const rawClients = await store.getAllClients();
    const qRaw = String(req.query?.search ?? req.query?.q ?? '').trim().toLowerCase();
    const codeFilter = normalizeClientCode(req.query?.clientCode || '').toLowerCase();

    let clients = rawClients
      .map((client) =>
        formatClientRecordForViewer(client, { isAdmin, includeRawKyc: false })
      )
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

    if (codeFilter) {
      clients = clients.filter(
        (c) => normalizeClientCode(c.clientCode).toLowerCase() === codeFilter
      );
    }

    if (qRaw) {
      clients = clients.filter((c) => {
        const hay = [
          c.clientCode,
          c.companyName,
          c.name,
          c.mobileNumber,
          c.whatsappNumber,
          c.email,
          c.website,
          c.state,
          c.cityState,
          c.address,
          c.gstNumber,
        ];
        return hay.some((v) => String(v ?? '').toLowerCase().includes(qRaw));
      });
    }

    res.setHeader('Cache-Control', 'no-store');
    return res.json({ clients });
  } catch (error) {
    console.error('Get clients error:', error?.message || 'Unknown error');
    return res.status(500).json({ error: 'Failed to load clients.' });
  }
});

// --------------------------------------------------
// GET /api/clients/code-availability - live uniqueness check for Client Code
// --------------------------------------------------
router.get('/code-availability', requireAdmin, async (req, res) => {
  try {
    const rawCode = req.query?.code ?? '';
    const excludeId = String(req.query?.excludeId ?? '').trim().toLowerCase();
    const codeCheck = validateClientCode(rawCode, { required: false });
    const allClients = await store.getAllClients();
    const nextSuggestedCode = generateNextClientCode(allClients);

    if (!codeCheck.valid) {
      return res.json({
        valid: false,
        available: false,
        error: codeCheck.error,
        normalizedCode: normalizeClientCode(rawCode),
        nextSuggestedCode,
      });
    }

    const cleanCode = codeCheck.value;
    if (!cleanCode) {
      return res.json({
        valid: true,
        available: true,
        normalizedCode: '',
        nextSuggestedCode,
      });
    }

    const conflict = allClients.find(
      (c) =>
        (!excludeId || String(c.id).trim().toLowerCase() !== excludeId) &&
        normalizeClientCode(c.clientCode).toLowerCase() === cleanCode.toLowerCase()
    );

    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      valid: true,
      available: !conflict,
      error: conflict
        ? `Client Code "${cleanCode}" is already assigned to ${conflict.companyName || conflict.name || 'another client'}.`
        : '',
      normalizedCode: cleanCode,
      nextSuggestedCode,
    });
  } catch (error) {
    console.error('Check client code availability error:', error?.message || 'Unknown error');
    return res.status(500).json({ error: 'Failed to verify Client Code availability.' });
  }
});

// --------------------------------------------------
// GET /api/clients/:id - full client details by internal ID or Client Code
// --------------------------------------------------
router.get('/:id', requireAdmin, async (req, res) => {
  try {
    if (!isSafeClientIdentifier(req.params.id)) {
      return res.status(400).json({ error: 'Invalid client identifier.' });
    }
    const existing = await store.findClientById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Client not found.' });
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      client: formatClientRecordForViewer(existing, {
        isAdmin: true,
        includeRawKyc: true,
      }),
    });
  } catch (error) {
    console.error('Get client detail error:', error?.message || 'Unknown error');
    return res.status(500).json({ error: 'Failed to load client details.' });
  }
});

// --------------------------------------------------
// POST /api/clients/bulk - bulk import clients from CSV / Excel (Admin only)
// --------------------------------------------------
router.post('/bulk', requireAdmin, async (req, res) => {
  try {
    const {
      clients: rawRows,
      duplicateMode = 'skip',
      autoGenerateMissingCodes = false,
    } = req.body || {};

    if (!Array.isArray(rawRows) || rawRows.length === 0) {
      return res.status(400).json({ error: 'No client rows provided for import.' });
    }
    if (rawRows.length > 5000) {
      return res.status(400).json({ error: 'Bulk import cannot exceed 5,000 rows per request.' });
    }

    const effectiveDuplicateMode = duplicateMode === 'update' ? 'update' : 'skip';
    const sanitizedRows = rawRows.map((row) => stripForbiddenCredentialKeys(row));

    const result = await store.bulkUpsertClients(sanitizedRows, {
      duplicateMode: effectiveDuplicateMode,
      autoGenerateMissingCodes: Boolean(autoGenerateMissingCodes),
      createdBy: req.user?.name || 'Bulk Import',
    });

    const parts = [];
    if (result.importedCount > 0) parts.push(`${result.importedCount} imported`);
    if (result.updatedCount > 0) parts.push(`${result.updatedCount} updated`);
    if (result.skippedCount > 0) parts.push(`${result.skippedCount} duplicate(s) skipped`);
    if (result.failedCount > 0) parts.push(`${result.failedCount} failed`);

    const message =
      parts.length > 0
        ? `Bulk import finished: ${parts.join(', ')}.`
        : 'Bulk import completed with no changes.';

    return res.status(result.importedCount > 0 ? 201 : 200).json({
      message,
      ...result,
    });
  } catch (error) {
    if (error?.statusCode === 409) {
      return res.status(409).json({ error: error.message });
    }
    console.error('Bulk import clients error:', error?.message || 'Unknown error');
    return res.status(500).json({ error: 'Failed to import clients.' });
  }
});

// --------------------------------------------------
// POST /api/clients - create a new client (Admin only)
// --------------------------------------------------
router.post('/', requireAdmin, async (req, res) => {
  try {
    const body = stripForbiddenCredentialKeys(req.body || {});
    const validation = validateCreateOrImportClientRow(body, { flexibleDate: false });
    if (!validation.valid) {
      return res.status(400).json({ error: validation.error, errors: validation.errors });
    }

    const clean = validation.normalized;
    const clients = await store.getAllClients();
    const shouldAutoGenerateCode = !clean.clientCode;

    if (clean.clientCode) {
      const codeConflict = clients.find(
        (c) => normalizeClientCode(c.clientCode).toLowerCase() === clean.clientCode.toLowerCase()
      );
      if (codeConflict) {
        return res.status(409).json({
          error: `Client Code "${clean.clientCode}" is already assigned to another client.`,
        });
      }
    }

    const resolvedClientCode = clean.clientCode || generateNextClientCode(clients);

    const nextNumber =
      clients.reduce((max, client) => {
        const match = String(client.id || '').match(/^CLI-(\d+)$/i);
        return match ? Math.max(max, Number(match[1])) : max;
      }, 1000) + 1;

    const mergedAll = cleanBoundedStringArray(
      [
        ...clean.services,
        ...clean.features,
        ...(Array.isArray(body.servicesFeatures) ? body.servicesFeatures : []),
      ],
      { maxItems: 200, maxItemLength: 100 }
    );

    const activeClientStatuses = await statusApi.getStatusesByEntity('client', { includeInactive: false });
    const rawClientStatus = String(body.status || '').trim();
    const requestedClientStatus = statusApi.slugifyStatusValue(
      rawClientStatus || activeClientStatuses[0]?.value || 'active'
    );
    const finalClientStatus =
      activeClientStatuses.length === 0
        ? 'active'
        : (await statusApi.isValidEntityStatusValue('client', requestedClientStatus))
        ? requestedClientStatus
        : activeClientStatuses[0].value;

    const now = new Date().toISOString();
    const newClient = {
      id: `CLI-${nextNumber}`,
      clientCode: resolvedClientCode,
      name: clean.name,
      companyName: clean.companyName,
      address: clean.address,
      website: clean.website,
      mobileNumber: clean.mobileNumber,
      email: clean.email,
      whatsappNumber: clean.whatsappNumber,
      state: clean.state,
      cityState: clean.cityState,
      monthlyRental: clean.monthlyRental,
      registrationDate: clean.registrationDate,
      aadhaarNumber: clean.aadhaarNumber,
      panNumber: clean.panNumber,
      gstNumber: clean.gstNumber,
      services: clean.services,
      features: clean.features,
      servicesFeatures: mergedAll,
      status: finalClientStatus,
      createdAt: now,
      updatedAt: now,
      createdBy: req.user?.name || 'Admin User',
    };

    const created = await store.addClient(newClient, { autoGenerateCode: shouldAutoGenerateCode });

    void notify({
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
      console.error('New client notification failed:', notifErr?.message || 'Unknown error');
    });

    return res.status(201).json({
      message: 'Client created successfully.',
      client: formatClientRecordForViewer(created, { isAdmin: true, includeRawKyc: false }),
    });
  } catch (error) {
    if (error?.statusCode === 409) {
      return res.status(409).json({ error: error.message });
    }
    console.error('Create client error:', error?.message || 'Unknown error');
    return res.status(500).json({ error: 'Failed to create client.' });
  }
});

// --------------------------------------------------
// PUT & PATCH /api/clients/:id - update an existing client
// --------------------------------------------------
const handleUpdateClient = async (req, res) => {
  try {
    if (!isSafeClientIdentifier(req.params.id)) {
      return res.status(400).json({ error: 'Invalid client identifier.' });
    }
    const existing = await store.findClientById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Client not found.' });
    }

    const body = stripForbiddenCredentialKeys(req.body || {});
    const {
      clientCode,
      name,
      companyName,
      address,
      website,
      mobileNumber,
      email,
      whatsappNumber,
      state,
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
    } = body;

    const updates = {};

    if (clientCode !== undefined) {
      const codeCheck = validateClientCode(clientCode, { required: true });
      if (!codeCheck.valid) {
        return res.status(400).json({ error: codeCheck.error });
      }
      const allClients = await store.getAllClients();
      const duplicate = allClients.find(
        (c) =>
          String(c.id).toLowerCase() !== String(existing.id).toLowerCase() &&
          normalizeClientCode(c.clientCode).toLowerCase() === codeCheck.value.toLowerCase()
      );
      if (duplicate) {
        return res.status(409).json({
          error: `Client Code "${codeCheck.value}" is already assigned to another client.`,
        });
      }
      updates.clientCode = codeCheck.value;
    }

    if (name !== undefined) {
      const trimmed = typeof name === 'string' || typeof name === 'number' ? String(name).trim() : '';
      if (!trimmed || trimmed.length < 2 || trimmed.length > 150) {
        return res.status(400).json({ error: 'Client Name is required (2–150 characters).' });
      }
      updates.name = trimmed;
    }

    if (companyName !== undefined) {
      const trimmed =
        typeof companyName === 'string' || typeof companyName === 'number'
          ? String(companyName).trim()
          : '';
      if (!trimmed || trimmed.length < 2 || trimmed.length > 150) {
        return res.status(400).json({ error: 'Company Name is required (2–150 characters).' });
      }
      updates.companyName = trimmed;
    }

    if (mobileNumber !== undefined) {
      const trimmed =
        typeof mobileNumber === 'string' || typeof mobileNumber === 'number'
          ? String(mobileNumber).trim()
          : '';
      const digits = normalizeIndianPhoneDigits(trimmed);
      if (!trimmed || digits.length < 7 || digits.length > 15) {
        return res.status(400).json({ error: 'Valid Mobile Number (7–15 digits) is required.' });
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
        return res.status(400).json({ error: 'Please enter a valid HTTP/HTTPS Website URL.' });
      }
      const websiteCheck = sanitizeWebsiteUrl(website || '');
      if (!websiteCheck.valid) {
        return res.status(400).json({ error: 'Please enter a valid HTTP/HTTPS Website URL.' });
      }
      updates.website = websiteCheck.value;
    }

    if (email !== undefined) {
      if (email !== null && typeof email !== 'string') {
        return res.status(400).json({ error: 'Please enter a valid Email Address.' });
      }
      const trimmedEmail = String(email || '').trim();
      if (trimmedEmail && (!EMAIL_REGEX.test(trimmedEmail) || trimmedEmail.length > 150)) {
        return res.status(400).json({ error: 'Please enter a valid Email Address.' });
      }
      updates.email = trimmedEmail;
    }

    if (whatsappNumber !== undefined) {
      if (
        whatsappNumber !== null &&
        typeof whatsappNumber !== 'string' &&
        typeof whatsappNumber !== 'number'
      ) {
        return res.status(400).json({ error: 'WhatsApp Number must contain 10 digits.' });
      }
      const trimmedWhatsapp = String(whatsappNumber || '').trim();
      const normalizedWa = normalizeWhatsAppDigits(trimmedWhatsapp);
      if (req.method === 'PUT' && (!trimmedWhatsapp || !MOBILE_10_REGEX.test(normalizedWa))) {
        return res.status(400).json({ error: 'Valid 10-digit WhatsApp Number is required.' });
      }
      if (trimmedWhatsapp && !MOBILE_10_REGEX.test(normalizedWa)) {
        return res.status(400).json({ error: 'WhatsApp Number must contain 10 digits.' });
      }
      updates.whatsappNumber = normalizedWa;
    }

    if (state !== undefined || cityState !== undefined) {
      if (
        (state !== undefined && state !== null && typeof state !== 'string') ||
        (cityState !== undefined && cityState !== null && typeof cityState !== 'string')
      ) {
        return res.status(400).json({ error: 'Invalid state format.' });
      }
      const normalizedLoc = normalizeStateValue(
        state !== undefined ? state : existing.state,
        cityState !== undefined ? cityState : undefined
      );
      updates.state = normalizedLoc.state;
      updates.cityState = normalizedLoc.cityState;
    }

    if (monthlyRental !== undefined) {
      const rentalCheck = normalizeMonetaryAmount(monthlyRental);
      if (!rentalCheck.present || !rentalCheck.valid) {
        return res.status(400).json({ error: 'Monthly Rental (₹) is required and must be a valid amount.' });
      }
      updates.monthlyRental = rentalCheck.value;
    }

    if (registrationDate !== undefined) {
      const regDateCheck = sanitizeRegistrationDate(registrationDate, { flexible: false });
      if (!regDateCheck.valid || !regDateCheck.value) {
        return res.status(400).json({ error: 'Valid Registration Date (YYYY-MM-DD) is required.' });
      }
      updates.registrationDate = regDateCheck.value;
    }

    if (isMaskedPlaceholder(aadhaarNumber) || isMaskedPlaceholder(panNumber)) {
      return res.status(400).json({ error: 'Reload unmasked KYC details before updating Aadhaar or PAN.' });
    }
    const kycCheck = parseKycTaxFields({ aadhaarNumber, panNumber, gstNumber });
    if (kycCheck.error) {
      return res.status(400).json({ error: kycCheck.error });
    }
    if (kycCheck.aadhaar !== undefined) updates.aadhaarNumber = kycCheck.aadhaar;
    if (kycCheck.pan !== undefined) updates.panNumber = kycCheck.pan;
    if (kycCheck.gst !== undefined) updates.gstNumber = kycCheck.gst;

    if (status !== undefined) {
      const normalizedStatus = statusApi.slugifyStatusValue(status);
      if (!(await statusApi.isValidEntityStatusValue('client', normalizedStatus, existing.status))) {
        return res.status(400).json({
          error: 'Invalid client status selection.',
        });
      }
      updates.status = normalizedStatus;
    }

    if (services !== undefined) {
      const cleanServices = cleanBoundedStringArray(services, { maxItems: 100, maxItemLength: 100 });
      if (req.method === 'PUT' && cleanServices.length === 0) {
        return res.status(400).json({ error: 'At least one Service is required.' });
      }
      updates.services = cleanServices;
    }

    if (features !== undefined) {
      const cleanFeatures = cleanBoundedStringArray(features, { maxItems: 100, maxItemLength: 100 });
      if (req.method === 'PUT' && cleanFeatures.length === 0) {
        return res.status(400).json({ error: 'At least one Feature is required.' });
      }
      updates.features = cleanFeatures;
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

    const updated = await store.updateClient(existing.id, updates);
    if (!updated) {
      return res.status(404).json({ error: 'Client no longer exists.' });
    }

    return res.json({
      message: 'Client updated successfully.',
      client: formatClientRecordForViewer(updated, { isAdmin: true, includeRawKyc: false }),
    });
  } catch (error) {
    if (error?.statusCode === 400 || error?.statusCode === 409) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    console.error('Update client error:', error?.message || 'Unknown error');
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
    if (!isSafeClientIdentifier(req.params.id)) {
      return res.status(400).json({ error: 'Invalid client identifier.' });
    }
    const existing = await store.findClientById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Client not found.' });
    }

    await store.deleteClient(existing.id);

    return res.json({
      message: `Client "${existing.name}" (${existing.companyName}) deleted successfully.`,
      deletedId: existing.id,
      deletedClientCode: existing.clientCode || '',
    });
  } catch (error) {
    console.error('Delete client error:', error?.message || 'Unknown error');
    return res.status(500).json({ error: 'Failed to delete client.' });
  }
});

  return router;
}

export default createClientsRouter();
