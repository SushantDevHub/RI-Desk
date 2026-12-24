import RoundedSelect from '../../components/RoundedSelect.jsx';
import { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { getToken } from '../auth/authApi.js';
import { API_BASE } from '../../config/api.js';
import ContactClientDialog from '../tickets/ContactClientDialog.jsx';
import DeleteConfirmDialog from '../../components/DeleteConfirmDialog.jsx';
import MultiSelectDropdown from '../../components/MultiSelectDropdown.jsx';
import TablePagination from '../../components/TablePagination.jsx';
import {
  readClientSpreadsheetFile,
  transformMappedRows,
  downloadClientTemplate,
  exportClientsSpreadsheet,
  RI_DESK_CLIENT_FIELDS,
  RI_DESK_FIELD_MAP,
  SECURITY_IGNORED_FIELD,
} from './clientImportParser.js';
import {
  sanitizeDigits,
  sanitizeAlphanumericUpper,
  sanitizeClientCode,
  validateClientForm,
  firstErrorMessage,
  extractClientState,
  toggleSelectionItem,
  normalizeClientStatus,
  getClientStatusLabel,
  INDIA_STATES,
  normalizeStateName,
  matchesClientSearch,
  generateSuggestedClientCode,
} from '../../utils/formValidation.js';
import { handleFormEnterKeyDown } from '../../utils/formNavigation.js';
import { useMasterStatuses } from '../masters/useMasterStatuses.js';
import { useMasterServices, useMasterFeatures } from '../masters/useMasterClientCatalog.js';
import '../../styles/ClientManagementPage.css';
import '../../styles/TicketManagementPage.css';

const API_URL = `${API_BASE}/clients`;

const EMPTY_FORM = {
  clientCode: '',
  companyName: '',
  name: '',
  mobileNumber: '',
  whatsappNumber: '',
  email: '',
  website: '',
  state: '',
  monthlyRental: '',
  registrationDate: '',
  address: '',
  aadhaarNumber: '',
  panNumber: '',
  gstNumber: '',
  services: [],
  features: [],
  status: 'active',
};

const CLIENT_STAT_CONFIG = {
  total: {
    key: 'total',
    title: 'Total Registered Clients List',
    color: '#4f46e5',
    pillBg: '#e0e7ff',
    pillColor: '#3730a3',
    pillBorder: '#c7d2fe',
  },
  active: {
    key: 'active',
    title: 'Active Clients List',
    color: '#059669',
    pillBg: '#d1fae5',
    pillColor: '#065f46',
    pillBorder: '#a7f3d0',
  },
  revenue: {
    key: 'revenue',
    title: 'Monthly Rental Revenue List',
    color: '#6366f1',
    pillBg: '#eef2ff',
    pillColor: '#3730a3',
    pillBorder: '#c7d2fe',
  },
  services: {
    key: 'services',
    title: 'Subscribed Services Clients List',
    color: '#2563eb',
    pillBg: '#dbeafe',
    pillColor: '#1e40af',
    pillBorder: '#bfdbfe',
  },
  features: {
    key: 'features',
    title: 'Active Features Clients List',
    color: '#0d9488',
    pillBg: '#ccfbf1',
    pillColor: '#115e59',
    pillBorder: '#99f6e4',
  },
};

function formatCurrency(amount) {
  const num = Number(amount) || 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(num);
}

function getSafeWebsiteHref(rawSite) {
  const s = String(rawSite || '').trim();
  if (!s) return null;
  const lower = s.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:')
  ) {
    return null;
  }
  const candidate = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname || !parsed.hostname.includes('.')) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function getTodayDateInput() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function toDateInputValue(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const parsed = new Date(s);
  if (Number.isNaN(parsed.getTime())) return '';
  const y = parsed.getFullYear();
  const m = String(parsed.getMonth() + 1).padStart(2, '0');
  const d = String(parsed.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDate(isoStr) {
  if (!isoStr) return '—';
  try {
    const raw = String(isoStr).trim();
    const d = /^\d{4}-\d{2}-\d{2}$/.test(raw)
      ? (() => {
          const [y, m, day] = raw.split('-').map(Number);
          return new Date(y, m - 1, day);
        })()
      : new Date(raw);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '—';
  }
}

async function readResponse(res) {
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text || `HTTP ${res.status}` };
  }
  if (!res.ok) {
    throw new Error(data.error || data.message || `Request failed (${res.status})`);
  }
  return data;
}

function sortClientsDescending(a, b) {
  const timeA = new Date(a.createdAt || 0).getTime();
  const timeB = new Date(b.createdAt || 0).getTime();
  if (!isNaN(timeA) && !isNaN(timeB) && timeB !== timeA) {
    return timeB - timeA;
  }
  return String(b.id || '').localeCompare(String(a.id || ''), undefined, {
    numeric: true,
  });
}

export default function ClientManagementPage({ isAdmin = true }) {
  const [clients, setClients] = useState([]);
  const { clientStatuses, getStatusLabel: getMasterClientStatusLabel, getStatusColor } = useMasterStatuses();
  const { serviceNames, loadedFromApi: servicesLoadedFromApi } = useMasterServices();
  const { featureNames, loadedFromApi: featuresLoadedFromApi } = useMasterFeatures();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Search & Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [stateFilter, setStateFilter] = useState('all');
  const [serviceFilter, setServiceFilter] = useState('all');
  const [featureFilter, setFeatureFilter] = useState('all');
  const [cardFilter, setCardFilter] = useState(null);

  // Modals
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingClient, setEditingClient] = useState(null);
  const [viewingClient, setViewingClient] = useState(null);
  const [clientToDelete, setClientToDelete] = useState(null);
  const [contactDialog, setContactDialog] = useState(null);

  // Bulk Import Modal state
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [importFileName, setImportFileName] = useState('');
  const [importAnalysis, setImportAnalysis] = useState(null);
  const [columnMapping, setColumnMapping] = useState({});
  const [autoFillWhatsappFromMobile, setAutoFillWhatsappFromMobile] = useState(true);
  const [autoGenerateImportCodes, setAutoGenerateImportCodes] = useState(false);
  const [defaultImportRegDate, setDefaultImportRegDate] = useState('');
  const [fallbackCompanyFromName, setFallbackCompanyFromName] = useState(false);
  const [defaultImportServices, setDefaultImportServices] = useState([]);
  const [defaultImportFeatures, setDefaultImportFeatures] = useState([]);
  const [importPreviewFilter, setImportPreviewFilter] = useState('all');
  const [importResult, setImportResult] = useState(null);
  const [importError, setImportError] = useState('');
  const [importing, setImporting] = useState(false);
  const [duplicateMode, setDuplicateMode] = useState('skip');
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const importFileInputRef = useRef(null);

  // Admin KYC reveal & edit loader state
  const [revealedKyc, setRevealedKyc] = useState(null);
  const [revealingKyc, setRevealingKyc] = useState(false);
  const [loadingEditKyc, setLoadingEditKyc] = useState(false);
  const editFetchTokenRef = useRef(0);

  // Download dropdown state
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false);
  const downloadMenuRef = useRef(null);

  // Pagination state (keeps 400+ client tables ultra-responsive)
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Form state
  const [autoGenerateClientCode, setAutoGenerateClientCode] = useState(true);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [removingViewTag, setRemovingViewTag] = useState('');
  const [viewTagError, setViewTagError] = useState('');

  useEffect(() => {
    setViewTagError('');
    setRemovingViewTag('');
    setRevealedKyc(null);
    setRevealingKyc(false);
  }, [viewingClient?.id]);

  useEffect(() => {
    fetchClients();
  }, []);

  useEffect(() => {
    if (!downloadMenuOpen) return;
    function handleOutside(e) {
      if (downloadMenuRef.current && !downloadMenuRef.current.contains(e.target)) {
        setDownloadMenuOpen(false);
      }
    }
    function handleEsc(e) {
      if (e.key === 'Escape') setDownloadMenuOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [downloadMenuOpen]);

  // Reset pagination whenever filters or search change
  useEffect(() => {
    setCurrentPage(1);
  }, [search, statusFilter, stateFilter, serviceFilter, featureFilter, cardFilter, pageSize]);

  // Close topmost open modal on Escape key for smooth keyboard UX
  useEffect(() => {
    function handleModalEscape(e) {
      if (e.key !== 'Escape') return;
      if (contactDialog) {
        setContactDialog(null);
      } else if (clientToDelete && !deleting) {
        setClientToDelete(null);
      } else if (importDialogOpen && !importing) {
        setImportDialogOpen(false);
      } else if (dialogOpen && !saving) {
        setDialogOpen(false);
      } else if (viewingClient) {
        setViewingClient(null);
      }
    }
    window.addEventListener('keydown', handleModalEscape);
    return () => window.removeEventListener('keydown', handleModalEscape);
  }, [contactDialog, clientToDelete, deleting, importDialogOpen, importing, dialogOpen, saving, viewingClient]);

  async function fetchClients() {
    try {
      setLoading(true);
      setError('');
      const res = await fetch(API_URL, {
        headers: {
          Authorization: `Bearer ${getToken()}`,
        },
      });
      const data = await readResponse(res);
      const rawList = Array.isArray(data.clients) ? data.clients : [];
      const list = rawList.map((c) => ({
        ...c,
        features: (Array.isArray(c.features) ? c.features : []).filter((f) => f !== 'SMS'),
        servicesFeatures: (Array.isArray(c.servicesFeatures) ? c.servicesFeatures : []).filter((f) => f !== 'SMS'),
      }));
      setClients(list.slice().sort(sortClientsDescending));
    } catch (err) {
      setError(err.message || 'Failed to load clients.');
    } finally {
      setLoading(false);
    }
  }

  function showNotice(msg) {
    setNotice(msg);
    setTimeout(() => setNotice(''), 3000);
  }

  function openCreateDialog() {
    if (!isAdmin) return;
    editFetchTokenRef.current += 1;
    setLoadingEditKyc(false);
    setEditingClient(null);
    setAutoGenerateClientCode(true);
    setForm({
      ...EMPTY_FORM,
      status: 'active',
      registrationDate: '',
    });
    setFormError('');
    setFieldErrors({});
    setDialogOpen(true);
  }

  async function openEditDialog(client) {
    if (!isAdmin) return;
    setEditingClient(client);
    setAutoGenerateClientCode(false);
    const rawServices = Array.isArray(client.services)
      ? [...client.services]
      : Array.isArray(client.servicesFeatures)
      ? [...client.servicesFeatures]
      : [];
    const clientServices = [];
    const seenServices = new Set();
    for (const raw of rawServices) {
      const val = String(raw || '').trim();
      const norm = val.toLowerCase();
      if (!val || seenServices.has(norm)) continue;
      seenServices.add(norm);
      clientServices.push(masterServiceByLower.get(norm) || val);
    }

    const rawFeatures = Array.isArray(client.features) ? [...client.features] : [];
    const clientFeatures = [];
    const seenFeatures = new Set();
    for (const raw of rawFeatures) {
      const val = String(raw || '').trim();
      const norm = val.toLowerCase();
      if (!val || seenFeatures.has(norm)) continue;
      seenFeatures.add(norm);
      clientFeatures.push(masterFeatureByLower.get(norm) || val);
    }

    const extractedState = client.state || extractClientState(client.cityState);
    const canonicalState =
      INDIA_STATES.find(
        (st) => normalizeStateName(st) === normalizeStateName(extractedState)
      ) || extractedState;
    const isAadhaarMasked = /^X{4}-/i.test(String(client.aadhaarNumber || ''));
    const isPanMasked = /^X{5,}/i.test(String(client.panNumber || ''));

    setForm({
      clientCode: client.clientCode || '',
      companyName: client.companyName || '',
      name: client.name || '',
      mobileNumber: client.mobileNumber || '',
      whatsappNumber: client.whatsappNumber || '',
      email: client.email || '',
      website: client.website || '',
      state: canonicalState,
      monthlyRental:
        client.monthlyRental !== undefined && client.monthlyRental !== null
          ? String(client.monthlyRental)
          : '',
      registrationDate: toDateInputValue(client.registrationDate || client.createdAt),
      address: client.address || '',
      aadhaarNumber: isAadhaarMasked ? '' : client.aadhaarNumber || '',
      panNumber: isPanMasked ? '' : client.panNumber || '',
      gstNumber: client.gstNumber || '',
      services: clientServices,
      features: clientFeatures,
      status: normalizeClientStatus(client.status),
    });

    setFormError('');
    setFieldErrors({});
    setDialogOpen(true);

    // Fetch unmasked sensitive KYC details on demand (Admin only)
    const token = ++editFetchTokenRef.current;
    try {
      setLoadingEditKyc(true);
      const res = await fetch(`${API_URL}/${encodeURIComponent(client.id)}`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      const data = await readResponse(res);
      if (editFetchTokenRef.current !== token) return;
      if (data?.client) {
        setForm((prev) => ({
          ...prev,
          aadhaarNumber: data.client.aadhaarNumber || '',
          panNumber: data.client.panNumber || '',
        }));
      }
    } catch {
      // Non-sensitive fields remain editable even if KYC detail load fails
    } finally {
      if (editFetchTokenRef.current === token) {
        setLoadingEditKyc(false);
      }
    }
  }

  async function handleToggleRevealKyc(client) {
    if (!isAdmin || !client?.id) return;
    if (revealedKyc?.id === client.id) {
      setRevealedKyc(null);
      return;
    }
    try {
      setRevealingKyc(true);
      const res = await fetch(`${API_URL}/${encodeURIComponent(client.id)}`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      const data = await readResponse(res);
      if (data?.client) {
        setRevealedKyc({
          id: client.id,
          aadhaarNumber: data.client.aadhaarNumber || '',
          panNumber: data.client.panNumber || '',
        });
      }
    } catch (err) {
      setViewTagError(err.message || 'Unable to reveal protected KYC fields.');
    } finally {
      setRevealingKyc(false);
    }
  }

  function handleFormChange(field, value) {
    let nextVal = value;
    let nextCodeError = undefined;
    if (field === 'clientCode') {
      nextVal = sanitizeClientCode(value);
      const trimmedCode = String(nextVal || '').trim();
      if (!editingClient && trimmedCode && autoGenerateClientCode) {
        setAutoGenerateClientCode(false);
      }
      const excludeLower = String(editingClient?.id || '').trim().toLowerCase();
      if (!trimmedCode && (Boolean(editingClient) || !autoGenerateClientCode)) {
        nextCodeError = 'Client Code is required (enter a unique code or enable auto-generation).';
      } else if (trimmedCode) {
        const dup = existingCodeMap.get(trimmedCode.toLowerCase());
        if (dup && String(dup.id || '').trim().toLowerCase() !== excludeLower) {
          nextCodeError = `Duplicate Client Code: "${trimmedCode}" is already assigned to ${
            dup.companyName || dup.name || 'another client'
          }.`;
        } else {
          nextCodeError = '';
        }
      } else {
        nextCodeError = '';
      }
    } else if (field === 'mobileNumber') {
      nextVal = sanitizeDigits(value, 15);
    } else if (field === 'whatsappNumber') {
      nextVal = sanitizeDigits(value, 10);
    } else if (field === 'aadhaarNumber') {
      nextVal = sanitizeDigits(value, 12);
    } else if (field === 'panNumber') {
      nextVal = sanitizeAlphanumericUpper(value, 10);
    } else if (field === 'gstNumber') {
      nextVal = sanitizeAlphanumericUpper(value, 15);
    }
    setForm((prev) => ({ ...prev, [field]: nextVal }));
    if (field === 'clientCode' && nextCodeError !== undefined) {
      setFieldErrors((prev) => ({ ...prev, clientCode: nextCodeError }));
    } else if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: '' }));
    }
    if (formError) setFormError('');
  }

  const MONTHLY_RENTAL_STEP = 100;
  const MONTHLY_RENTAL_MIN = 0;
  const MONTHLY_RENTAL_MAX = 100000000;

  function adjustMonthlyRental(direction) {
    const raw = String(form.monthlyRental ?? '').trim();
    const current = raw === '' ? 0 : Number(raw);
    const base = Number.isFinite(current) ? current : 0;
    const rawNext = base + direction * MONTHLY_RENTAL_STEP;
    const clamped = Math.min(MONTHLY_RENTAL_MAX, Math.max(MONTHLY_RENTAL_MIN, rawNext));
    const rounded = Math.round(clamped * 100) / 100;
    handleFormChange('monthlyRental', String(rounded));
  }

  function handleSameAsMobile() {
    setForm((prev) => ({
      ...prev,
      whatsappNumber: sanitizeDigits(prev.mobileNumber, 10),
    }));
    if (fieldErrors.whatsappNumber) {
      setFieldErrors((prev) => ({ ...prev, whatsappNumber: '' }));
    }
  }

  // ── Multi-select Service & Feature handlers ──
  function toggleFormTag(field, value) {
    setForm((prev) => ({
      ...prev,
      [field]: toggleSelectionItem(prev[field], value),
    }));
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: '' }));
    }
  }

  function removeFormTag(field, valueToRemove) {
    setForm((prev) => ({
      ...prev,
      [field]: (Array.isArray(prev[field]) ? prev[field] : []).filter(
        (item) => item !== valueToRemove
      ),
    }));
  }

  async function handleSaveClient(e) {
    e.preventDefault();
    setFormError('');

    if (!isAdmin) {
      setFormError('Only administrators can add or edit clients.');
      return;
    }

    const effectiveState = form.state || '';

    const errs = validateClientForm(
      {
        ...form,
        state: effectiveState,
      },
      {
        requireClientCode: Boolean(editingClient) || !autoGenerateClientCode,
        requireWhatsapp: Boolean(editingClient),
        existingClients: clients,
        excludeClientId: editingClient?.id || '',
      }
    );
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      setFormError(firstErrorMessage(errs));
      return;
    }
    setFieldErrors({});

    const trimmedCode = String(form.clientCode || '').trim();
    const trimmedName = form.name.trim();
    const trimmedCompany = form.companyName.trim();
    const trimmedMobile = form.mobileNumber.trim();

    try {
      setSaving(true);
      const payload = {
        clientCode: trimmedCode,
        companyName: trimmedCompany,
        name: trimmedName,
        mobileNumber: trimmedMobile,
        whatsappNumber: form.whatsappNumber.trim(),
        email: form.email.trim(),
        website: form.website.trim(),
        state: String(effectiveState || '').trim(),
        cityState: String(effectiveState || '').trim(),
        monthlyRental: Number(form.monthlyRental) || 0,
        registrationDate: String(form.registrationDate || '').trim(),
        address: form.address.trim(),
        ...(loadingEditKyc
          ? {}
          : {
              aadhaarNumber: String(form.aadhaarNumber || '').trim(),
              panNumber: String(form.panNumber || '').trim().toUpperCase(),
            }),
        gstNumber: String(form.gstNumber || '').trim().toUpperCase(),
        services: form.services,
        features: form.features,
        status: form.status,
      };

      if (editingClient) {
        const res = await fetch(`${API_URL}/${encodeURIComponent(editingClient.id)}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${getToken()}`,
          },
          body: JSON.stringify(payload),
        });
        const data = await readResponse(res);
        const returnedClient = data.client;
        const expectedClientId = String(editingClient.id).trim().toLowerCase();
        const returnedClientId = String(returnedClient?.id || '').trim().toLowerCase();
        if (
          !returnedClient ||
          typeof returnedClient !== 'object' ||
          Array.isArray(returnedClient) ||
          !expectedClientId ||
          returnedClientId !== expectedClientId
        ) {
          throw new Error('Client update returned an invalid record. Please reload and try again.');
        }
        setClients((prev) =>
          prev.map((c) =>
            c && String(c.id).trim().toLowerCase() === expectedClientId
              ? {
                  ...returnedClient,
                  id: c.id,
                  tickets: Array.isArray(returnedClient.tickets)
                    ? returnedClient.tickets
                    : c.tickets || [],
                  ticketCount: Number.isFinite(Number(returnedClient.ticketCount))
                    ? Number(returnedClient.ticketCount)
                    : Array.isArray(returnedClient.tickets)
                    ? returnedClient.tickets.length
                    : c.ticketCount || 0,
                }
              : c
          )
        );
        showNotice(`✓ Client "${trimmedCompany}" updated successfully.`);
      } else {
        const res = await fetch(API_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${getToken()}`,
          },
          body: JSON.stringify(payload),
        });
        const data = await readResponse(res);
        setClients((prev) => [data.client, ...prev]);
        showNotice(
          `✓ Client "${trimmedCompany}" (${data.client?.clientCode || trimmedCode}) created successfully.`
        );
      }

      setDialogOpen(false);
      setEditingClient(null);
      setForm(EMPTY_FORM);
    } catch (err) {
      setFormError(err.message || 'Failed to save client.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteClient() {
    if (!isAdmin || !clientToDelete) return;
    try {
      setDeleting(true);
      const res = await fetch(`${API_URL}/${encodeURIComponent(clientToDelete.id)}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${getToken()}`,
        },
      });
      await readResponse(res);
      setClients((prev) => prev.filter((c) => c.id !== clientToDelete.id));
      setViewingClient((prev) => (prev && prev.id === clientToDelete.id ? null : prev));
      showNotice(`✓ Client "${clientToDelete.companyName || clientToDelete.name}" deleted.`);
      setClientToDelete(null);
    } catch (err) {
      setError(err.message || 'Failed to delete client.');
    } finally {
      setDeleting(false);
    }
  }

  // ── Bulk CSV / Excel Intelligent Import Handlers ──
  const existingMobileMap = useMemo(() => {
    const map = new Map();
    clients.forEach((c) => {
      const digits = String(c.mobileNumber || '').replace(/\D/g, '');
      if (digits) {
        map.set(digits, c);
        if (digits.length === 12 && digits.startsWith('91')) {
          map.set(digits.slice(2), c);
        }
      }
    });
    return map;
  }, [clients]);

  const existingCodeMap = useMemo(() => {
    const map = new Map();
    clients.forEach((c) => {
      const code = String(c.clientCode || '').trim().toLowerCase();
      if (code) map.set(code, c);
    });
    return map;
  }, [clients]);

  const nextSuggestedClientCode = useMemo(
    () => generateSuggestedClientCode(clients),
    [clients]
  );

  const mappedTargetCounts = useMemo(() => {
    const counts = new Map();
    Object.values(columnMapping).forEach((fieldKey) => {
      if (!fieldKey || fieldKey === SECURITY_IGNORED_FIELD) return;
      counts.set(fieldKey, (counts.get(fieldKey) || 0) + 1);
    });
    return counts;
  }, [columnMapping]);

  const selectedRentalHeader = useMemo(() => {
    for (const [headerKey, targetField] of Object.entries(columnMapping)) {
      if (targetField === 'monthlyRental') return headerKey;
    }
    return '';
  }, [columnMapping]);

  const hasSeparateWhatsappMapped = useMemo(
    () => Object.values(columnMapping).includes('whatsappNumber'),
    [columnMapping]
  );

  const missingRequiredMappings = useMemo(() => {
    return RI_DESK_CLIENT_FIELDS.filter(
      (f) => f.required && (mappedTargetCounts.get(f.key) || 0) === 0
    );
  }, [mappedTargetCounts]);

  const transformedImportRows = useMemo(() => {
    if (!importAnalysis) return [];
    return transformMappedRows(importAnalysis.rawRows, columnMapping, {
      columnInfos: importAnalysis.columnInfos,
      autoFillWhatsappFromMobile,
      defaultRegistrationDate: defaultImportRegDate,
      fallbackCompanyFromName,
      defaultServices: defaultImportServices,
      defaultFeatures: defaultImportFeatures,
      autoGenerateMissingCodes: autoGenerateImportCodes,
      existingClients: clients,
    });
  }, [
    importAnalysis,
    columnMapping,
    autoFillWhatsappFromMobile,
    defaultImportRegDate,
    fallbackCompanyFromName,
    defaultImportServices,
    defaultImportFeatures,
    autoGenerateImportCodes,
    clients,
  ]);

  const importSummary = useMemo(() => {
    let validNewCount = 0;
    let duplicateCount = 0;
    let invalidCount = 0;
    let missingClientCodeCount = 0;
    let missingCompanyCount = 0;
    let missingRegDateCount = 0;
    let missingServicesCount = 0;
    let missingFeaturesCount = 0;
    const seenFileCodes = new Map();
    const seenFileMobiles = new Set();

    const annotatedRows = transformedImportRows.map((row) => {
      if (row._missingClientCode) missingClientCodeCount++;
      if (row._missingCompanyName) missingCompanyCount++;
      if (row._missingRegDate) missingRegDateCount++;
      if (row._missingServices) missingServicesCount++;
      if (row._missingFeatures) missingFeaturesCount++;

      const canonicalMob =
        row.mobileNumber.length === 12 && row.mobileNumber.startsWith('91')
          ? row.mobileNumber.slice(2)
          : row.mobileNumber;
      const dbByMobPre = existingMobileMap.get(row.mobileNumber) || existingMobileMap.get(canonicalMob) || null;

      // Preserve existing DB clientCode when updating by Mobile even if sheet's Client Code cell is blank
      let workingRow = row;
      let rowErrors = Array.isArray(row._rowErrors) ? [...row._rowErrors] : [];
      if (
        row._missingClientCode &&
        !row.clientCode &&
        dbByMobPre &&
        duplicateMode === 'update' &&
        dbByMobPre.clientCode
      ) {
        rowErrors = rowErrors.filter((e) => e !== 'Missing Client Code');
        workingRow = {
          ...row,
          clientCode: dbByMobPre.clientCode,
          _rowErrors: rowErrors,
          _validationError: rowErrors.join('; '),
        };
      }

      if (workingRow._validationError) {
        invalidCount++;
        return { ...workingRow, _status: 'error', _statusReason: workingRow._validationError };
      }

      const codeKey = String(workingRow.clientCode || '').trim().toLowerCase();
      const dbByCode = codeKey ? existingCodeMap.get(codeKey) : null;
      const dbByMob = dbByMobPre;

      if (dbByCode && dbByMob && dbByCode.id !== dbByMob.id) {
        invalidCount++;
        return {
          ...workingRow,
          _status: 'error',
          _statusReason: `Conflict: Client Code "${workingRow.clientCode}" and Mobile "${workingRow.mobileNumber}" match different existing clients.`,
        };
      }

      if (
        !dbByCode &&
        dbByMob &&
        duplicateMode === 'update' &&
        workingRow.clientCode &&
        dbByMob.clientCode &&
        workingRow.clientCode.toLowerCase() !== String(dbByMob.clientCode).trim().toLowerCase()
      ) {
        invalidCount++;
        return {
          ...workingRow,
          _status: 'error',
          _statusReason: `Conflict: Mobile matches existing Client Code "${dbByMob.clientCode}" (cannot overwrite with "${workingRow.clientCode}").`,
        };
      }

      const firstInFileCodeEntry = codeKey ? seenFileCodes.get(codeKey) : null;
      const inFileDupMob = Boolean(
        canonicalMob && (seenFileMobiles.has(workingRow.mobileNumber) || seenFileMobiles.has(canonicalMob))
      );

      if (
        firstInFileCodeEntry &&
        firstInFileCodeEntry.canonicalMob &&
        canonicalMob &&
        firstInFileCodeEntry.canonicalMob !== canonicalMob
      ) {
        invalidCount++;
        return {
          ...workingRow,
          _status: 'error',
          _statusReason: `Duplicate Client Code "${workingRow.clientCode}" already used by Row #${firstInFileCodeEntry.rowNumber} in this file.`,
        };
      }

      if (dbByCode || dbByMob || firstInFileCodeEntry || inFileDupMob) {
        duplicateCount++;
        const reason = dbByCode
          ? `Existing Client Code (${workingRow.clientCode})`
          : dbByMob
            ? `Existing Mobile (${workingRow.mobileNumber})`
            : firstInFileCodeEntry
              ? `Duplicate Client Code in file (${workingRow.clientCode})`
              : `Duplicate Mobile in file (${workingRow.mobileNumber})`;
        return { ...workingRow, _status: 'duplicate', _statusReason: reason };
      }

      if (codeKey) seenFileCodes.set(codeKey, { rowNumber: workingRow._rowNumber, canonicalMob });
      if (canonicalMob) {
        seenFileMobiles.add(workingRow.mobileNumber);
        seenFileMobiles.add(canonicalMob);
      }

      validNewCount++;
      return { ...workingRow, _status: 'new', _statusReason: 'Ready' };
    });

    const filteredRows = annotatedRows.filter((row) => {
      if (importPreviewFilter === 'ready') return row._status === 'new';
      if (importPreviewFilter === 'duplicate') return row._status === 'duplicate';
      if (importPreviewFilter === 'error') return row._status === 'error';
      return true;
    });

    const actionableCount =
      isAdmin && duplicateMode === 'update'
        ? validNewCount + duplicateCount
        : validNewCount;

    return {
      total: annotatedRows.length,
      validNewCount,
      duplicateCount,
      invalidCount,
      actionableCount,
      missingClientCodeCount,
      missingCompanyCount,
      missingRegDateCount,
      missingServicesCount,
      missingFeaturesCount,
      annotatedRows,
      filteredRows,
    };
  }, [
    transformedImportRows,
    existingCodeMap,
    existingMobileMap,
    duplicateMode,
    importPreviewFilter,
    isAdmin,
  ]);

  function openImportDialog() {
    if (!isAdmin) return;
    setImportFileName('');
    setImportAnalysis(null);
    setColumnMapping({});
    setAutoFillWhatsappFromMobile(true);
    setAutoGenerateImportCodes(false);
    setDefaultImportRegDate('');
    setFallbackCompanyFromName(false);
    setDefaultImportServices([]);
    setDefaultImportFeatures([]);
    setImportPreviewFilter('all');
    setImportResult(null);
    setImportError('');
    setDuplicateMode('skip');
    setIsDraggingFile(false);
    setImportDialogOpen(true);
  }

  function closeImportDialog() {
    if (importing) return;
    setImportDialogOpen(false);
  }

  async function processSelectedFile(file) {
    if (!file) return;
    setImportError('');
    setImportResult(null);
    setImportAnalysis(null);
    setColumnMapping({});
    setAutoGenerateImportCodes(false);
    setDefaultImportRegDate('');
    setFallbackCompanyFromName(false);
    setDefaultImportServices([]);
    setDefaultImportFeatures([]);
    setImportPreviewFilter('all');
    setImportFileName(file.name);

    const ext = file.name.split('.').pop()?.toLowerCase();
    if (!['csv', 'xlsx', 'xls', 'ods'].includes(ext)) {
      setImportError('Please select a valid .csv, .xlsx, .xls, or .ods file.');
      return;
    }

    try {
      const analysis = await readClientSpreadsheetFile(file);
      setImportAnalysis(analysis);
      setColumnMapping({ ...analysis.initialMapping });
      setAutoFillWhatsappFromMobile(!analysis.hasSeparateWhatsappColumn);
    } catch (err) {
      setImportError(err.message || 'Could not read the spreadsheet file.');
    }
  }

  function handleColumnMappingChange(headerKey, nextField) {
    const info = importAnalysis?.columnInfos?.find((c) => c.headerKey === headerKey);
    if (info?.isSecurityBlocked) return;

    setImportResult(null);
    setColumnMapping((prev) => {
      const next = { ...prev };
      const fieldMeta = nextField ? RI_DESK_FIELD_MAP.get(nextField) : null;
      if (nextField && fieldMeta && !fieldMeta.multiColumn) {
        for (const [k, existingTarget] of Object.entries(next)) {
          if (k !== headerKey && existingTarget === nextField) {
            next[k] = '';
          }
        }
      }
      next[headerKey] = nextField;
      return next;
    });
  }

  function handleSelectMonthlyRentalColumn(headerKey) {
    if (!headerKey) return;
    handleColumnMappingChange(headerKey, 'monthlyRental');
  }

  function handleImportFileInputChange(e) {
    const file = e.target.files?.[0];
    if (file) {
      processSelectedFile(file);
    }
    e.target.value = '';
  }

  function handleImportDrop(e) {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processSelectedFile(file);
    }
  }

  async function handleConfirmBulkImport() {
    if (importing || !isAdmin || !selectedRentalHeader || importSummary.actionableCount === 0) return;

    const effectiveDuplicateMode = duplicateMode === 'update' ? 'update' : 'skip';
    const payloadRows = transformedImportRows.map(
      ({
        _rowErrors,
        _validationError,
        _aadhaarMasked,
        _panMasked,
        _missingClientCode,
        _autoGeneratedCode,
        _missingCompanyName,
        _missingRegDate,
        _missingServices,
        _missingFeatures,
        ...rest
      }) => rest
    );

    if (payloadRows.length === 0) {
      setImportError('No rows available to import.');
      return;
    }

    try {
      setImporting(true);
      setImportError('');

      const res = await fetch(`${API_URL}/bulk`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${getToken()}`,
        },
        body: JSON.stringify({
          clients: payloadRows,
          duplicateMode: effectiveDuplicateMode,
          autoGenerateMissingCodes: autoGenerateImportCodes,
        }),
      });

      const data = await readResponse(res);
      await fetchClients();
      setImportResult({
        message: data.message || 'Bulk import completed.',
        importedCount: Number(data.importedCount || 0),
        updatedCount: Number(data.updatedCount || 0),
        skippedCount: Number(data.skippedCount || 0),
        failedCount: Number(data.failedCount ?? data.errorCount ?? 0),
        errors: Array.isArray(data.errors) ? data.errors : [],
        skippedRows: Array.isArray(data.skippedRows) ? data.skippedRows : [],
      });
      showNotice(`✓ ${data.message || 'Clients imported successfully!'}`);
    } catch (err) {
      setImportError(err.message || 'Failed to import clients.');
    } finally {
      setImporting(false);
    }
  }

  async function handleDownloadClients(format) {
    setDownloadMenuOpen(false);
    const listToExport = filteredClients.length > 0 ? filteredClients : clients;
    if (listToExport.length === 0) {
      showNotice('No clients available to download.');
      return;
    }
    try {
      await exportClientsSpreadsheet(listToExport, format);
      showNotice(
        `✓ Downloaded ${listToExport.length} client${listToExport.length === 1 ? '' : 's'} as .${format}`
      );
    } catch (err) {
      setError(err.message || 'Failed to download clients.');
    }
  }

  // Instant inline client status toggle (Active / Inactive)
  async function handleStatusChange(client, newStatus) {
    if (!isAdmin || !client || !newStatus) return;
    const oldStatus = client.status || 'active';
    if (oldStatus === newStatus) return;

    // Optimistic UI update
    setClients((prev) =>
      prev.map((c) => (c.id === client.id ? { ...c, status: newStatus } : c))
    );

    try {
      const response = await fetch(
        `${API_URL}/${encodeURIComponent(client.id)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${getToken()}`,
          },
          body: JSON.stringify({ status: newStatus }),
        }
      );

      const data = await readResponse(response);
      if (data?.client) {
        setClients((prev) =>
          prev.map((c) =>
            c.id === client.id ? { ...c, ...data.client, tickets: c.tickets, ticketCount: c.ticketCount } : c
          )
        );
      }
      showNotice(
        `✓ Status set to ${getMasterClientStatusLabel('client', newStatus) || getClientStatusLabel(newStatus)} for ${client.companyName || client.name}.`
      );
    } catch (err) {
      // Revert optimistic update on error
      setClients((prev) =>
        prev.map((c) => (c.id === client.id ? { ...c, status: oldStatus } : c))
      );
      alert(err.message || 'Failed to update client status.');
    }
  }

  async function handleRemoveViewTag(field, itemValue) {
    if (!isAdmin || !viewingClient || removingViewTag) return;
    if (field !== 'services' && field !== 'features') return;

    const currentList = Array.isArray(viewingClient[field])
      ? viewingClient[field]
      : [];
    const nextList = currentList.filter((item) => item !== itemValue);
    const clientId = viewingClient.id;
    const tagKey = `${field}:${itemValue}`;

    try {
      setRemovingViewTag(tagKey);
      setViewTagError('');

      const response = await fetch(
        `${API_URL}/${encodeURIComponent(clientId)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${getToken()}`,
          },
          body: JSON.stringify({ [field]: nextList }),
        }
      );

      const data = await readResponse(response);
      const updatedClient = data?.client;

      const patchClient = (target) => ({
        ...target,
        ...(updatedClient || {}),
        [field]: Array.isArray(updatedClient?.[field])
          ? updatedClient[field]
          : nextList,
        tickets: target.tickets,
        ticketCount: target.ticketCount,
      });

      setClients((prev) =>
        prev.map((c) => (c.id === clientId ? patchClient(c) : c))
      );
      setViewingClient((prev) =>
        prev && prev.id === clientId ? patchClient(prev) : prev
      );
      showNotice(
        `✓ Removed "${itemValue}" from ${
          field === 'services' ? 'Services' : 'Features'
        }.`
      );
    } catch (err) {
      setViewTagError(
        err.message ||
          `Failed to remove ${field === 'services' ? 'service' : 'feature'}.`
      );
    } finally {
      setRemovingViewTag('');
    }
  }

  const masterServiceByLower = useMemo(
    () =>
      new Map(
        serviceNames
          .map((s) => String(s || '').trim())
          .filter(Boolean)
          .map((s) => [s.toLowerCase(), s])
      ),
    [serviceNames]
  );
  const masterFeatureByLower = useMemo(
    () =>
      new Map(
        featureNames
          .map((f) => String(f || '').trim())
          .filter(Boolean)
          .map((f) => [f.toLowerCase(), f])
      ),
    [featureNames]
  );

  function getClientMasterServices(client) {
    if (!Array.isArray(client?.services)) return [];
    const seen = new Set();
    const list = [];
    for (const s of client.services) {
      const val = String(s || '').trim();
      const norm = val.toLowerCase();
      if (!val || seen.has(norm)) continue;
      if (servicesLoadedFromApi && !masterServiceByLower.has(norm)) continue;
      seen.add(norm);
      list.push(masterServiceByLower.get(norm) || val);
    }
    return list;
  }

  function getClientMasterFeatures(client) {
    if (!Array.isArray(client?.features)) return [];
    const seen = new Set();
    const list = [];
    for (const f of client.features) {
      const val = String(f || '').trim();
      const norm = val.toLowerCase();
      if (!val || seen.has(norm)) continue;
      if (featuresLoadedFromApi && !masterFeatureByLower.has(norm)) continue;
      seen.add(norm);
      list.push(masterFeatureByLower.get(norm) || val);
    }
    return list;
  }

  // Distinct active Master services and features actually assigned to registered clients (for stat cards)
  const activeClientServices = useMemo(() => {
    const set = new Set();
    clients.forEach((c) => {
      getClientMasterServices(c).forEach((s) => set.add(String(s).trim()));
    });
    return Array.from(set).sort();
  }, [clients, masterServiceByLower, servicesLoadedFromApi]);

  const activeClientFeatures = useMemo(() => {
    const set = new Set();
    clients.forEach((c) => {
      getClientMasterFeatures(c).forEach((f) => set.add(String(f).trim()));
    });
    return Array.from(set).sort();
  }, [clients, masterFeatureByLower, featuresLoadedFromApi]);

  // Masters catalog lists for filter dropdowns (single source of truth)
  const allUsedServices = useMemo(() => [...serviceNames].sort(), [serviceNames]);
  const allUsedFeatures = useMemo(() => [...featureNames].sort(), [featureNames]);

  // Statistics
  const totalRevenue = useMemo(() => {
    return clients
      .filter((c) => normalizeClientStatus(c.status) === 'active')
      .reduce((sum, c) => sum + (Number(c.monthlyRental) || 0), 0);
  }, [clients]);

  const activeClientsCount = useMemo(() => {
    return clients.filter((c) => normalizeClientStatus(c.status) === 'active').length;
  }, [clients]);

  const inactiveClientsCount = useMemo(
    () => Math.max(0, clients.length - activeClientsCount),
    [clients.length, activeClientsCount]
  );

  const payingActiveClientsCount = useMemo(() => {
    return clients.filter(
      (c) => normalizeClientStatus(c.status) === 'active' && (Number(c.monthlyRental) || 0) > 0
    ).length;
  }, [clients]);

  const clientsWithServicesCount = useMemo(() => {
    return clients.filter((c) => getClientMasterServices(c).length > 0).length;
  }, [clients, masterServiceByLower, servicesLoadedFromApi]);

  const clientsWithFeaturesCount = useMemo(() => {
    return clients.filter((c) => getClientMasterFeatures(c).length > 0).length;
  }, [clients, masterFeatureByLower, featuresLoadedFromApi]);

  function handleStatCardToggle(cardKey) {
    const isDeactivating = cardFilter === cardKey;
    if (isDeactivating) {
      setCardFilter(null);
      if (cardKey === 'active' || cardKey === 'revenue') {
        setStatusFilter('all');
      }
      return;
    }

    setSearch('');
    setStateFilter('all');
    setServiceFilter('all');
    setFeatureFilter('all');
    setCardFilter(cardKey);
    if (cardKey === 'active' || cardKey === 'revenue') {
      setStatusFilter('active');
    } else {
      setStatusFilter('all');
    }
  }

  // Filtered clients list
  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase();
    let result = clients.filter((client) => {
      // Interactive card filter
      if (cardFilter === 'active' && normalizeClientStatus(client.status) !== 'active') return false;
      if (
        cardFilter === 'revenue' &&
        (normalizeClientStatus(client.status) !== 'active' || (Number(client.monthlyRental) || 0) <= 0)
      ) {
        return false;
      }
      if (cardFilter === 'services' && getClientMasterServices(client).length === 0) {
        return false;
      }
      if (cardFilter === 'features' && getClientMasterFeatures(client).length === 0) {
        return false;
      }

      if (statusFilter !== 'all' && normalizeClientStatus(client.status) !== statusFilter) {
        return false;
      }

      if (stateFilter !== 'all') {
        const clientState = normalizeStateName(client.state || extractClientState(client.cityState));
        if (clientState !== normalizeStateName(stateFilter)) return false;
      }

      if (serviceFilter !== 'all') {
        const hasService = getClientMasterServices(client).includes(serviceFilter);
        if (!hasService) return false;
      }

      if (featureFilter !== 'all') {
        const hasFeature = getClientMasterFeatures(client).includes(featureFilter);
        if (!hasFeature) return false;
      }

      if (!q) return true;
      return matchesClientSearch(
        client,
        q,
        formatDate(client.registrationDate || client.createdAt)
      );
    });

    if (cardFilter === 'revenue') {
      result = [...result].sort(
        (a, b) => (Number(b.monthlyRental) || 0) - (Number(a.monthlyRental) || 0)
      );
    } else {
      result = [...result].sort(sortClientsDescending);
    }

    return result;
  }, [
    clients,
    search,
    statusFilter,
    stateFilter,
    serviceFilter,
    featureFilter,
    cardFilter,
    masterServiceByLower,
    masterFeatureByLower,
    servicesLoadedFromApi,
    featuresLoadedFromApi,
  ]);

  const effectivePageSize = pageSize;
  const totalPages = Math.max(1, Math.ceil(filteredClients.length / effectivePageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const pageStartIndex = (safeCurrentPage - 1) * effectivePageSize;
  const paginatedClients = filteredClients.slice(
    pageStartIndex,
    pageStartIndex + effectivePageSize
  );

  return (
    <div className="client-page">
      {/* ── Page Header ── */}
      <div className="client-page-header">
        <div>
          <h1 className="db-page-title">Manage Clients</h1>
        </div>

        <div className="client-header-actions ticket-header-actions">
          <div className="client-download-wrap" ref={downloadMenuRef}>
            <button
              type="button"
              className="client-download-btn"
              onClick={() => setDownloadMenuOpen((prev) => !prev)}
              disabled={clients.length === 0}
              title={
                clients.length === 0
                  ? 'No clients to download yet'
                  : 'Download clients list as CSV or Excel (.xlsx)'
              }
              aria-haspopup="menu"
              aria-expanded={downloadMenuOpen}
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              <span>Export</span>
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </button>

            {downloadMenuOpen && (
              <div className="client-download-menu" role="menu">
                <div className="client-download-menu-meta">
                  Export {(filteredClients.length > 0 ? filteredClients : clients).length} client
                  {(filteredClients.length > 0 ? filteredClients : clients).length === 1 ? '' : 's'}
                </div>
                <button
                  type="button"
                  role="menuitem"
                  className="client-download-menu-item"
                  onClick={() => handleDownloadClients('xlsx')}
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="7 10 12 15 17 10" />
                    <line x1="12" y1="15" x2="12" y2="3" />
                  </svg>
                  <span>Excel (.xlsx)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="client-download-menu-item"
                  onClick={() => handleDownloadClients('csv')}
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="7 10 12 15 17 10" />
                    <line x1="12" y1="15" x2="12" y2="3" />
                  </svg>
                  <span>CSV (.csv)</span>
                </button>
              </div>
            )}
          </div>

          {isAdmin && (
            <button
              type="button"
              className="client-import-btn"
              onClick={openImportDialog}
              title="Bulk import clients from .csv or .xlsx spreadsheet"
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="17 8 12 3 7 8" />
                <line x1="12" y1="3" x2="12" y2="15" />
              </svg>
              <span>Import CSV / Excel</span>
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              className="ticket-create-button client-create-btn"
              onClick={openCreateDialog}
            >
              + Add Client
            </button>
          )}
        </div>
      </div>

      {/* ── Overview Statistics Cards (Accessible & Filterable) ── */}
      <div className="client-stat-grid" role="region" aria-label="Client statistics overview">
        {/* Total Clients Card */}
        <div
          role="button"
          tabIndex={0}
          aria-pressed={cardFilter === 'total'}
          aria-label={`Total Clients: ${clients.length}. Click to view all clients.`}
          title={`Click to view all ${clients.length} clients (${activeClientsCount} active, ${inactiveClientsCount} inactive)`}
          className={`client-stat-card ${cardFilter === 'total' ? 'active' : ''}`}
          style={{
            '--card-accent': '#4f46e5',
            '--card-bg': '#f5f3ff',
            '--card-border': '#c7d2fe',
          }}
          onClick={() => handleStatCardToggle('total')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleStatCardToggle('total');
            }
          }}
        >
          <div className="client-stat-label">Total Clients</div>
          <div className="client-stat-num">{clients.length}</div>
          <div className="client-stat-sub">
            {activeClientsCount} active{inactiveClientsCount > 0 ? ` · ${inactiveClientsCount} inactive` : ''}
          </div>
        </div>

        {/* Active Clients Card */}
        <div
          role="button"
          tabIndex={0}
          aria-pressed={cardFilter === 'active'}
          aria-label={`Active Clients: ${activeClientsCount}. Click to filter active clients.`}
          title={`Click to filter active clients (${activeClientsCount} of ${clients.length})`}
          className={`client-stat-card stat-accent-green ${cardFilter === 'active' ? 'active' : ''}`}
          style={{
            '--card-accent': '#059669',
            '--card-bg': '#ecfdf5',
            '--card-border': '#a7f3d0',
          }}
          onClick={() => handleStatCardToggle('active')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleStatCardToggle('active');
            }
          }}
        >
          <div className="client-stat-label">Active Clients</div>
          <div className="client-stat-num">{activeClientsCount}</div>
          <div className="client-stat-sub">of {clients.length} registered</div>
        </div>

        {/* Monthly Rental Revenue Card */}
        <div
          role="button"
          tabIndex={0}
          aria-pressed={cardFilter === 'revenue'}
          aria-label={`Monthly Rental Revenue: ${formatCurrency(totalRevenue)}. Click to view paying clients.`}
          title={`Click to filter paying active clients (${payingActiveClientsCount} paying clients)`}
          className={`client-stat-card stat-accent-indigo ${cardFilter === 'revenue' ? 'active' : ''}`}
          style={{
            '--card-accent': '#4f46e5',
            '--card-bg': '#eef2ff',
            '--card-border': '#c7d2fe',
          }}
          onClick={() => handleStatCardToggle('revenue')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleStatCardToggle('revenue');
            }
          }}
        >
          <div className="client-stat-label">Monthly Rental Revenue</div>
          <div className="client-stat-num">{formatCurrency(totalRevenue)}</div>
          <div className="client-stat-sub">{payingActiveClientsCount} paying active</div>
        </div>

        {/* Total Services Card */}
        <div
          role="button"
          tabIndex={0}
          aria-pressed={cardFilter === 'services'}
          aria-label={`Total Services: ${activeClientServices.length}. Click to filter clients with services.`}
          title="Click to filter clients with active Master services"
          className={`client-stat-card stat-accent-blue ${cardFilter === 'services' ? 'active' : ''}`}
          style={{
            '--card-accent': '#2563eb',
            '--card-bg': '#eff6ff',
            '--card-border': '#bfdbfe',
          }}
          onClick={() => handleStatCardToggle('services')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleStatCardToggle('services');
            }
          }}
        >
          <div className="client-stat-label">Total Services</div>
          <div className="client-stat-num">{activeClientServices.length}</div>
          <div className="client-stat-sub">{clientsWithServicesCount} clients</div>
        </div>

        {/* Total Features Card */}
        <div
          role="button"
          tabIndex={0}
          aria-pressed={cardFilter === 'features'}
          aria-label={`Total Features: ${activeClientFeatures.length}. Click to filter clients with features.`}
          title="Click to filter clients with active Master features"
          className={`client-stat-card stat-accent-emerald ${cardFilter === 'features' ? 'active' : ''}`}
          style={{
            '--card-accent': '#0d9488',
            '--card-bg': '#f0fdfa',
            '--card-border': '#99f6e4',
          }}
          onClick={() => handleStatCardToggle('features')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleStatCardToggle('features');
            }
          }}
        >
          <div className="client-stat-label">Total Features</div>
          <div className="client-stat-num">{activeClientFeatures.length}</div>
          <div className="client-stat-sub">{clientsWithFeaturesCount} clients</div>
        </div>
      </div>

      {/* ── Filter & Search Toolbar ── */}
      <div className="client-toolbar">
        <div className="client-search-wrap">
          <svg
            className="client-search-icon"
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            type="search"
            className="client-search-input"
            placeholder="Search client code, company, name, phone, email, GST, state, address..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search clients"
          />
        </div>

        <div className="client-filters-wrap">
          <RoundedSelect
            className="client-filter-select select-state-filter"
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value)}
            aria-label="Filter by state"
          >
            <option value="all">All States</option>
            {INDIA_STATES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </RoundedSelect>

          <RoundedSelect
            className="client-filter-select select-status-filter"
            value={statusFilter}
            onChange={(e) => {
              const val = e.target.value;
              setStatusFilter(val);
              if (cardFilter === 'total' || cardFilter === 'active' || cardFilter === 'revenue') {
                setCardFilter(null);
              }
            }}
            aria-label="Filter by status"
          >
            <option value="all">All Statuses</option>
            {clientStatuses.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label} Only
              </option>
            ))}
          </RoundedSelect>

          <RoundedSelect
            className="client-filter-select select-services-filter"
            value={serviceFilter}
            onChange={(e) => {
              setServiceFilter(e.target.value);
              if (cardFilter === 'services') setCardFilter(null);
            }}
            aria-label="Filter by service"
          >
            <option value="all">All Services</option>
            {allUsedServices.map((svc) => (
              <option key={svc} value={svc}>
                {svc}
              </option>
            ))}
          </RoundedSelect>

          <RoundedSelect
            className="client-filter-select select-features-filter"
            value={featureFilter}
            onChange={(e) => {
              setFeatureFilter(e.target.value);
              if (cardFilter === 'features') setCardFilter(null);
            }}
            aria-label="Filter by feature"
          >
            <option value="all">All Features</option>
            {allUsedFeatures.map((feat) => (
              <option key={feat} value={feat}>
                {feat}
              </option>
            ))}
          </RoundedSelect>

          {(search || statusFilter !== 'all' || stateFilter !== 'all' || serviceFilter !== 'all' || featureFilter !== 'all' || cardFilter) && (
            <button
              type="button"
              className="client-clear-filters-btn"
              onClick={() => {
                setSearch('');
                setStatusFilter('all');
                setStateFilter('all');
                setServiceFilter('all');
                setFeatureFilter('all');
                setCardFilter(null);
              }}
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* ── Rows Filter Bar (Just Below Search Nav) ── */}
      <div className="client-rows-bar">
        <div className="client-rows-summary" aria-hidden="true" />

        <label className="client-pagesize-label">
          <span>Show:</span>
          <RoundedSelect
            className="client-filter-select client-pagesize-select"
            value={pageSize}
            onChange={(e) => setPageSize(Number(e.target.value))}
            aria-label="Clients shown per page"
          >
            <option value={10}>10</option>
            <option value={25}>25</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </RoundedSelect>
        </label>
      </div>

      {/* ── Error Banner ── */}
      {error && (
        <div className="client-error-banner" role="alert">
          {error}
        </div>
      )}

      {/* ── Main Clients Table ── */}
      {loading ? (
        <div className="client-empty-state">
          <div className="client-spinner" />
          <p>Loading clients...</p>
        </div>
      ) : (
        <div className="client-table-card">
          {/* Dedicated Filtered List Header (Same as Dashboard selectedStat view) */}
          {cardFilter && CLIENT_STAT_CONFIG[cardFilter] && (
            <div
              className="client-stat-filter-header"
              style={{
                borderLeft: `4px solid ${CLIENT_STAT_CONFIG[cardFilter].color}`,
              }}
            >
              <div className="client-stat-filter-header-left">
                <div className="client-stat-filter-title-row">
                  <span className="client-stat-filter-title">
                    {CLIENT_STAT_CONFIG[cardFilter].title}
                  </span>
                  <span
                    className="client-stat-filter-pill"
                    style={{
                      background: CLIENT_STAT_CONFIG[cardFilter].pillBg,
                      color: CLIENT_STAT_CONFIG[cardFilter].pillColor,
                      border: `1px solid ${CLIENT_STAT_CONFIG[cardFilter].pillBorder}`,
                    }}
                  >
                    {filteredClients.length} {filteredClients.length === 1 ? 'client' : 'clients'}
                  </span>
                </div>
                <span className="client-stat-filter-sub">
                  {CLIENT_STAT_CONFIG[cardFilter].description}
                </span>
              </div>
            </div>
          )}

          {filteredClients.length === 0 ? (
            <div className="client-empty-state" style={{ padding: '36px 20px' }}>
              <div className="client-empty-icon">🏢</div>
              <h3>No clients found</h3>
              <p>
                {search || statusFilter !== 'all' || stateFilter !== 'all' || serviceFilter !== 'all' || featureFilter !== 'all' || cardFilter
                  ? 'No clients match the active filter criteria. Try adjusting or clearing filters.'
                  : 'Get started by adding your first client profile with company details, services, and features.'}
              </p>
              {cardFilter || search || statusFilter !== 'all' || stateFilter !== 'all' || serviceFilter !== 'all' || featureFilter !== 'all' ? (
                <button
                  type="button"
                  className="client-stat-filter-reset-btn"
                  style={{ marginTop: 12, padding: '6px 14px' }}
                  onClick={() => {
                    setCardFilter(null);
                    setStatusFilter('all');
                    setStateFilter('all');
                    setServiceFilter('all');
                    setFeatureFilter('all');
                    setSearch('');
                  }}
                >
                  ✕ Reset All Filters
                </button>
              ) : (
                  isAdmin && (
                  <button
                    type="button"
                    className="ticket-create-button client-create-btn"
                    style={{ marginTop: 12 }}
                    onClick={openCreateDialog}
                  >
                    + Add Client
                  </button>
                )
              )}
            </div>
          ) : (
            <>
            <div className="client-table-scroll">
            <table className="client-table">
              <thead>
                <tr>
                  <th style={{ minWidth: 102 }}>Client Code</th>
                  <th>Company &amp; Client</th>
                  <th>Contact Details</th>
                  <th style={{ minWidth: 120 }}>State</th>
                  <th style={{ minWidth: 120 }}>Monthly Rental</th>
                  <th>Services</th>
                  <th>Features</th>
                  <th style={{ minWidth: 120, textAlign: 'center' }}>Client Status</th>
                  <th style={{ minWidth: 112, textAlign: 'center' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedClients.map((client) => {
                  const servicesList = getClientMasterServices(client);
                  const featuresList = getClientMasterFeatures(client);

                  const renderLimitedTagsCell = (items, label) => {
                    const visible = items.slice(0, 4);
                    const extra = items.length - visible.length;
                    const pillKindClass =
                      label === 'features' ? 'client-feature-pill' : 'client-service-pill';
                    return (
                      <div className="client-tags-cell-block">
                        {visible.map((item) => (
                          <span key={item} className={`client-tag-pill ${pillKindClass}`}>
                            {item}
                          </span>
                        ))}
                        {extra > 0 && (
                          <button
                            type="button"
                            className={`client-tag-pill ${pillKindClass} pill-more`}
                            title={`View all ${label} in client details`}
                            onClick={() => setViewingClient(client)}
                          >
                            +{extra}
                          </button>
                        )}
                        {items.length === 0 && (
                          <span className="client-no-items">—</span>
                        )}
                      </div>
                    );
                  };

                  return (
                    <tr key={client.id} className="client-table-row">
                      {/* Client Code */}
                      <td className="client-id-cell">
                        <span className="client-id-text">{client.clientCode || '—'}</span>
                      </td>

                      {/* Company & Client */}
                      <td>
                        <div className="client-company-cell">
                          {(() => {
                            const companyHref = getSafeWebsiteHref(client.website);
                            if (companyHref) {
                              return (
                                <a
                                  href={companyHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="client-company-name client-company-link"
                                  title={`${client.companyName} — ${client.website} (opens in new tab)`}
                                  aria-label={`Visit ${client.companyName || 'client'} website (${client.website}), opens in a new tab`}
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <span className="client-company-link-label">
                                    {client.companyName}
                                  </span>
                                  <svg
                                    width="12"
                                    height="12"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2.3"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    aria-hidden="true"
                                  >
                                    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                                    <polyline points="15 3 21 3 21 9" />
                                    <line x1="10" y1="14" x2="21" y2="3" />
                                  </svg>
                                </a>
                              );
                            }
                            return (
                              <span
                                className="client-company-name"
                                title={client.companyName}
                              >
                                {client.companyName}
                              </span>
                            );
                          })()}
                          <div className="client-contact-person">
                            <span>{client.name}</span>
                            {client.ticketCount !== undefined && client.ticketCount > 0 && (
                              <span
                                className="client-ticket-pill"
                                title={`${client.ticketCount} ticket(s) registered in RI-Desk`}
                              >
                                {client.ticketCount} {client.ticketCount === 1 ? 'ticket' : 'tickets'}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Contact Info */}
                      <td>
                        <div className="client-contacts-cell">
                          {client.mobileNumber ? (
                            <button
                              type="button"
                              className="client-phone-btn"
                              title={`Contact ${client.name || client.companyName} (${client.mobileNumber})`}
                              onClick={() =>
                                setContactDialog({
                                  name: client.name || client.companyName || 'Client',
                                  phone: client.mobileNumber,
                                  email: client.email || '',
                                })
                              }
                            >
                              <svg
                                width="11"
                                height="11"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2.4"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                              >
                                <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                              </svg>
                              <span>{client.mobileNumber}</span>
                            </button>
                          ) : (
                            <span style={{ color: '#94a3b8' }}>—</span>
                          )}

                          {client.email && (
                            <a
                              href={`mailto:${client.email}`}
                              className="client-email-link"
                              title={`Send email to ${client.name || client.companyName} (${client.email})`}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <svg
                                width="11"
                                height="11"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2.4"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                              >
                                <rect width="20" height="16" x="2" y="4" rx="2" />
                                <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                              </svg>
                              <span>{client.email}</span>
                            </a>
                          )}
                        </div>
                      </td>

                      {/* State */}
                      <td>
                        <span className="client-city-text">
                          {client.state || extractClientState(client.cityState) || '—'}
                        </span>
                      </td>

                      {/* Monthly Rental */}
                      <td>
                        <div className="client-rental-cell">
                          <span className="client-rental-amount">
                            {formatCurrency(client.monthlyRental)}
                          </span>
                          <span className="client-rental-period">/mo</span>
                        </div>
                      </td>

                      {/* ── Services (max 4 visible in list) ── */}
                      <td>{renderLimitedTagsCell(servicesList, 'services')}</td>

                      {/* ── Features (max 4 visible in list) ── */}
                      <td>{renderLimitedTagsCell(featuresList, 'features')}</td>

                      {/* Client Status */}
                      <td style={{ textAlign: 'center' }}>
                        {(() => {
                          const clientStatus = normalizeClientStatus(client.status);
                          const builtInClientClasses = new Set(['active', 'inactive', 'suspended', 'terminated']);
                          const baseOptions = clientStatuses;
                          const rowOptions = baseOptions.some((opt) => opt.value === clientStatus)
                            ? baseOptions
                            : [
                                ...baseOptions,
                                {
                                  value: clientStatus,
                                  label:
                                    getMasterClientStatusLabel('client', clientStatus) ||
                                    getClientStatusLabel(clientStatus, clientStatuses),
                                },
                              ];
                          const customColor = !builtInClientClasses.has(clientStatus)
                            ? getStatusColor('client', clientStatus)
                            : '';
                          const customStyle = customColor
                            ? {
                                backgroundColor: `${customColor}14`,
                                color: customColor,
                                borderColor: `${customColor}40`,
                              }
                            : undefined;
                          const statusLabel =
                            getMasterClientStatusLabel('client', clientStatus) ||
                            getClientStatusLabel(clientStatus);

                          return isAdmin ? (
                            <RoundedSelect
                              className={`client-status-badge-select ${
                                builtInClientClasses.has(clientStatus) ? `status-${clientStatus}` : ''
                              }`.trim()}
                              style={customStyle}
                              value={clientStatus}
                              onChange={(e) => handleStatusChange(client, e.target.value)}
                              title={`Change status for ${client.companyName || client.name}`}
                            >
                              {rowOptions.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  ● {opt.label}
                                </option>
                              ))}
                            </RoundedSelect>
                          ) : (
                            <span
                              className={`client-status-badge ${
                                builtInClientClasses.has(clientStatus) ? `status-${clientStatus}` : ''
                              }`.trim()}
                              style={customStyle}
                            >
                              <span
                                className="client-status-dot"
                                style={customColor ? { backgroundColor: customColor } : undefined}
                              />
                              {statusLabel}
                            </span>
                          );
                        })()}
                      </td>

                      {/* Actions */}
                      <td>
                        <div className="client-row-actions">
                          <button
                            type="button"
                            className="client-icon-btn view-btn"
                            onClick={() => setViewingClient(client)}
                            title="View Client Details"
                            aria-label="View Details"
                          >
                            <svg
                              width="15"
                              height="15"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z" />
                              <circle cx="12" cy="12" r="3" />
                            </svg>
                          </button>

                          {isAdmin && (
                            <>
                              <button
                                type="button"
                                className="client-icon-btn edit-btn"
                                onClick={() => openEditDialog(client)}
                                title="Edit Client"
                                aria-label="Edit Client"
                              >
                                <svg
                                  width="15"
                                  height="15"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  aria-hidden="true"
                                >
                                  <path d="M12 20h9" />
                                  <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z" />
                                </svg>
                              </button>

                              <button
                                type="button"
                                className="client-icon-btn delete-btn"
                                onClick={() => setClientToDelete(client)}
                                title="Delete Client"
                                aria-label="Delete Client"
                              >
                                <svg
                                  width="15"
                                  height="15"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  aria-hidden="true"
                                >
                                  <path d="M3 6h18" />
                                  <path d="M8 6V4h8v2" />
                                  <path d="M19 6l-1 14H6L5 6" />
                                  <path d="M10 11v5M14 11v5" />
                                </svg>
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {filteredClients.length > 0 && (
            <TablePagination
              currentPage={safeCurrentPage}
              totalPages={totalPages}
              onPageChange={setCurrentPage}
              alwaysShow={true}
            />
          )}
        </>
        )}
      </div>
    )}

      {/* ────────────────────────────────────────────────────────
          CREATE / EDIT CLIENT MODAL DIALOG
      ──────────────────────────────────────────────────────── */}
      {isAdmin && dialogOpen && createPortal((
        <div
          className="client-modal-overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !saving) setDialogOpen(false);
          }}
        >
          <div className="client-modal-box">
            <div className="client-modal-header">
              <div>
                <h2 className="client-modal-title">
                  {editingClient ? `Edit Client: ${editingClient.companyName}` : 'Add New Client'}
                </h2>
                <p className="client-modal-sub">
                  Fill in company details, contact information, monthly rental, and configure Services &amp; Features.
                </p>
              </div>
              <button
                type="button"
                className="client-modal-close-btn"
                onClick={() => !saving && setDialogOpen(false)}
                disabled={saving}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveClient} onKeyDown={handleFormEnterKeyDown} className="client-modal-form" noValidate>
              {formError && (
                <div className="client-form-error" role="alert">
                  {formError}
                </div>
              )}

              {/* Grid Section 1: Client Code & Registration Date */}
              <div className="client-form-row">
                <div className="client-form-field">
                  <label htmlFor="client-code">
                    Client Code <span className="req-star">*</span>
                  </label>
                  <input
                    id="client-code"
                    type="text"
                    maxLength={64}
                    className={fieldErrors.clientCode ? 'ri-input-invalid' : ''}
                    aria-invalid={Boolean(fieldErrors.clientCode)}
                    placeholder={
                      !editingClient && autoGenerateClientCode
                        ? `Auto-generated on save (next: ${nextSuggestedClientCode})`
                        : 'e.g. CL001'
                    }
                    value={form.clientCode}
                    onChange={(e) => handleFormChange('clientCode', e.target.value)}
                  />
                  {!editingClient && (
                    <label className="client-code-auto-toggle">
                      <input
                        type="checkbox"
                        checked={autoGenerateClientCode}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setAutoGenerateClientCode(checked);
                          if (checked) {
                            setForm((prev) => ({ ...prev, clientCode: '' }));
                            setFieldErrors((prev) => ({ ...prev, clientCode: '' }));
                          }
                        }}
                      />
                      <span>Auto-generate unique code ({nextSuggestedClientCode})</span>
                    </label>
                  )}
                  {fieldErrors.clientCode && (
                    <span className="ri-field-error">{fieldErrors.clientCode}</span>
                  )}
                </div>

                <div className="client-form-field">
                  <label htmlFor="client-registration-date">
                    Registration Date <span className="req-star">*</span>
                  </label>
                  <input
                    id="client-registration-date"
                    type="date"
                    className={fieldErrors.registrationDate ? 'ri-input-invalid' : ''}
                    aria-invalid={Boolean(fieldErrors.registrationDate)}
                    required
                    value={form.registrationDate}
                    onChange={(e) => handleFormChange('registrationDate', e.target.value)}
                  />
                  {fieldErrors.registrationDate && (
                    <span className="ri-field-error">{fieldErrors.registrationDate}</span>
                  )}
                </div>
              </div>

              {/* Grid Section 2: Company Name & Client Name */}
              <div className="client-form-row">
                <div className="client-form-field">
                  <label htmlFor="client-company-name">
                    Company Name <span className="req-star">*</span>
                  </label>
                  <input
                    id="client-company-name"
                    type="text"
                    maxLength={150}
                    className={fieldErrors.companyName ? 'ri-input-invalid' : ''}
                    aria-invalid={Boolean(fieldErrors.companyName)}
                    required
                    placeholder="e.g. Acme Corp"
                    value={form.companyName}
                    onChange={(e) => handleFormChange('companyName', e.target.value)}
                  />
                  {fieldErrors.companyName && (
                    <span className="ri-field-error">{fieldErrors.companyName}</span>
                  )}
                </div>

                <div className="client-form-field">
                  <label htmlFor="client-contact-name">
                    Client Name <span className="req-star">*</span>
                  </label>
                  <input
                    id="client-contact-name"
                    type="text"
                    maxLength={150}
                    className={fieldErrors.name ? 'ri-input-invalid' : ''}
                    aria-invalid={Boolean(fieldErrors.name)}
                    required
                    placeholder="e.g. Rahul Sharma"
                    value={form.name}
                    onChange={(e) => handleFormChange('name', e.target.value)}
                  />
                  {fieldErrors.name && (
                    <span className="ri-field-error">{fieldErrors.name}</span>
                  )}
                </div>
              </div>

              {/* Grid Section 3: Mobile & WhatsApp Number */}
              <div className="client-form-row">
                <div className="client-form-field">
                  <label htmlFor="client-mobile">
                    Mobile Number <span className="req-star">*</span>
                  </label>
                  <input
                    id="client-mobile"
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    className={fieldErrors.mobileNumber ? 'ri-input-invalid' : ''}
                    aria-invalid={Boolean(fieldErrors.mobileNumber)}
                    required
                    placeholder="e.g. 9823456789"
                    value={form.mobileNumber}
                    onChange={(e) => handleFormChange('mobileNumber', e.target.value)}
                  />
                  {fieldErrors.mobileNumber && (
                    <span className="ri-field-error">{fieldErrors.mobileNumber}</span>
                  )}
                </div>

                <div className="client-form-field">
                  <div className="client-label-with-action">
                    <label htmlFor="client-whatsapp">
                      WhatsApp Number{' '}
                      {Boolean(editingClient) && <span className="req-star">*</span>}
                    </label>
                  </div>
                  <input
                    id="client-whatsapp"
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    className={fieldErrors.whatsappNumber ? 'ri-input-invalid' : ''}
                    aria-invalid={Boolean(fieldErrors.whatsappNumber)}
                    required={Boolean(editingClient)}
                    placeholder={
                      editingClient ? 'e.g. 9823456789' : '10-digit WhatsApp number (Optional)'
                    }
                    value={form.whatsappNumber}
                    onChange={(e) => handleFormChange('whatsappNumber', e.target.value)}
                  />
                  {fieldErrors.whatsappNumber && (
                    <span className="ri-field-error">{fieldErrors.whatsappNumber}</span>
                  )}
                </div>
              </div>

              {/* Grid Section 4: Email & Website */}
              <div className="client-form-row">
                <div className="client-form-field">
                  <label htmlFor="client-email">Email Address</label>
                  <input
                    id="client-email"
                    type="email"
                    maxLength={150}
                    className={fieldErrors.email ? 'ri-input-invalid' : ''}
                    aria-invalid={Boolean(fieldErrors.email)}
                    placeholder="e.g. contact@company.com (Optional)"
                    value={form.email}
                    onChange={(e) => handleFormChange('email', e.target.value)}
                  />
                  {fieldErrors.email && (
                    <span className="ri-field-error">{fieldErrors.email}</span>
                  )}
                </div>

                <div className="client-form-field">
                  <label htmlFor="client-website">Website URL</label>
                  <input
                    id="client-website"
                    type="url"
                    maxLength={500}
                    className={fieldErrors.website ? 'ri-input-invalid' : ''}
                    aria-invalid={Boolean(fieldErrors.website)}
                    placeholder="e.g. https://company.com (Optional)"
                    value={form.website}
                    onChange={(e) => handleFormChange('website', e.target.value)}
                  />
                  {fieldErrors.website && (
                    <span className="ri-field-error">{fieldErrors.website}</span>
                  )}
                </div>
              </div>

              {/* Grid Section 5: State & Monthly Rental */}
              <div className="client-form-row">
                <div className="client-form-field">
                  <label htmlFor="client-state">State</label>
                  <RoundedSelect
                    id="client-state"
                    className={`client-form-select ${fieldErrors.state || fieldErrors.cityState ? 'ri-input-invalid' : ''}`}
                    value={form.state}
                    onChange={(e) => handleFormChange('state', e.target.value)}
                  >
                    <option value="">All States (Optional)</option>
                    {INDIA_STATES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                    {form.state &&
                      !INDIA_STATES.some(
                        (st) => normalizeStateName(st) === normalizeStateName(form.state)
                      ) && (
                        <option value={form.state}>{form.state}</option>
                      )}
                  </RoundedSelect>
                  {fieldErrors.state && (
                    <span className="ri-field-error">{fieldErrors.state}</span>
                  )}
                </div>

                <div className="client-form-field">
                  <label htmlFor="client-monthly-rental">
                    Monthly Rental (₹) <span className="req-star">*</span>
                  </label>
                  <div className="client-rental-input-wrap">
                    <input
                      id="client-monthly-rental"
                      type="number"
                      inputMode="decimal"
                      min={MONTHLY_RENTAL_MIN}
                      max={MONTHLY_RENTAL_MAX}
                      step="any"
                      className={fieldErrors.monthlyRental ? 'ri-input-invalid' : ''}
                      aria-invalid={Boolean(fieldErrors.monthlyRental)}
                      required
                      placeholder="e.g. 18500"
                      value={form.monthlyRental}
                      onChange={(e) => handleFormChange('monthlyRental', e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowUp') {
                          e.preventDefault();
                          adjustMonthlyRental(1);
                        } else if (e.key === 'ArrowDown') {
                          e.preventDefault();
                          adjustMonthlyRental(-1);
                        }
                      }}
                    />
                    <div className="client-rental-steppers">
                      <button
                        type="button"
                        className="client-rental-step-btn"
                        aria-label="Increase monthly rental by ₹100"
                        title="Increase by ₹100"
                        disabled={
                          String(form.monthlyRental ?? '').trim() !== '' &&
                          Number.isFinite(Number(form.monthlyRental)) &&
                          Number(form.monthlyRental) >= MONTHLY_RENTAL_MAX
                        }
                        onClick={() => adjustMonthlyRental(1)}
                      >
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <polyline points="18 15 12 9 6 15" />
                        </svg>
                      </button>
                      <button
                        type="button"
                        className="client-rental-step-btn"
                        aria-label="Decrease monthly rental by ₹100"
                        title="Decrease by ₹100"
                        disabled={
                          String(form.monthlyRental ?? '').trim() === '' ||
                          (Number.isFinite(Number(form.monthlyRental)) &&
                            Number(form.monthlyRental) <= MONTHLY_RENTAL_MIN)
                        }
                        onClick={() => adjustMonthlyRental(-1)}
                      >
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <polyline points="6 9 12 15 18 9" />
                        </svg>
                      </button>
                    </div>
                  </div>
                  {fieldErrors.monthlyRental && (
                    <span className="ri-field-error">{fieldErrors.monthlyRental}</span>
                  )}
                </div>
              </div>

              {/* Grid Section 6: Office Address */}
              <div className="client-form-row">
                <div className="client-form-field">
                  <label htmlFor="client-address">Office Address</label>
                  <input
                    id="client-address"
                    type="text"
                    maxLength={500}
                    className={fieldErrors.address ? 'ri-input-invalid' : ''}
                    placeholder="e.g. 4th Floor, Infinity Tower, Sector 62 (Optional)"
                    value={form.address}
                    onChange={(e) => handleFormChange('address', e.target.value)}
                  />
                  {fieldErrors.address && (
                    <span className="ri-field-error">{fieldErrors.address}</span>
                  )}
                </div>

                <div className="client-form-field">
                  <label htmlFor="client-gst">GST Number</label>
                  <input
                    id="client-gst"
                    type="text"
                    maxLength={15}
                    className={fieldErrors.gstNumber ? 'ri-input-invalid' : ''}
                    aria-invalid={Boolean(fieldErrors.gstNumber)}
                    placeholder="e.g. 24ABCDE1234F1Z5 (Optional)"
                    value={form.gstNumber}
                    onChange={(e) => handleFormChange('gstNumber', e.target.value)}
                  />
                  {fieldErrors.gstNumber && (
                    <span className="ri-field-error">{fieldErrors.gstNumber}</span>
                  )}
                </div>
              </div>

              {/* Grid Section 7: Protected KYC Fields (Aadhaar Card & PAN Card) */}
              <div className="client-form-row">
                <div className="client-form-field">
                  <label htmlFor="client-aadhaar">Aadhaar Card</label>
                  <input
                    id="client-aadhaar"
                    type="text"
                    inputMode="numeric"
                    maxLength={12}
                    disabled={loadingEditKyc}
                    className={fieldErrors.aadhaarNumber ? 'ri-input-invalid' : ''}
                    aria-invalid={Boolean(fieldErrors.aadhaarNumber)}
                    placeholder={loadingEditKyc ? 'Loading protected KYC…' : '12-digit Aadhaar (Optional)'}
                    value={form.aadhaarNumber}
                    onChange={(e) => handleFormChange('aadhaarNumber', e.target.value)}
                  />
                  {fieldErrors.aadhaarNumber && (
                    <span className="ri-field-error">{fieldErrors.aadhaarNumber}</span>
                  )}
                </div>

                <div className="client-form-field">
                  <label htmlFor="client-pan">PAN Card</label>
                  <input
                    id="client-pan"
                    type="text"
                    maxLength={10}
                    disabled={loadingEditKyc}
                    className={fieldErrors.panNumber ? 'ri-input-invalid' : ''}
                    aria-invalid={Boolean(fieldErrors.panNumber)}
                    placeholder={loadingEditKyc ? 'Loading protected KYC…' : 'e.g. ABCDE1234F (Optional)'}
                    value={form.panNumber}
                    onChange={(e) => handleFormChange('panNumber', e.target.value)}
                  />
                  {fieldErrors.panNumber && (
                    <span className="ri-field-error">{fieldErrors.panNumber}</span>
                  )}
                </div>
              </div>

              {/* ════════════════════════════════════════════════════════
                  SERVICES & FEATURES ROW (MULTI-SELECT DROPDOWNS)
              ════════════════════════════════════════════════════════ */}
              <div className="client-form-row">
                {/* ── Services Multi-Select ── */}
                <div className="client-form-field">
                  <label htmlFor="client-services-select">
                    Services <span className="req-star">*</span>
                  </label>
                  <MultiSelectDropdown
                    id="client-services-select"
                    options={serviceNames}
                    selectedValues={form.services}
                    onToggle={(svc) => toggleFormTag('services', svc)}
                    onRemove={(svc) => removeFormTag('services', svc)}
                    placeholder="All Services"
                    invalid={Boolean(fieldErrors.services)}
                    tagsBoxClass="service-tags-box"
                    pillClass="pill-service"
                    pillDot="◆"
                    itemLabel="service"
                  />
                  {fieldErrors.services && (
                    <span className="ri-field-error">{fieldErrors.services}</span>
                  )}
                </div>

                {/* ── Features Multi-Select (Features Master) ── */}
                <div className="client-form-field">
                  <label htmlFor="client-features-select">
                    Features <span className="req-star">*</span>
                  </label>
                  <MultiSelectDropdown
                    id="client-features-select"
                    options={featureNames}
                    selectedValues={form.features}
                    onToggle={(feat) => toggleFormTag('features', feat)}
                    onRemove={(feat) => removeFormTag('features', feat)}
                    placeholder="All Features"
                    invalid={Boolean(fieldErrors.features)}
                    tagsBoxClass="feature-tags-box"
                    pillClass="pill-feature"
                    pillDot="✓"
                    itemLabel="feature"
                  />
                  {fieldErrors.features && (
                    <span className="ri-field-error">{fieldErrors.features}</span>
                  )}
                </div>
              </div>

              {/* Form Actions */}
              <div className="client-modal-actions ticket-dialog-actions">
                <button
                  type="button"
                  className="ri-close-btn"
                  onClick={() => setDialogOpen(false)}
                  disabled={saving}
                >
                  Close
                </button>
                <button
                  type="submit"
                  className="ticket-create-button client-modal-submit-btn"
                  disabled={saving}
                >
                  {saving ? 'Saving...' : editingClient ? 'Save Changes' : 'Add Client'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ), document.body)}

      {/* ────────────────────────────────────────────────────────
          VIEW CLIENT DETAILS MODAL
      ──────────────────────────────────────────────────────── */}
      {viewingClient && createPortal((
        <div
          className="client-modal-overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setViewingClient(null);
          }}
        >
          <div className="client-view-box">
            <div className="client-view-header">
              <div className="client-view-header-left">
                <div className="client-view-avatar">
                  {viewingClient.companyName.charAt(0).toUpperCase()}
                </div>
                <div>
                  <h2 className="client-view-title">{viewingClient.companyName}</h2>
                  <div className="client-view-subtitle">
                    {viewingClient.clientCode && (
                      <>
                        <span className="client-id-badge">{viewingClient.clientCode}</span>
                        <span className="client-dot-sep">•</span>
                      </>
                    )}
                    <span>Client Name: <strong>{viewingClient.name}</strong></span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                className="client-modal-close-btn"
                onClick={() => setViewingClient(null)}
              >
                ✕
              </button>
            </div>

            <div className="client-view-body">
              {/* Top Banner: Rental & Status */}
              <div className="client-view-metric-strip">
                <div className="client-metric-item">
                  <span className="client-metric-lbl">Monthly Rental</span>
                  <span className="client-metric-val">
                    {formatCurrency(viewingClient.monthlyRental)}
                    <span style={{ fontSize: 13, color: '#64748b' }}> / mo</span>
                  </span>
                </div>

                <div className="client-metric-item">
                  <span className="client-metric-lbl">Client Status</span>
                  {(() => {
                    const viewStatus = normalizeClientStatus(viewingClient.status);
                    const builtInClientClasses = new Set(['active', 'inactive', 'suspended', 'terminated']);
                    const customColor = !builtInClientClasses.has(viewStatus)
                      ? getStatusColor('client', viewStatus)
                      : '';
                    const customStyle = customColor
                      ? {
                          backgroundColor: `${customColor}14`,
                          color: customColor,
                          borderColor: `${customColor}40`,
                        }
                      : undefined;
                    return (
                      <span
                        className={`client-status-badge client-view-status-badge ${
                          builtInClientClasses.has(viewStatus) ? `status-${viewStatus}` : ''
                        }`.trim()}
                        style={customStyle}
                      >
                        <span
                          className="client-status-dot"
                          style={customColor ? { backgroundColor: customColor } : undefined}
                        />
                        {getMasterClientStatusLabel('client', viewStatus) || getClientStatusLabel(viewStatus)}
                      </span>
                    );
                  })()}
                </div>

                <div className="client-metric-item">
                  <span className="client-metric-lbl">Registration Date</span>
                  <span className="client-metric-val-date">
                    {formatDate(viewingClient.registrationDate || viewingClient.createdAt)}
                  </span>
                </div>
              </div>

              {/* Contact Information */}
              <div className="client-view-section">
                <div className="client-section-heading">Contact Information</div>
                <div className="client-view-grid">
                  <div className="client-view-field">
                    <span className="client-field-label">Mobile Number</span>
                    <span className="client-field-value">
                      {viewingClient.mobileNumber ? (
                        <button
                          type="button"
                          className="client-phone-btn"
                          title={`Contact ${viewingClient.name || viewingClient.companyName} (${viewingClient.mobileNumber})`}
                          onClick={() =>
                            setContactDialog({
                              name: viewingClient.name || viewingClient.companyName || 'Client',
                              phone: viewingClient.mobileNumber,
                            })
                          }
                        >
                          <svg
                            width="11"
                            height="11"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.4"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                          </svg>
                          <span>{viewingClient.mobileNumber}</span>
                        </button>
                      ) : (
                        '—'
                      )}
                    </span>
                  </div>

                  <div className="client-view-field">
                    <span className="client-field-label">WhatsApp Number</span>
                    <span className="client-field-value">
                      {viewingClient.whatsappNumber ? (
                        <a
                          href={`https://wa.me/${viewingClient.whatsappNumber.replace(/\D/g, '').length === 10 ? '91' + viewingClient.whatsappNumber.replace(/\D/g, '') : viewingClient.whatsappNumber.replace(/\D/g, '')}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="client-wa-val"
                          style={{ textDecoration: 'none' }}
                          title={`Chat with ${viewingClient.name || viewingClient.companyName} on WhatsApp`}
                        >
                          {viewingClient.whatsappNumber}
                        </a>
                      ) : (
                        '—'
                      )}
                    </span>
                  </div>

                  <div className="client-view-field">
                    <span className="client-field-label">Email Address</span>
                    <span className="client-field-value">
                      {viewingClient.email ? (
                        <a href={`mailto:${viewingClient.email}`} className="client-link">
                          {viewingClient.email}
                        </a>
                      ) : (
                        '—'
                      )}
                    </span>
                  </div>

                  <div className="client-view-field">
                    <span className="client-field-label">Website</span>
                    <span className="client-field-value">
                      {(() => {
                        const rawSite = String(viewingClient.website || '').trim();
                        if (!rawSite) return '—';
                        const safeHref = getSafeWebsiteHref(rawSite);
                        if (!safeHref) return rawSite;
                        return (
                          <a
                            href={safeHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="client-link"
                            aria-label={`Visit ${viewingClient.companyName || 'client'} website (${rawSite}), opens in a new tab`}
                          >
                            <span>{rawSite}</span>
                            <svg
                              width="12"
                              height="12"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.3"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              aria-hidden="true"
                            >
                              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                              <polyline points="15 3 21 3 21 9" />
                              <line x1="10" y1="14" x2="21" y2="3" />
                            </svg>
                          </a>
                        );
                      })()}
                    </span>
                  </div>
                </div>
              </div>

              {/* Location */}
              <div className="client-view-section">
                <div className="client-view-grid">
                  <div className="client-view-field">
                    <span className="client-field-label">State</span>
                    <span className="client-field-value">
                      {viewingClient.state || extractClientState(viewingClient.cityState) || '—'}
                    </span>
                  </div>
                  <div className="client-view-field">
                    <span className="client-field-label">Client Code</span>
                    <span className="client-field-value">
                      {viewingClient.clientCode || '—'}
                    </span>
                  </div>
                  <div className="client-view-field" style={{ gridColumn: '1 / -1' }}>
                    <span className="client-field-label">Office Address</span>
                    <span className="client-field-value">
                      {viewingClient.address || 'No street address provided.'}
                    </span>
                  </div>
                </div>
              </div>

              {/* KYC & Tax Details */}
              <div className="client-view-section">
                <div className="client-section-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>KYC &amp; Tax Details</span>
                  {isAdmin && (viewingClient.hasAadhaar || viewingClient.hasPan) && (
                    <button
                      type="button"
                      className="client-kyc-reveal-btn"
                      onClick={() => handleToggleRevealKyc(viewingClient)}
                      disabled={revealingKyc}
                    >
                      {revealingKyc
                        ? 'Loading…'
                        : revealedKyc?.id === viewingClient.id
                          ? 'Hide KYC'
                          : 'Reveal KYC'}
                    </button>
                  )}
                </div>
                <div className="client-view-grid">
                  <div className="client-view-field">
                    <span className="client-field-label">Aadhaar Card</span>
                    <span className="client-field-value">
                      {!isAdmin
                        ? 'Restricted (Admin only)'
                        : revealedKyc?.id === viewingClient.id
                          ? revealedKyc.aadhaarNumber || '—'
                          : viewingClient.aadhaarMasked || viewingClient.aadhaarNumber || '—'}
                    </span>
                  </div>
                  <div className="client-view-field">
                    <span className="client-field-label">PAN Card</span>
                    <span className="client-field-value">
                      {!isAdmin
                        ? 'Restricted (Admin only)'
                        : revealedKyc?.id === viewingClient.id
                          ? revealedKyc.panNumber || '—'
                          : viewingClient.panMasked || viewingClient.panNumber || '—'}
                    </span>
                  </div>
                  <div className="client-view-field">
                    <span className="client-field-label">GST Number</span>
                    <span className="client-field-value">
                      {viewingClient.gstNumber || '—'}
                    </span>
                  </div>
                </div>
              </div>

              {viewTagError && (
                <div className="client-form-error" role="alert">
                  {viewTagError}
                </div>
              )}

              {/* ── View Blocks 1 & 2: Active Services & Features ── */}
              {[
                {
                  key: 'services',
                  title: 'Active Services',
                  icon: '⚡',
                  chipClass: 'client-view-service-chip',
                  bullet: '◆',
                  emptyText: 'No active services.',
                  singular: 'service',
                },
                {
                  key: 'features',
                  title: 'Active Features',
                  icon: '🛡️',
                  chipClass: 'client-view-feature-chip',
                  bullet: '✓',
                  emptyText: 'No active features.',
                  singular: 'feature',
                },
              ].map((section) => {
                const items =
                  section.key === 'services'
                    ? getClientMasterServices(viewingClient)
                    : getClientMasterFeatures(viewingClient);
                return (
                  <div key={section.key} className="client-view-section">
                    <div className="client-section-heading">
                      <span className="sec-icon">{section.icon}</span>{' '}
                      {section.title} ({items.length})
                    </div>
                    <div className="client-view-tags-cloud">
                      {items.length > 0 ? (
                        items.map((item) => {
                          const isRemoving =
                            removingViewTag === `${section.key}:${item}`;
                          return (
                            <span key={item} className={section.chipClass}>
                              <span className="chip-bullet">
                                {section.bullet}
                              </span>
                              {item}
                              {isAdmin && (
                                <button
                                  type="button"
                                  className="client-view-chip-remove"
                                  onClick={() =>
                                    handleRemoveViewTag(section.key, item)
                                  }
                                  disabled={Boolean(removingViewTag)}
                                  aria-label={`Remove ${section.singular} ${item}`}
                                  title={`Remove ${item}`}
                                >
                                  {isRemoving ? '…' : '✕'}
                                </button>
                              )}
                            </span>
                          );
                        })
                      ) : (
                        <span className="client-no-items">
                          {section.emptyText}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* ── View Block 3: Associated Tickets ── */}
              <div className="client-view-section">
                <div className="client-section-heading">
                  <span className="sec-icon">🎫</span> Associated Tickets (
                  {Array.isArray(viewingClient.tickets) ? viewingClient.tickets.length : viewingClient.ticketCount || 0})
                </div>
                {Array.isArray(viewingClient.tickets) && viewingClient.tickets.length > 0 ? (
                  <div className="client-tickets-list">
                    {viewingClient.tickets.map((tkt) => (
                      <div key={tkt.id} className="client-ticket-card">
                        <div className="client-ticket-top">
                          <span className="client-ticket-id">{tkt.id}</span>
                          <span className={`client-status-badge ${tkt.status === 'resolved' ? 'status-active' : 'status-inactive'}`}>
                            <span className="client-status-dot" />
                            {tkt.status ? tkt.status.charAt(0).toUpperCase() + tkt.status.slice(1) : 'Open'}
                          </span>
                          <span className="client-service-pill" style={{ fontSize: 11, padding: '2px 8px' }}>
                            <span className="service-bullet">◆</span>
                            {tkt.priority ? tkt.priority.charAt(0).toUpperCase() + tkt.priority.slice(1) : 'Medium'}
                          </span>
                        </div>
                        <div className="client-ticket-meta">
                          <span className="client-ticket-cat">Category: <strong>{tkt.category}</strong></span>
                          {tkt.createdAt && (
                            <span className="client-ticket-date">{formatDate(tkt.createdAt)}</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <span className="client-no-items">No tickets linked to this client.</span>
                )}
              </div>
            </div>

            <div className="client-view-footer">
              {isAdmin && (
                <button
                  type="button"
                  className="client-edit-direct-btn"
                  onClick={() => {
                    const toEdit = viewingClient;
                    setViewingClient(null);
                    openEditDialog(toEdit);
                  }}
                >
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 20h9" />
                    <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z" />
                  </svg>
                  <span>Edit Client</span>
                </button>
              )}
              <button
                type="button"
                className="client-modal-close-action"
                onClick={() => setViewingClient(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      ), document.body)}

      {/* ────────────────────────────────────────────────────────
          DELETE CONFIRMATION DIALOG (SAME AS DELETE TICKET DIALOG)
      ──────────────────────────────────────────────────────── */}
      {isAdmin && clientToDelete && (
        <DeleteConfirmDialog
          open
          titleId="delete-client-title"
          title="Delete Client?"
          loading={deleting}
          onCancel={() => setClientToDelete(null)}
          onConfirm={handleDeleteClient}
        >
          <p>
            Are you sure you want to delete client{' '}
            <strong>"{clientToDelete.companyName || clientToDelete.name || 'this client'}"</strong>?{' '}
            This action cannot be undone.
          </p>
        </DeleteConfirmDialog>
      )}

      {/* ────────────────────────────────────────────────────────
          INTELLIGENT EXCEL / CSV IMPORT DIALOG (ADMIN ONLY)
      ──────────────────────────────────────────────────────── */}
      {isAdmin && importDialogOpen && createPortal((
        <div
          className="client-modal-overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeImportDialog();
          }}
        >
          <div
            className="client-modal-box client-import-modal-box"
            role="dialog"
            aria-modal="true"
            aria-labelledby="import-clients-title"
          >
            <div className="client-modal-header">
              <div>
                <h2 id="import-clients-title" className="client-modal-title">
                  Intelligent Client Excel / CSV Import
                </h2>
                <p className="client-modal-sub">
                  Upload your original company Excel or CSV directly — review auto-detected mappings, pick your Monthly Rental column, and validate rows before importing.
                </p>
              </div>
              <button
                type="button"
                className="client-modal-close-btn"
                onClick={closeImportDialog}
                disabled={importing}
                aria-label="Close import dialog"
              >
                ×
              </button>
            </div>

            <div className="client-modal-form">
              {/* Step 1: Template Download Bar */}
              <div className="client-import-template-bar">
                <div className="client-import-template-info">
                  <strong>Upload company spreadsheets directly or download a sample template</strong>
                  <span>
                    Required fields: <code>Company Name</code>, <code>Client Name</code>,{' '}
                    <code>Mobile Number</code>, <code>Monthly Rental (₹)</code>,{' '}
                    <code>Registration Date</code>, <code>Services</code>, <code>Features</code>.
                    Credential columns (<code>Username</code>, <code>Password</code>, <code>DB Password</code>) are automatically ignored.
                  </span>
                </div>
                <div className="client-import-template-btns">
                  <button
                    type="button"
                    className="client-template-dl-btn"
                    onClick={() => downloadClientTemplate('xlsx')}
                  >
                    <span>.xlsx Template</span>
                  </button>
                  <button
                    type="button"
                    className="client-template-dl-btn"
                    onClick={() => downloadClientTemplate('csv')}
                  >
                    <span>.csv Template</span>
                  </button>
                </div>
              </div>

              {/* Step 2: File Upload Dropzone */}
              <div
                className={`client-import-dropzone ${isDraggingFile ? 'dragging' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingFile(true);
                }}
                onDragLeave={() => setIsDraggingFile(false)}
                onDrop={handleImportDrop}
                onClick={() => importFileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    importFileInputRef.current?.click();
                  }
                }}
              >
                <input
                  ref={importFileInputRef}
                  type="file"
                  accept=".csv,.xlsx,.xls,.ods"
                  onChange={handleImportFileInputChange}
                  style={{ display: 'none' }}
                />
                <div className="client-import-drop-icon">📄</div>
                <div className="client-import-drop-title">
                  {importFileName
                    ? `Uploaded: ${importFileName}${importAnalysis?.sheetName ? ` (Sheet: ${importAnalysis.sheetName})` : ''}`
                    : 'Click to browse or drag & drop your original company .xlsx / .xls / .csv file'}
                </div>
                <div className="client-import-drop-sub">
                  Auto-detects Client Code, First + Last Name, Company Name (GST), Mobile, Email, Join Date, Address (GST), ADHAAR NO, PAN, GSTIN, Services &amp; Features
                </div>
              </div>

              {importError && (
                <div className="client-form-error" role="alert">
                  {importError}
                </div>
              )}

              {importResult && (
                <div className="client-import-result-banner" role="status">
                  <div className="client-import-result-head">
                    <strong>{importResult.message}</strong>
                  </div>
                  <div className="client-import-stats-strip">
                    <span className="client-import-pill pill-new">
                      Imported: <strong>{importResult.importedCount}</strong>
                    </span>
                    <span className="client-import-pill pill-manual">
                      Updated: <strong>{importResult.updatedCount}</strong>
                    </span>
                    <span className="client-import-pill pill-dup">
                      Skipped: <strong>{importResult.skippedCount}</strong>
                    </span>
                    <span className="client-import-pill pill-err">
                      Failed: <strong>{importResult.failedCount}</strong>
                    </span>
                  </div>
                  {importResult.errors.length > 0 && (
                    <div className="client-import-result-errors">
                      <strong>Failed Row Details:</strong>
                      <ul>
                        {importResult.errors.slice(0, 15).map((errItem, idx) => (
                          <li key={`${errItem.row}-${idx}`}>
                            Row #{errItem.row}: {errItem.reason}
                          </li>
                        ))}
                        {importResult.errors.length > 15 && (
                          <li>…and {importResult.errors.length - 15} more error(s).</li>
                        )}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {/* Step 3: Intelligent Column Mapping Screen */}
              {importAnalysis && (
                <>
                  {/* Explicit Monthly Rental Mapping Chooser (Part 3) */}
                  <div
                    className={`client-import-rental-card ${
                      selectedRentalHeader ? 'is-selected' : 'is-required'
                    }`}
                  >
                    <div className="client-import-rental-header">
                      <div>
                        <strong>
                          Monthly Rental (₹) Source Column <span className="req-star">*</span>
                        </strong>
                        <p>
                          {selectedRentalHeader
                            ? `Using "${selectedRentalHeader}" for Monthly Rental (₹). Other price columns remain ignored.`
                            : 'Select which spreadsheet column represents Monthly Rental (₹) before importing (no column is selected automatically).'}
                        </p>
                      </div>
                      {!selectedRentalHeader && (
                        <span className="import-badge badge-choice">Selection Required</span>
                      )}
                    </div>

                    <div className="client-import-rental-options">
                      {(importAnalysis.rentalCandidates.length > 0
                        ? importAnalysis.rentalCandidates
                        : importAnalysis.columnInfos
                            .filter((c) => !c.isSecurityBlocked)
                            .map((c) => c.headerKey)
                      ).map((candidateKey) => {
                        const info = importAnalysis.columnInfos.find(
                          (c) => c.headerKey === candidateKey
                        );
                        const isActive = selectedRentalHeader === candidateKey;
                        return (
                          <button
                            key={candidateKey}
                            type="button"
                            className={`client-import-rental-pill ${isActive ? 'active' : ''}`}
                            onClick={() => handleSelectMonthlyRentalColumn(candidateKey)}
                          >
                            <span className="rental-pill-name">{info?.sourceColumn || candidateKey}</span>
                            <small>
                              Sample: {info?.sampleValue ? `₹${info.sampleValue}` : 'Empty'}
                            </small>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Conditional WhatsApp Rule & Missing Required Summary */}
                  <div className="client-import-config-row">
                    <label className="client-import-wa-toggle">
                      <input
                        type="checkbox"
                        checked={autoFillWhatsappFromMobile && !hasSeparateWhatsappMapped}
                        disabled={hasSeparateWhatsappMapped}
                        onChange={(e) => setAutoFillWhatsappFromMobile(e.target.checked)}
                      />
                      <span>
                        {hasSeparateWhatsappMapped
                          ? 'Separate WhatsApp column is mapped — empty WhatsApp cells stay blank for review.'
                          : 'No separate WhatsApp column in sheet — auto-fill WhatsApp Number from Mobile No (uncheck to leave blank for review).'}
                      </span>
                    </label>
                  </div>

                  {missingRequiredMappings.length > 0 && (
                    <div className="client-form-error" role="status">
                      Map required RI-Desk fields:{' '}
                      {missingRequiredMappings.map((f) => f.label).join(', ')}
                    </div>
                  )}

                  {/* Column Mapping Review Table (Part 4) */}
                  <div className="client-import-section-head">
                    <h3>Column Mapping Review ({importAnalysis.columnInfos.length} source columns)</h3>
                    <div className="client-import-stats-strip">
                      <span className="client-import-pill pill-new">
                        Mapped:{' '}
                        <strong>
                          {
                            importAnalysis.columnInfos.filter(
                              (c) =>
                                !c.isSecurityBlocked &&
                                Boolean(columnMapping[c.headerKey])
                            ).length
                          }
                        </strong>
                      </span>
                      <span className="client-import-pill pill-total">
                        Unmatched / Ignored:{' '}
                        <strong>
                          {
                            importAnalysis.columnInfos.filter(
                              (c) =>
                                !c.isSecurityBlocked && !columnMapping[c.headerKey]
                            ).length
                          }
                        </strong>
                      </span>
                      <span className="client-import-pill pill-err">
                        Security Blocked:{' '}
                        <strong>
                          {importAnalysis.columnInfos.filter((c) => c.isSecurityBlocked).length}
                        </strong>
                      </span>
                    </div>
                  </div>

                  <div className="client-import-preview-wrap client-import-mapping-wrap">
                    <table className="client-import-preview-table">
                      <thead>
                        <tr>
                          <th>Source Excel Column</th>
                          <th>Sample Source Value</th>
                          <th>Mapping Status</th>
                          <th>Matched RI-Desk Field</th>
                        </tr>
                      </thead>
                      <tbody>
                        {importAnalysis.columnInfos.map((colInfo) => {
                          const targetKey = columnMapping[colInfo.headerKey] || '';
                          let badgeClass = 'badge-ignored';
                          let statusText = 'Unmatched (Ignored)';

                          if (colInfo.isSecurityBlocked) {
                            badgeClass = 'badge-security';
                            statusText = 'Ignored (Security)';
                          } else if (
                            targetKey === 'name' &&
                            (mappedTargetCounts.get('name') || 0) > 1
                          ) {
                            badgeClass = 'badge-combined';
                            statusText = 'Combined → Client Name';
                          } else if (targetKey && targetKey === colInfo.autoMatchedField) {
                            badgeClass = 'badge-new';
                            statusText = 'Auto-Matched';
                          } else if (targetKey) {
                            badgeClass = 'badge-manual';
                            statusText = 'Manual Override';
                          } else if (colInfo.isRentalCandidate) {
                            badgeClass = 'badge-choice';
                            statusText = 'Candidate (Needs Choice)';
                          }

                          return (
                            <tr
                              key={colInfo.headerKey}
                              className={colInfo.isSecurityBlocked ? 'row-security' : ''}
                            >
                              <td>
                                <strong>{colInfo.sourceColumn}</strong>
                              </td>
                              <td className="client-import-sample-cell">
                                {colInfo.sampleValue || <span className="client-no-items">—</span>}
                              </td>
                              <td>
                                <span className={`import-badge ${badgeClass}`}>{statusText}</span>
                              </td>
                              <td>
                                {colInfo.isSecurityBlocked ? (
                                  <span className="client-security-locked-label">
                                    Blocked — Credentials are never imported
                                  </span>
                                ) : (
                                  <RoundedSelect
                                    className="client-import-map-select"
                                    value={targetKey}
                                    aria-label={`Map column ${colInfo.sourceColumn}`}
                                    onChange={(e) =>
                                      handleColumnMappingChange(colInfo.headerKey, e.target.value)
                                    }
                                  >
                                    <option value="">Ignore column (Do not import)</option>
                                    {RI_DESK_CLIENT_FIELDS.map((field) => (
                                      <option key={field.key} value={field.key}>
                                        {field.label}
                                        {field.required ? ' *' : ''}
                                        {field.multiColumn ? ' (Combinable)' : ''}
                                      </option>
                                    ))}
                                  </RoundedSelect>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Missing Required Cell Fallbacks */}
                  {(importSummary.missingClientCodeCount > 0 ||
                    importSummary.missingRegDateCount > 0 ||
                    importSummary.missingCompanyCount > 0 ||
                    importSummary.missingServicesCount > 0 ||
                    importSummary.missingFeaturesCount > 0) && (
                    <div className="client-import-fallback-card">
                      <div className="client-import-fallback-head">
                        <strong>Blank Required Spreadsheet Cells Detected</strong>
                        <span>
                          Apply optional fallback values for rows whose spreadsheet cells are empty (valid source values stay unchanged).
                        </span>
                      </div>

                      <div className="client-import-fallback-controls">
                        {importSummary.missingClientCodeCount > 0 && (
                          <label className="client-import-wa-toggle">
                            <input
                              type="checkbox"
                              checked={autoGenerateImportCodes}
                              onChange={(e) => setAutoGenerateImportCodes(e.target.checked)}
                            />
                            <span>
                              <strong>{importSummary.missingClientCodeCount}</strong> row(s) have a blank Client Code — automatically generate unique sequential Client Codes (next: {nextSuggestedClientCode}). Existing codes are never overwritten.
                            </span>
                          </label>
                        )}

                        {importSummary.missingRegDateCount > 0 && (
                          <div className="client-import-fallback-row">
                            <span className="fallback-label">
                              <strong>{importSummary.missingRegDateCount}</strong> row(s) missing Join / Registration Date:
                            </span>
                            <div className="fallback-input-group">
                              <input
                                type="date"
                                value={defaultImportRegDate}
                                onChange={(e) => setDefaultImportRegDate(e.target.value)}
                                aria-label="Fallback Registration Date"
                              />
                              <button
                                type="button"
                                className="client-import-mini-btn"
                                onClick={() => setDefaultImportRegDate(getTodayDateInput())}
                              >
                                Use Today
                              </button>
                              {defaultImportRegDate && (
                                <button
                                  type="button"
                                  className="client-import-mini-btn muted"
                                  onClick={() => setDefaultImportRegDate('')}
                                >
                                  Clear
                                </button>
                              )}
                            </div>
                          </div>
                        )}

                        {importSummary.missingCompanyCount > 0 && (
                          <label className="client-import-wa-toggle">
                            <input
                              type="checkbox"
                              checked={fallbackCompanyFromName}
                              onChange={(e) => setFallbackCompanyFromName(e.target.checked)}
                            />
                            <span>
                              <strong>{importSummary.missingCompanyCount}</strong> row(s) have a blank Company Name — fill from Display Name or Client Name when blank.
                            </span>
                          </label>
                        )}

                        {importSummary.missingServicesCount > 0 && serviceNames.length > 0 && (
                          <div className="client-import-fallback-row">
                            <span className="fallback-label">
                              <strong>{importSummary.missingServicesCount}</strong> row(s) missing Services — default fallback:
                            </span>
                            <div className="fallback-chip-list">
                              {serviceNames.map((svc) => {
                                const active = defaultImportServices.includes(svc);
                                return (
                                  <button
                                    key={svc}
                                    type="button"
                                    className={`fallback-chip ${active ? 'active' : ''}`}
                                    onClick={() =>
                                      setDefaultImportServices((prev) =>
                                        prev.includes(svc)
                                          ? prev.filter((item) => item !== svc)
                                          : [...prev, svc]
                                      )
                                    }
                                  >
                                    {svc}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {importSummary.missingFeaturesCount > 0 && featureNames.length > 0 && (
                          <div className="client-import-fallback-row">
                            <span className="fallback-label">
                              <strong>{importSummary.missingFeaturesCount}</strong> row(s) missing Features — default fallback:
                            </span>
                            <div className="fallback-chip-list">
                              {featureNames.map((feat) => {
                                const active = defaultImportFeatures.includes(feat);
                                return (
                                  <button
                                    key={feat}
                                    type="button"
                                    className={`fallback-chip ${active ? 'active' : ''}`}
                                    onClick={() =>
                                      setDefaultImportFeatures((prev) =>
                                        prev.includes(feat)
                                          ? prev.filter((item) => item !== feat)
                                          : [...prev, feat]
                                      )
                                    }
                                  >
                                    {feat}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Step 4: Duplicate Handling & Row Validation Preview (Part 5) */}
                  <div className="client-import-options-row">
                    <label className="client-import-mode-label">
                      Duplicate Client Code / Mobile Handling:
                    </label>
                    <div className="client-import-mode-pills">
                      <button
                        type="button"
                        className={`client-import-mode-btn ${duplicateMode === 'skip' ? 'active' : ''}`}
                        onClick={() => setDuplicateMode('skip')}
                      >
                        Skip Duplicates
                      </button>
                      <button
                        type="button"
                        className={`client-import-mode-btn ${duplicateMode === 'update' ? 'active' : ''}`}
                        onClick={() => setDuplicateMode('update')}
                      >
                        Update Existing Records
                      </button>
                    </div>
                  </div>

                  <div className="client-import-stats-strip">
                    <button
                      type="button"
                      className={`client-import-pill pill-total pill-filter-btn ${
                        importPreviewFilter === 'all' ? 'active' : ''
                      }`}
                      onClick={() => setImportPreviewFilter('all')}
                    >
                      All Rows: <strong>{importSummary.total}</strong>
                    </button>
                    <button
                      type="button"
                      className={`client-import-pill pill-new pill-filter-btn ${
                        importPreviewFilter === 'ready' ? 'active' : ''
                      }`}
                      onClick={() => setImportPreviewFilter('ready')}
                    >
                      Valid New: <strong>{importSummary.validNewCount}</strong>
                    </button>
                    <button
                      type="button"
                      className={`client-import-pill pill-dup pill-filter-btn ${
                        importPreviewFilter === 'duplicate' ? 'active' : ''
                      }`}
                      onClick={() => setImportPreviewFilter('duplicate')}
                    >
                      Duplicates: <strong>{importSummary.duplicateCount}</strong>
                    </button>
                    <button
                      type="button"
                      className={`client-import-pill pill-err pill-filter-btn ${
                        importPreviewFilter === 'error' ? 'active' : ''
                      }`}
                      onClick={() => setImportPreviewFilter('error')}
                    >
                      Invalid / Errors: <strong>{importSummary.invalidCount}</strong>
                    </button>
                  </div>

                  <div className="client-import-preview-wrap">
                    <table className="client-import-preview-table">
                      <thead>
                        <tr>
                          <th>Row</th>
                          <th>Client Code</th>
                          <th>Company Name</th>
                          <th>Client Name</th>
                          <th>Mobile</th>
                          <th>WhatsApp</th>
                          <th>State</th>
                          <th>Rental</th>
                          <th>Reg. Date</th>
                          <th>Status / Validation</th>
                        </tr>
                      </thead>
                      <tbody>
                        {importSummary.filteredRows.slice(0, 100).map((row) => (
                          <tr key={row._rowNumber} className={`row-${row._status}`}>
                            <td>#{row._rowNumber}</td>
                            <td>
                              {row.clientCode ? (
                                <>
                                  {row.clientCode}
                                  {row._autoGeneratedCode && (
                                    <span className="client-auto-tag">Auto</span>
                                  )}
                                </>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td>{row.companyName || '—'}</td>
                            <td>{row.name || '—'}</td>
                            <td>{row.mobileNumber || '—'}</td>
                            <td>{row.whatsappNumber || '—'}</td>
                            <td>{row.state || '—'}</td>
                            <td>{formatCurrency(row.monthlyRental)}</td>
                            <td>{row.registrationDate || '—'}</td>
                            <td>
                              {row._status === 'new' && (
                                <span className="import-badge badge-new">Ready (New)</span>
                              )}
                              {row._status === 'duplicate' && (
                                <span
                                  className="import-badge badge-dup"
                                  title={row._statusReason}
                                >
                                  {duplicateMode === 'update' ? 'Will Update' : 'Skip'} · {row._statusReason}
                                </span>
                              )}
                              {row._status === 'error' && (
                                <span className="import-badge badge-err" title={row._statusReason}>
                                  {row._statusReason}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {importSummary.filteredRows.length > 100 && (
                      <div className="client-import-preview-more">
                        Showing first 100 of {importSummary.filteredRows.length} matching rows. All valid records will be processed on import.
                      </div>
                    )}
                    {importSummary.filteredRows.length === 0 && (
                      <div className="client-import-preview-more">
                        No rows match the selected preview filter.
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>

            <div className="client-import-footer client-modal-actions ticket-dialog-actions">
              <button
                type="button"
                className="ri-close-btn"
                onClick={closeImportDialog}
                disabled={importing}
              >
                Close
              </button>
              <button
                type="button"
                className="ticket-create-button client-modal-submit-btn"
                onClick={handleConfirmBulkImport}
                disabled={
                  importing ||
                  !importAnalysis ||
                  !selectedRentalHeader ||
                  importSummary.actionableCount === 0
                }
              >
                {importing
                  ? 'Importing Clients...'
                  : importSummary.invalidCount > 0 && importSummary.actionableCount > 0
                    ? `Import ${importSummary.actionableCount} Valid Client${importSummary.actionableCount === 1 ? '' : 's'} (${importSummary.invalidCount} Invalid)`
                    : `Import ${importSummary.actionableCount} Client${importSummary.actionableCount === 1 ? '' : 's'}`}
              </button>
            </div>
          </div>
        </div>
      ), document.body)}

      {/* ────────────────────────────────────────────────────────
          CONTACT CLIENT DIALOG (PHONE CALL, WHATSAPP, EMAIL)
      ──────────────────────────────────────────────────────── */}
      <ContactClientDialog
        contact={contactDialog}
        onClose={() => setContactDialog(null)}
      />
    </div>
  );
}
