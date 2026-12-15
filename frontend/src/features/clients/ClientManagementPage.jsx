import { useState, useEffect, useMemo, useRef } from 'react';
import { getToken } from '../auth/authApi.js';
import { API_BASE } from '../../config/api.js';
import ContactClientDialog from '../tickets/ContactClientDialog.jsx';
import DeleteConfirmDialog from '../../components/DeleteConfirmDialog.jsx';
import MultiSelectDropdown from '../../components/MultiSelectDropdown.jsx';
import {
  parseClientSpreadsheet,
  downloadClientTemplate,
  exportClientsSpreadsheet,
} from './clientImportParser.js';
import {
  sanitizeDigits,
  sanitizeAlphanumericUpper,
  validateClientForm,
  firstErrorMessage,
  extractClientState,
  toggleSelectionItem,
  normalizeClientStatus,
  getClientStatusLabel,
  INDIA_STATES,
  normalizeStateName,
  matchesClientSearch,
} from '../../utils/formValidation.js';
import { handleFormEnterKeyDown } from '../../utils/formNavigation.js';
import { useMasterStatuses } from '../masters/useMasterStatuses.js';
import { useMasterServices, useMasterFeatures } from '../masters/useMasterClientCatalog.js';
import '../../styles/ClientManagementPage.css';
import '../../styles/TicketManagementPage.css';

const API_URL = `${API_BASE}/clients`;

const EMPTY_FORM = {
  name: '',
  companyName: '',
  address: '',
  website: '',
  mobileNumber: '',
  email: '',
  whatsappNumber: '',
  state: '',
  monthlyRental: '',
  registrationDate: '',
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
  const { serviceNames } = useMasterServices();
  const { featureNames } = useMasterFeatures();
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
  const [importRows, setImportRows] = useState([]);
  const [importError, setImportError] = useState('');
  const [importing, setImporting] = useState(false);
  const [duplicateMode, setDuplicateMode] = useState('skip');
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const importFileInputRef = useRef(null);

  // Download dropdown state
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false);
  const downloadMenuRef = useRef(null);

  // Pagination state (keeps 400+ client tables ultra-responsive)
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Form state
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
    setEditingClient(null);
    setForm({
      ...EMPTY_FORM,
      status: 'active',
      registrationDate: '',
    });
    setFormError('');
    setFieldErrors({});
    setDialogOpen(true);
  }

  function openEditDialog(client) {
    if (!isAdmin) return;
    setEditingClient(client);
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
      if (!val || norm === 'sms' || seenFeatures.has(norm)) continue;
      seenFeatures.add(norm);
      clientFeatures.push(masterFeatureByLower.get(norm) || val);
    }

    const digitsMobile = String(client.mobileNumber || '').replace(/\D/g, '');
    const extractedState = extractClientState(client.cityState);
    const canonicalState =
      INDIA_STATES.find(
        (st) => normalizeStateName(st) === normalizeStateName(extractedState)
      ) || extractedState;
    setForm({
      name: client.name || '',
      companyName: client.companyName || '',
      address: client.address || '',
      website: client.website || '',
      mobileNumber: client.mobileNumber || '',
      email: client.email || '',
      whatsappNumber:
        client.whatsappNumber || (digitsMobile.length === 10 ? digitsMobile : ''),
      state: canonicalState,
      monthlyRental:
        client.monthlyRental !== undefined && client.monthlyRental !== null
          ? String(client.monthlyRental)
          : '',
      registrationDate: toDateInputValue(client.registrationDate || client.createdAt),
      aadhaarNumber: client.aadhaarNumber || '',
      panNumber: client.panNumber || '',
      gstNumber: client.gstNumber || '',
      services: clientServices,
      features: clientFeatures,
      status: normalizeClientStatus(client.status),
    });

    setFormError('');
    setFieldErrors({});
    setDialogOpen(true);
  }

  function handleFormChange(field, value) {
    let nextVal = value;
    if (field === 'mobileNumber') {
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
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: '' }));
    }
    if (formError) setFormError('');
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
      { requireAll: !editingClient }
    );
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      setFormError(firstErrorMessage(errs));
      return;
    }
    setFieldErrors({});

    const trimmedName = form.name.trim();
    const trimmedCompany = form.companyName.trim();
    const trimmedMobile = form.mobileNumber.trim();

    try {
      setSaving(true);
      const payload = {
        name: trimmedName,
        companyName: trimmedCompany,
        address: form.address.trim(),
        website: form.website.trim(),
        mobileNumber: trimmedMobile,
        email: form.email.trim(),
        whatsappNumber:
          form.whatsappNumber.trim() ||
          (/^\d{10}$/.test(trimmedMobile) ? trimmedMobile : ''),
        cityState: String(effectiveState || '').trim(),
        monthlyRental: Number(form.monthlyRental) || 0,
        registrationDate: String(form.registrationDate || '').trim(),
        aadhaarNumber: String(form.aadhaarNumber || '').trim(),
        panNumber: String(form.panNumber || '').trim().toUpperCase(),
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
                  tickets:
                    Array.isArray(returnedClient.tickets) && returnedClient.tickets.length > 0
                      ? returnedClient.tickets
                      : c.tickets || [],
                  ticketCount: Math.max(
                    Number(returnedClient.ticketCount || 0),
                    Number(c.ticketCount || 0)
                  ),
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
        showNotice(`✓ Client "${trimmedCompany}" created successfully.`);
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

  // ── Bulk CSV / Excel Import Handlers ──
  const existingMobileSet = useMemo(() => {
    const set = new Set();
    clients.forEach((c) => {
      const digits = String(c.mobileNumber || '').replace(/\D/g, '');
      if (digits) set.add(digits);
    });
    return set;
  }, [clients]);

  const importSummary = useMemo(() => {
    let validNewCount = 0;
    let duplicateCount = 0;
    let invalidCount = 0;

    const annotatedRows = importRows.map((row) => {
      if (row._validationError) {
        invalidCount++;
        return { ...row, _status: 'error' };
      }
      const isDuplicate = existingMobileSet.has(row.mobileNumber);
      if (isDuplicate) {
        duplicateCount++;
        return { ...row, _status: 'duplicate' };
      }
      validNewCount++;
      return { ...row, _status: 'new' };
    });

    const actionableCount =
      isAdmin && duplicateMode === 'update'
        ? validNewCount + duplicateCount
        : validNewCount;

    return {
      total: importRows.length,
      validNewCount,
      duplicateCount,
      invalidCount,
      actionableCount,
      annotatedRows,
    };
  }, [importRows, existingMobileSet, duplicateMode, isAdmin]);

  function openImportDialog() {
    setImportFileName('');
    setImportRows([]);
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
    setImportRows([]);
    setImportFileName(file.name);

    const ext = file.name.split('.').pop()?.toLowerCase();
    if (!['csv', 'xlsx', 'xls', 'ods'].includes(ext)) {
      setImportError('Please select a valid .csv, .xlsx, or .xls file.');
      return;
    }

    try {
      const rows = await parseClientSpreadsheet(file);
      setImportRows(rows);
    } catch (err) {
      setImportError(err.message || 'Could not read the spreadsheet file.');
    }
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
    if (importing || importSummary.actionableCount === 0) return;

    const effectiveDuplicateMode = isAdmin ? duplicateMode : 'skip';
    const validPayloadRows = importSummary.annotatedRows
      .filter(
        (r) =>
          r._status === 'new' ||
          (effectiveDuplicateMode === 'update' && r._status === 'duplicate')
      )
      .map(({ _status, _validationError, ...rest }) => rest);

    if (validPayloadRows.length === 0) {
      setImportError('No valid rows available to import.');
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
          clients: validPayloadRows,
          duplicateMode: effectiveDuplicateMode,
        }),
      });

      const data = await readResponse(res);
      await fetchClients();
      setImportDialogOpen(false);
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

      await readResponse(response);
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
      if (!val || norm === 'sms' || seen.has(norm)) continue;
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
  }, [clients, masterServiceByLower]);

  const activeClientFeatures = useMemo(() => {
    const set = new Set();
    clients.forEach((c) => {
      getClientMasterFeatures(c).forEach((f) => set.add(String(f).trim()));
    });
    return Array.from(set).sort();
  }, [clients, masterFeatureByLower]);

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
        const clientState = normalizeStateName(extractClientState(client.cityState));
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
          aria-label={`Total Clients: ${clients.length}. Click to filter list.`}
          title={`Click to view all ${clients.length} clients as a list`}
          className={`client-stat-card ${cardFilter === 'total' ? 'active' : ''}`}
          style={{
            '--card-accent': '#4f46e5',
            '--card-bg': '#f5f3ff',
            '--card-border': '#c7d2fe',
          }}
          onClick={() => {
            setCardFilter((prev) => (prev === 'total' ? null : 'total'));
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setCardFilter((prev) => (prev === 'total' ? null : 'total'));
            }
          }}
        >
          <div className="client-stat-label">Total Clients</div>
          <div className="client-stat-num">{clients.length}</div>
        </div>

        {/* Active Clients Card */}
        <div
          role="button"
          tabIndex={0}
          aria-pressed={cardFilter === 'active'}
          aria-label={`Active Clients: ${activeClientsCount}. Click to filter active clients.`}
          title={`Click to filter active clients (${activeClientsCount})`}
          className={`client-stat-card stat-accent-green ${cardFilter === 'active' ? 'active' : ''}`}
          style={{
            '--card-accent': '#059669',
            '--card-bg': '#ecfdf5',
            '--card-border': '#a7f3d0',
          }}
          onClick={() => {
            const next = cardFilter === 'active' ? null : 'active';
            setCardFilter(next);
            setStatusFilter(next ? 'active' : 'all');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              const next = cardFilter === 'active' ? null : 'active';
              setCardFilter(next);
              setStatusFilter(next ? 'active' : 'all');
            }
          }}
        >
          <div className="client-stat-label">Active Clients</div>
          <div className="client-stat-num">{activeClientsCount}</div>
        </div>

        {/* Monthly Rental Revenue Card */}
        <div
          role="button"
          tabIndex={0}
          aria-pressed={cardFilter === 'revenue'}
          aria-label={`Monthly Rental Revenue: ${formatCurrency(totalRevenue)}. Click to view paying clients.`}
          title={`Click to filter paying active clients (${clients.filter((c) => normalizeClientStatus(c.status) === 'active' && (Number(c.monthlyRental) || 0) > 0).length} clients)`}
          className={`client-stat-card stat-accent-indigo ${cardFilter === 'revenue' ? 'active' : ''}`}
          style={{
            '--card-accent': '#4f46e5',
            '--card-bg': '#eef2ff',
            '--card-border': '#c7d2fe',
          }}
          onClick={() => {
            setCardFilter((prev) => (prev === 'revenue' ? null : 'revenue'));
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setCardFilter((prev) => (prev === 'revenue' ? null : 'revenue'));
            }
          }}
        >
          <div className="client-stat-label">Monthly Rental Revenue</div>
          <div className="client-stat-num">{formatCurrency(totalRevenue)}</div>
        </div>

        {/* Total Services Card */}
        <div
          role="button"
          tabIndex={0}
          aria-pressed={cardFilter === 'services'}
          aria-label={`Total Services: ${activeClientServices.length}. Click to filter clients with services.`}
          title="Click to filter clients with subscribed services"
          className={`client-stat-card stat-accent-blue ${cardFilter === 'services' ? 'active' : ''}`}
          style={{
            '--card-accent': '#2563eb',
            '--card-bg': '#eff6ff',
            '--card-border': '#bfdbfe',
          }}
          onClick={() => {
            setCardFilter((prev) => (prev === 'services' ? null : 'services'));
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setCardFilter((prev) => (prev === 'services' ? null : 'services'));
            }
          }}
        >
          <div className="client-stat-label">Total Services</div>
          <div className="client-stat-num">{activeClientServices.length}</div>
        </div>

        {/* Total Features Card */}
        <div
          role="button"
          tabIndex={0}
          aria-pressed={cardFilter === 'features'}
          aria-label={`Total Features: ${activeClientFeatures.length}. Click to filter clients with features.`}
          title="Click to filter clients with active features"
          className={`client-stat-card stat-accent-emerald ${cardFilter === 'features' ? 'active' : ''}`}
          style={{
            '--card-accent': '#0d9488',
            '--card-bg': '#f0fdfa',
            '--card-border': '#99f6e4',
          }}
          onClick={() => {
            setCardFilter((prev) => (prev === 'features' ? null : 'features'));
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setCardFilter((prev) => (prev === 'features' ? null : 'features'));
            }
          }}
        >
          <div className="client-stat-label">Total Features</div>
          <div className="client-stat-num">{activeClientFeatures.length}</div>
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
            placeholder="Search ID, company, name, phone, email, Aadhaar, PAN, GST, address..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search clients"
          />
        </div>

        <div className="client-filters-wrap">
          <select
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
          </select>

          <select
            className="client-filter-select select-status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by status"
          >
            <option value="all">All Statuses</option>
            {clientStatuses.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label} Only
              </option>
            ))}
          </select>

          <select
            className="client-filter-select select-services-filter"
            value={serviceFilter}
            onChange={(e) => setServiceFilter(e.target.value)}
            aria-label="Filter by service"
          >
            <option value="all">All Services</option>
            {allUsedServices.map((svc) => (
              <option key={svc} value={svc}>
                {svc}
              </option>
            ))}
          </select>

          <select
            className="client-filter-select select-features-filter"
            value={featureFilter}
            onChange={(e) => setFeatureFilter(e.target.value)}
            aria-label="Filter by feature"
          >
            <option value="all">All Features</option>
            {allUsedFeatures.map((feat) => (
              <option key={feat} value={feat}>
                {feat}
              </option>
            ))}
          </select>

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
          <select
            className="client-filter-select client-pagesize-select"
            value={pageSize}
            onChange={(e) => setPageSize(Number(e.target.value))}
            aria-label="Clients shown per page"
          >
            <option value={10}>10</option>
            <option value={25}>25</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </select>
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
                  <th style={{ minWidth: 86 }}>Client ID</th>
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
                      {/* ID */}
                      <td className="client-id-cell">
                        <span className="client-id-text">{client.id}</span>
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
                          {extractClientState(client.cityState) || '—'}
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
                            <select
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
                            </select>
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
          {filteredClients.length > 0 && totalPages > 1 && (
            <div className="client-pagination-bar">
              <div className="client-pagination-info" aria-hidden="true" />

              <div className="client-pagination-controls">
                <div className="client-page-btns">
                  <button
                    type="button"
                    className="client-page-btn"
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={safeCurrentPage <= 1}
                  >
                    ‹ Prev
                  </button>
                  <span className="client-page-indicator">
                    Page <strong>{safeCurrentPage}</strong> / {totalPages}
                  </span>
                  <button
                    type="button"
                    className="client-page-btn"
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    disabled={safeCurrentPage >= totalPages}
                  >
                    Next ›
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
        )}
      </div>
    )}

      {/* ────────────────────────────────────────────────────────
          CREATE / EDIT CLIENT MODAL DIALOG
      ──────────────────────────────────────────────────────── */}
      {isAdmin && dialogOpen && (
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

              {/* Grid Section 1: Basic Company & Contact Person */}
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

              {/* Grid Section 2: Contact Details */}
              <div className="client-form-row">
                <div className="client-form-field">
                  <label htmlFor="client-mobile">
                    Mobile Number <span className="req-star">*</span>
                  </label>
                  <input
                    id="client-mobile"
                    type="tel"
                    inputMode="numeric"
                    maxLength={15}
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
                      WhatsApp Number <span className="req-star">*</span>
                    </label>
                  </div>
                  <input
                    id="client-whatsapp"
                    type="tel"
                    inputMode="numeric"
                    pattern="\d{10}"
                    maxLength={10}
                    className={fieldErrors.whatsappNumber ? 'ri-input-invalid' : ''}
                    aria-invalid={Boolean(fieldErrors.whatsappNumber)}
                    required
                    placeholder="10-digit WhatsApp number"
                    value={form.whatsappNumber}
                    onChange={(e) => handleFormChange('whatsappNumber', e.target.value)}
                  />
                  {fieldErrors.whatsappNumber && (
                    <span className="ri-field-error">{fieldErrors.whatsappNumber}</span>
                  )}
                </div>
              </div>

              {/* Grid Section 3: Email & Website */}
              <div className="client-form-row">
                <div className="client-form-field">
                  <label htmlFor="client-email">
                    Email Address <span className="req-star">*</span>
                  </label>
                  <input
                    id="client-email"
                    type="email"
                    maxLength={150}
                    className={fieldErrors.email ? 'ri-input-invalid' : ''}
                    aria-invalid={Boolean(fieldErrors.email)}
                    required
                    placeholder="e.g. contact@company.com"
                    value={form.email}
                    onChange={(e) => handleFormChange('email', e.target.value)}
                  />
                  {fieldErrors.email && (
                    <span className="ri-field-error">{fieldErrors.email}</span>
                  )}
                </div>

                <div className="client-form-field">
                  <label htmlFor="client-website">
                    Website URL <span className="req-star">*</span>
                  </label>
                  <input
                    id="client-website"
                    type="url"
                    maxLength={500}
                    className={fieldErrors.website ? 'ri-input-invalid' : ''}
                    aria-invalid={Boolean(fieldErrors.website)}
                    required
                    placeholder="e.g. https://company.com"
                    value={form.website}
                    onChange={(e) => handleFormChange('website', e.target.value)}
                  />
                  {fieldErrors.website && (
                    <span className="ri-field-error">{fieldErrors.website}</span>
                  )}
                </div>
              </div>

              {/* Grid Section 4: State & Monthly Rental */}
              <div className="client-form-row">
                <div className="client-form-field">
                  <label htmlFor="client-state">
                    State <span className="req-star">*</span>
                  </label>
                  <select
                    id="client-state"
                    className={`client-form-select ${fieldErrors.state || fieldErrors.cityState ? 'ri-input-invalid' : ''}`}
                    value={form.state}
                    required
                    onChange={(e) => handleFormChange('state', e.target.value)}
                  >
                    <option value="" disabled hidden>All States</option>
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
                  </select>
                  {fieldErrors.state && (
                    <span className="ri-field-error">{fieldErrors.state}</span>
                  )}
                </div>

                <div className="client-form-field">
                  <label htmlFor="client-monthly-rental">
                    Monthly Rental (₹) <span className="req-star">*</span>
                  </label>
                  <input
                    id="client-monthly-rental"
                    type="number"
                    min="0"
                    max="100000000"
                    step="500"
                    className={fieldErrors.monthlyRental ? 'ri-input-invalid' : ''}
                    aria-invalid={Boolean(fieldErrors.monthlyRental)}
                    required
                    placeholder="e.g. 18500"
                    value={form.monthlyRental}
                    onChange={(e) => handleFormChange('monthlyRental', e.target.value)}
                  />
                  {fieldErrors.monthlyRental && (
                    <span className="ri-field-error">{fieldErrors.monthlyRental}</span>
                  )}
                </div>
              </div>

              {/* Grid Section 5: Client Registration Date & Office Address */}
              <div className="client-form-row">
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

                <div className="client-form-field">
                  <label htmlFor="client-address">
                    Office Address <span className="req-star">*</span>
                  </label>
                  <input
                    id="client-address"
                    type="text"
                    maxLength={500}
                    className={fieldErrors.address ? 'ri-input-invalid' : ''}
                    required
                    placeholder="e.g. 4th Floor, Infinity Tower, Sector 62"
                    value={form.address}
                    onChange={(e) => handleFormChange('address', e.target.value)}
                  />
                  {fieldErrors.address && (
                    <span className="ri-field-error">{fieldErrors.address}</span>
                  )}
                </div>
              </div>

              {/* Grid Section 6: Aadhaar Card, PAN Card & GST */}
              {(() => {
                const renderKycField = ({ field, id, label, maxLength, placeholder, inputMode }) => (
                  <div key={field} className="client-form-field">
                    <label htmlFor={id}>
                      {label} <span className="req-star">*</span>
                    </label>
                    <input
                      id={id}
                      type="text"
                      inputMode={inputMode}
                      maxLength={maxLength}
                      className={fieldErrors[field] ? 'ri-input-invalid' : ''}
                      aria-invalid={Boolean(fieldErrors[field])}
                      required
                      placeholder={placeholder}
                      value={form[field]}
                      onChange={(e) => handleFormChange(field, e.target.value)}
                    />
                    {fieldErrors[field] && (
                      <span className="ri-field-error">{fieldErrors[field]}</span>
                    )}
                  </div>
                );
                return (
                  <div className="client-form-row">
                    <div className="client-form-row">
                      {renderKycField({
                        field: 'aadhaarNumber',
                        id: 'client-aadhaar',
                        label: 'Aadhaar Card',
                        inputMode: 'numeric',
                        maxLength: 12,
                        placeholder: '12-digit Aadhaar',
                      })}
                      {renderKycField({
                        field: 'panNumber',
                        id: 'client-pan',
                        label: 'PAN Card',
                        maxLength: 10,
                        placeholder: 'e.g. ABCDE1234F',
                      })}
                    </div>
                    {renderKycField({
                      field: 'gstNumber',
                      id: 'client-gst',
                      label: 'GST Number',
                      maxLength: 15,
                      placeholder: 'e.g. 24ABCDE1234F1Z5',
                    })}
                  </div>
                );
              })()}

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
                  className="ticket-cancel-button client-modal-cancel-btn"
                  onClick={() => setDialogOpen(false)}
                  disabled={saving}
                >
                  Cancel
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
      )}

      {/* ────────────────────────────────────────────────────────
          VIEW CLIENT DETAILS MODAL
      ──────────────────────────────────────────────────────── */}
      {viewingClient && (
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
                    <span className="client-id-badge">{viewingClient.id}</span>
                    <span className="client-dot-sep">•</span>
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
                      {extractClientState(viewingClient.cityState) || '—'}
                    </span>
                  </div>
                  <div className="client-view-field">
                    <span className="client-field-label">Office Address</span>
                    <span className="client-field-value">
                      {viewingClient.address || 'No street address provided.'}
                    </span>
                  </div>
                </div>
              </div>

              {/* KYC & Tax Details */}
              <div className="client-view-section">
                <div className="client-section-heading">KYC &amp; Tax Details</div>
                <div className="client-view-grid">
                  {[
                    { label: 'Aadhaar Card', value: viewingClient.aadhaarNumber },
                    { label: 'PAN Card', value: viewingClient.panNumber },
                    { label: 'GST Number', value: viewingClient.gstNumber },
                  ].map((item) => (
                    <div key={item.label} className="client-view-field">
                      <span className="client-field-label">{item.label}</span>
                      <span className="client-field-value">
                        {item.value || '—'}
                      </span>
                    </div>
                  ))}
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
      )}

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
          BULK IMPORT CLIENTS DIALOG (CSV / XLSX)
      ──────────────────────────────────────────────────────── */}
      {importDialogOpen && (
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
                  Bulk Import Clients (CSV / Excel)
                </h2>
                <p className="client-modal-sub">
                  Upload your .csv or .xlsx file to add or update hundreds of clients in seconds.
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
                  <strong>Need the exact column format?</strong>
                  <span>
                    Required: <code>name</code>, <code>companyName</code>,{' '}
                    <code>mobileNumber</code>. Optional: <code>email</code>,{' '}
                    <code>whatsappNumber</code>, <code>cityState</code>, <code>monthlyRental</code>,{' '}
                    <code>services</code>, <code>features</code>, <code>status</code>.
                  </span>
                </div>
                <div className="client-import-template-btns">
                  <button
                    type="button"
                    className="client-template-dl-btn"
                    onClick={() => downloadClientTemplate('xlsx')}
                  >
                    <svg
                      width="13"
                      height="13"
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
                    <span>.xlsx Template</span>
                  </button>
                  <button
                    type="button"
                    className="client-template-dl-btn"
                    onClick={() => downloadClientTemplate('csv')}
                  >
                    <svg
                      width="13"
                      height="13"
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
                    ? `Selected: ${importFileName}`
                    : 'Click to browse or drag & drop your .csv / .xlsx file here'}
                </div>
                <div className="client-import-drop-sub">
                  Supports Excel (.xlsx, .xls) and CSV spreadsheets
                </div>
              </div>

              {importError && (
                <div className="client-form-error" role="alert">
                  {importError}
                </div>
              )}

              {/* Step 3: Preview Summary & Options */}
              {importRows.length > 0 && (
                <>
                  <div className="client-import-options-row">
                    <label className="client-import-mode-label">
                      If Mobile Number already exists:
                    </label>
                    <div className="client-import-mode-pills">
                      <button
                        type="button"
                        className={`client-import-mode-btn ${duplicateMode === 'skip' ? 'active' : ''}`}
                        onClick={() => setDuplicateMode('skip')}
                      >
                        Skip Duplicates
                      </button>
                      {isAdmin && (
                        <button
                          type="button"
                          className={`client-import-mode-btn ${duplicateMode === 'update' ? 'active' : ''}`}
                          onClick={() => setDuplicateMode('update')}
                        >
                          Update Existing
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="client-import-stats-strip">
                    <span className="client-import-pill pill-total">
                      Total Rows: <strong>{importSummary.total}</strong>
                    </span>
                    <span className="client-import-pill pill-new">
                      New Clients: <strong>{importSummary.validNewCount}</strong>
                    </span>
                    <span className="client-import-pill pill-dup">
                      Existing / Duplicates: <strong>{importSummary.duplicateCount}</strong>
                    </span>
                    {importSummary.invalidCount > 0 && (
                      <span className="client-import-pill pill-err">
                        Invalid Rows: <strong>{importSummary.invalidCount}</strong>
                      </span>
                    )}
                  </div>

                  <div className="client-import-preview-wrap">
                    <table className="client-import-preview-table">
                      <thead>
                        <tr>
                          <th>Row</th>
                          <th>Name</th>
                          <th>Company</th>
                          <th>Mobile</th>
                          <th>State</th>
                          <th>Rental</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {importSummary.annotatedRows.slice(0, 100).map((row) => (
                          <tr key={row._rowNumber} className={`row-${row._status}`}>
                            <td>#{row._rowNumber}</td>
                            <td>{row.name || '—'}</td>
                            <td>{row.companyName || '—'}</td>
                            <td>{row.mobileNumber || '—'}</td>
                            <td>{extractClientState(row.cityState) || '—'}</td>
                            <td>{formatCurrency(row.monthlyRental)}</td>
                            <td>
                              {row._status === 'new' && (
                                <span className="import-badge badge-new">Ready (New)</span>
                              )}
                              {row._status === 'duplicate' && (
                                <span className="import-badge badge-dup">
                                  {isAdmin && duplicateMode === 'update' ? 'Will Update' : 'Skip (Exists)'}
                                </span>
                              )}
                              {row._status === 'error' && (
                                <span className="import-badge badge-err">
                                  {row._validationError}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {importSummary.annotatedRows.length > 100 && (
                      <div className="client-import-preview-more">
                        Showing first 100 of {importSummary.annotatedRows.length} rows. All valid rows will be imported.
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>

            <div className="client-import-footer client-modal-actions ticket-dialog-actions">
              <button
                type="button"
                className="ticket-cancel-button client-modal-cancel-btn"
                onClick={closeImportDialog}
                disabled={importing}
              >
                Cancel
              </button>
              <button
                type="button"
                className="ticket-create-button client-modal-submit-btn"
                onClick={handleConfirmBulkImport}
                disabled={importing || importSummary.actionableCount === 0}
              >
                {importing
                  ? 'Importing Clients...'
                  : `Import ${importSummary.actionableCount} Client${importSummary.actionableCount === 1 ? '' : 's'}`}
              </button>
            </div>
          </div>
        </div>
      )}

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
