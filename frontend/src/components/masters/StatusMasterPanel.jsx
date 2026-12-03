import { useEffect, useMemo, useState } from 'react';
import {
  getAdminStatuses,
  createStatus,
  updateStatus,
  toggleStatusState,
  deleteStatus,
} from '../../api/statusApi.js';
import {
  validateStatusMasterForm,
  firstErrorMessage,
} from '../../utils/formValidation.js';
import { handleFormEnterKeyDown } from '../../utils/formNavigation.js';
import DeleteConfirmDialog from '../DeleteConfirmDialog.jsx';

const ENTITY_META = {
  ticket: { label: 'Tickets', pillClass: 'is-ticket' },
  client: { label: 'Clients', pillClass: 'is-client' },
  employee: { label: 'Employees', pillClass: 'is-employee' },
};

const COLOR_PRESETS = [
  '#2563eb',
  '#4f46e5',
  '#059669',
  '#d97706',
  '#dc2626',
  '#64748b',
];

const STANDARD_ROW_STATES = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
];

const CLIENT_ROW_STATES = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
  { value: 'suspended', label: 'Suspended' },
  { value: 'terminated', label: 'Terminated' },
];

const EMPTY_STATUS_FORM = {
  entityType: 'ticket',
  label: '',
  color: '#2563eb',
  description: '',
  status: 'active',
};

const STATUS_STAT_CONFIG = {
  total: {
    key: 'total',
    title: 'All Statuses',
    description: 'Complete list of configured Ticket, Client, and Employee statuses.',
    color: '#4f46e5',
    pillBg: '#eef2ff',
    pillColor: '#4338ca',
    pillBorder: '#c7d2fe',
  },
  ticket: {
    key: 'ticket',
    title: 'Ticket Statuses',
    description: 'Statuses available across Dashboard, Raise Ticket, and Ticket Management.',
    color: '#2563eb',
    pillBg: '#eff6ff',
    pillColor: '#1d4ed8',
    pillBorder: '#bfdbfe',
  },
  client: {
    key: 'client',
    title: 'Client Statuses',
    description: 'Statuses used for client profiles, billing states, and filters.',
    color: '#059669',
    pillBg: '#ecfdf5',
    pillColor: '#047857',
    pillBorder: '#a7f3d0',
  },
  employee: {
    key: 'employee',
    title: 'Employee Statuses',
    description: 'Statuses controlling staff access and directory state.',
    color: '#d97706',
    pillBg: '#fffbeb',
    pillColor: '#b45309',
    pillBorder: '#fde68a',
  },
};

export default function StatusMasterPanel() {
  const [statuses, setStatuses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [notice, setNotice] = useState('');

  // Search, filters & pagination ("Shows" 10/25/50/100)
  const [search, setSearch] = useState('');
  const [entityFilter, setEntityFilter] = useState('all');
  const [stateFilter, setStateFilter] = useState('all');
  const [cardFilter, setCardFilter] = useState(null);
  const [pageSize, setPageSize] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);

  // Add / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [form, setForm] = useState(EMPTY_STATUS_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [modalError, setModalError] = useState('');
  const [saving, setSaving] = useState(false);

  // Inline state toggle
  const [togglingId, setTogglingId] = useState(null);

  // Delete confirmation modal
  const [deletingItem, setDeletingItem] = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  async function loadStatuses() {
    setLoading(true);
    setPageError('');
    try {
      const list = await getAdminStatuses();
      setStatuses(list);
    } catch (err) {
      setPageError(err.message || 'Failed to load status master list.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadStatuses();
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 3000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, entityFilter, stateFilter, cardFilter, pageSize]);

  useEffect(() => {
    if (!modalOpen) return;
    function onKeyDown(e) {
      if (e.key === 'Escape' && !saving) {
        setModalOpen(false);
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [modalOpen, saving]);

  const counts = useMemo(() => {
    return {
      total: statuses.length,
      ticket: statuses.filter((s) => s.entityType === 'ticket').length,
      client: statuses.filter((s) => s.entityType === 'client').length,
      employee: statuses.filter((s) => s.entityType === 'employee').length,
    };
  }, [statuses]);

  const filteredStatuses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return statuses.filter((item) => {
      const matchesEntity =
        entityFilter === 'all' || item.entityType === entityFilter;
      const matchesState =
        stateFilter === 'all' || item.status === stateFilter;
      const entityLabel = ENTITY_META[item.entityType]?.label || '';
      const matchesSearch =
        !q ||
        item.label.toLowerCase().includes(q) ||
        item.value.toLowerCase().includes(q) ||
        entityLabel.toLowerCase().includes(q) ||
        String(item.description || '').toLowerCase().includes(q);
      return matchesEntity && matchesState && matchesSearch;
    });
  }, [statuses, search, entityFilter, stateFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredStatuses.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const paginatedStatuses = filteredStatuses.slice(
    startIndex,
    startIndex + pageSize
  );

  function openAddModal() {
    setEditingItem(null);
    setForm({
      ...EMPTY_STATUS_FORM,
      entityType: entityFilter !== 'all' ? entityFilter : 'ticket',
    });
    setFieldErrors({});
    setModalError('');
    setModalOpen(true);
  }

  function openEditModal(item) {
    setEditingItem(item);
    setForm({
      entityType: item.entityType || 'ticket',
      label: item.label || '',
      color: item.color || '#2563eb',
      description: item.description || '',
      status: item.status || 'active',
    });
    setFieldErrors({});
    setModalError('');
    setModalOpen(true);
  }

  function closeModal() {
    if (saving) return;
    setModalOpen(false);
  }

  async function handleSaveSubmit(e) {
    e.preventDefault();
    const errs = validateStatusMasterForm(form);
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      setModalError(firstErrorMessage(errs));
      return;
    }

    setFieldErrors({});
    setModalError('');
    setSaving(true);

    const payload = {
      entityType: form.entityType,
      label: form.label.trim(),
      color: form.color || '#2563eb',
      description: form.description.trim(),
      status: form.status || 'active',
    };

    try {
      if (editingItem) {
        const updated = await updateStatus(editingItem.id, payload);
        setStatuses((prev) =>
          prev.map((s) => (Number(s.id) === Number(updated.id) ? updated : s))
        );
        setNotice(`Status "${updated.label}" updated.`);
      } else {
        const created = await createStatus(payload);
        setStatuses((prev) => [...prev, created]);
        setNotice(`Status "${created.label}" added.`);
      }
      window.dispatchEvent(new Event('statuses-updated'));
      setModalOpen(false);
    } catch (err) {
      if (err.fieldErrors) setFieldErrors(err.fieldErrors);
      setModalError(err.message || 'Failed to save status.');
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusStateChange(item, nextState) {
    if (togglingId || !nextState || item.status === nextState) return;
    setTogglingId(item.id);
    setPageError('');
    try {
      const updated = await toggleStatusState(item.id, nextState);
      setStatuses((prev) =>
        prev.map((s) => (Number(s.id) === Number(updated.id) ? updated : s))
      );
      window.dispatchEvent(new Event('statuses-updated'));
      setNotice(`"${updated.label}" marked ${nextState}.`);
    } catch (err) {
      setPageError(err.message || 'Failed to update status state.');
    } finally {
      setTogglingId(null);
    }
  }

  async function confirmDelete() {
    if (!deletingItem) return;
    setDeleteLoading(true);
    setDeleteError('');
    try {
      await deleteStatus(deletingItem.id);
      setStatuses((prev) =>
        prev.filter((s) => Number(s.id) !== Number(deletingItem.id))
      );
      window.dispatchEvent(new Event('statuses-updated'));
      setNotice(`Status "${deletingItem.label}" deleted.`);
      setDeletingItem(null);
    } catch (err) {
      setDeleteError(err.message || 'Failed to delete status.');
    } finally {
      setDeleteLoading(false);
    }
  }

  function toggleStatCard(key) {
    const next = cardFilter === key ? null : key;
    setCardFilter(next);
    if (next === 'ticket' || next === 'client' || next === 'employee') {
      setEntityFilter(next);
      if (next !== 'client' && (stateFilter === 'suspended' || stateFilter === 'terminated')) {
        setStateFilter('all');
      }
    } else {
      setEntityFilter('all');
      if (stateFilter === 'suspended' || stateFilter === 'terminated') {
        setStateFilter('all');
      }
    }
  }

  const statCards = [
    {
      key: 'total',
      label: 'Total Statuses',
      value: counts.total,
      accentClass: '',
      accent: '#4f46e5',
      bg: '#f5f3ff',
      border: '#c7d2fe',
      ariaLabel: `Total Statuses: ${counts.total}. Click to view all statuses.`,
      title: `Click to view all ${counts.total} statuses`,
    },
    {
      key: 'ticket',
      label: 'Ticket Statuses',
      value: counts.ticket,
      accentClass: 'stat-accent-blue',
      accent: '#2563eb',
      bg: '#eff6ff',
      border: '#bfdbfe',
      ariaLabel: `Ticket Statuses: ${counts.ticket}. Click to filter ticket statuses.`,
      title: `Click to filter ticket statuses (${counts.ticket})`,
    },
    {
      key: 'client',
      label: 'Client Statuses',
      value: counts.client,
      accentClass: 'stat-accent-green',
      accent: '#059669',
      bg: '#ecfdf5',
      border: '#a7f3d0',
      ariaLabel: `Client Statuses: ${counts.client}. Click to filter client statuses.`,
      title: `Click to filter client statuses (${counts.client})`,
    },
    {
      key: 'employee',
      label: 'Employee Statuses',
      value: counts.employee,
      accentClass: 'stat-accent-amber',
      accent: '#d97706',
      bg: '#fffbeb',
      border: '#fde68a',
      ariaLabel: `Employee Statuses: ${counts.employee}. Click to filter employee statuses.`,
      title: `Click to filter employee statuses (${counts.employee})`,
    },
  ];

  const hasActiveFilters =
    Boolean(search) ||
    entityFilter !== 'all' ||
    stateFilter !== 'all' ||
    Boolean(cardFilter);

  return (
    <div className="masters-panel">
      {/* Header */}
      <div className="masters-header">
        <div>
          <h1 className="masters-title">Status Master</h1>
        </div>
        <button
          type="button"
          className="masters-primary-btn"
          onClick={openAddModal}
        >
          + Add Status
        </button>
      </div>

      {/* Accessible Stat Cards (Matched to Client & Category Master) */}
      <div
        className="masters-stat-grid"
        role="region"
        aria-label="Status statistics overview"
      >
        {statCards.map((card) => (
          <div
            key={card.key}
            role="button"
            tabIndex={0}
            aria-pressed={cardFilter === card.key}
            aria-label={card.ariaLabel}
            title={card.title}
            className={`masters-stat-card ${card.accentClass} ${
              cardFilter === card.key ? 'active' : ''
            }`.trim()}
            style={{
              '--card-accent': card.accent,
              '--card-bg': card.bg,
              '--card-border': card.border,
            }}
            onClick={() => toggleStatCard(card.key)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                toggleStatCard(card.key);
              }
            }}
          >
            <div className="masters-stat-label">{card.label}</div>
            <div className="masters-stat-num">{card.value}</div>
          </div>
        ))}
      </div>

      {notice && (
        <div className="masters-banner is-success" role="status">
          {notice}
        </div>
      )}
      {pageError && (
        <div className="masters-banner is-error" role="alert">
          {pageError}
        </div>
      )}

      {/* Filter & Search Toolbar */}
      <div className="masters-toolbar">
        <div className="masters-search-wrap">
          <svg
            className="masters-search-icon"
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
            className="masters-search-input"
            placeholder="Search status name, module, or description..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search statuses"
          />
        </div>

        <div className="masters-filters-wrap">
          <select
            className="masters-filter-select select-module-filter"
            value={entityFilter}
            onChange={(e) => {
              const val = e.target.value;
              setEntityFilter(val);
              setCardFilter(
                val === 'ticket' || val === 'client' || val === 'employee'
                  ? val
                  : null
              );
              if (val !== 'client' && (stateFilter === 'suspended' || stateFilter === 'terminated')) {
                setStateFilter('all');
              }
            }}
            aria-label="Filter by module"
          >
            <option value="all">All Modules</option>
            <option value="ticket">Tickets</option>
            <option value="client">Clients</option>
            <option value="employee">Employees</option>
          </select>

          <select
            className="masters-filter-select select-status-filter"
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value)}
            aria-label="Filter by active state"
          >
            <option value="all">All Statuses</option>
            {(cardFilter === 'client' || entityFilter === 'client'
              ? CLIENT_ROW_STATES
              : STANDARD_ROW_STATES
            ).map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label} Only
              </option>
            ))}
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              className="masters-clear-filters-btn"
              onClick={() => {
                setSearch('');
                setEntityFilter('all');
                setStateFilter('all');
                setCardFilter(null);
              }}
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Rows / Shows Bar */}
      <div className="masters-rows-bar">
        <div className="masters-rows-summary">
          {filteredStatuses.length === 0 ? (
            <span>Showing <strong>0</strong> statuses</span>
          ) : (
            <span>
              Showing{' '}
              <strong>
                {startIndex + 1}–{Math.min(startIndex + paginatedStatuses.length, filteredStatuses.length)}
              </strong>{' '}
              of <strong>{filteredStatuses.length}</strong>{' '}
              {filteredStatuses.length === 1 ? 'status' : 'statuses'}
            </span>
          )}
        </div>

        <label className="masters-pagesize-label">
          <span>Shows:</span>
          <select
            className="masters-filter-select masters-pagesize-select"
            value={pageSize}
            onChange={(e) => setPageSize(Number(e.target.value))}
            aria-label="Statuses shown per page"
          >
            <option value={10}>10</option>
            <option value={25}>25</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </select>
        </label>
      </div>

      {/* Status Table Card */}
      <div className="masters-table-card">
        {cardFilter && STATUS_STAT_CONFIG[cardFilter] && (
          <div
            className="masters-stat-filter-header"
            style={{
              borderLeft: `4px solid ${STATUS_STAT_CONFIG[cardFilter].color}`,
            }}
          >
            <div className="masters-stat-filter-header-left">
              <div className="masters-stat-filter-title-row">
                <span className="masters-stat-filter-title">
                  {STATUS_STAT_CONFIG[cardFilter].title}
                </span>
                <span
                  className="masters-stat-filter-pill"
                  style={{
                    background: STATUS_STAT_CONFIG[cardFilter].pillBg,
                    color: STATUS_STAT_CONFIG[cardFilter].pillColor,
                    border: `1px solid ${STATUS_STAT_CONFIG[cardFilter].pillBorder}`,
                  }}
                >
                  {filteredStatuses.length}{' '}
                  {filteredStatuses.length === 1 ? 'status' : 'statuses'}
                </span>
              </div>
              <span className="masters-stat-filter-sub">
                {STATUS_STAT_CONFIG[cardFilter].description}
              </span>
            </div>
          </div>
        )}

        {loading ? (
          <div className="masters-empty-state">Loading statuses...</div>
        ) : paginatedStatuses.length === 0 ? (
          <div className="masters-empty-state">
            {statuses.length === 0
              ? 'No statuses configured yet. Click "+ Add Status" to create your first one.'
              : 'No statuses match the current search or filter.'}
          </div>
        ) : (
          <div className="masters-table-scroll">
            <table className="masters-table">
              <thead>
                <tr>
                  <th style={{ width: 56 }}>#</th>
                  <th style={{ minWidth: 190 }}>Status Name</th>
                  <th style={{ minWidth: 120 }}>Module</th>
                  <th>Description</th>
                  <th style={{ width: 115 }}>Status</th>
                  <th style={{ width: 110, textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedStatuses.map((item, idx) => {
                  const rowStates =
                    item.entityType === 'client'
                      ? CLIENT_ROW_STATES
                      : STANDARD_ROW_STATES;
                  const rowStatusValue = rowStates.some(
                    (opt) => opt.value === item.status
                  )
                    ? item.status
                    : 'active';
                  const entityInfo = ENTITY_META[item.entityType] || ENTITY_META.ticket;
                  const swatchColor = item.color || '#2563eb';
                  return (
                    <tr key={item.id}>
                      <td className="masters-col-num">{startIndex + idx + 1}</td>
                      <td>
                        <div className="masters-status-label-cell">
                          <span
                            className="masters-status-preview-pill"
                            style={{
                              backgroundColor: `${swatchColor}14`,
                              color: swatchColor,
                              borderColor: `${swatchColor}40`,
                            }}
                          >
                            <span
                              className="masters-status-dot"
                              style={{ backgroundColor: swatchColor }}
                            />
                            {item.label}
                          </span>
                        </div>
                      </td>
                      <td>
                        <span className={`masters-pill ${entityInfo.pillClass}`}>
                          {entityInfo.label}
                        </span>
                      </td>
                      <td>
                        <div className="masters-desc-cell">
                          {item.description || <span className="masters-muted">—</span>}
                        </div>
                      </td>
                      <td>
                        <select
                          className={`masters-status-badge-select status-${rowStatusValue}`}
                          value={rowStatusValue}
                          disabled={togglingId === item.id}
                          onChange={(e) => handleStatusStateChange(item, e.target.value)}
                          aria-label={`Change status for ${item.label}`}
                          title="Change status"
                        >
                          {rowStates.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div className="masters-row-actions">
                          <button
                            type="button"
                            className="masters-icon-btn edit-btn"
                            onClick={() => openEditModal(item)}
                            title={`Edit ${item.label}`}
                            aria-label={`Edit ${item.label}`}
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
                            className="masters-icon-btn delete-btn"
                            onClick={() => {
                              setDeleteError('');
                              setDeletingItem(item);
                            }}
                            title={`Delete ${item.label}`}
                            aria-label={`Delete ${item.label}`}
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
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {!loading && filteredStatuses.length > 0 && (
          <div className="masters-pagination">
            <span className="masters-pagination-info">
              Showing {startIndex + 1}–{Math.min(startIndex + pageSize, filteredStatuses.length)} of{' '}
              {filteredStatuses.length} statuses
            </span>
            <div className="masters-pagination-controls">
              <button
                type="button"
                className="masters-page-btn"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              >
                Prev
              </button>
              <span className="masters-page-indicator">
                Page {safePage} of {totalPages}
              </span>
              <button
                type="button"
                className="masters-page-btn"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Add / Edit Status Modal */}
      {modalOpen && (
        <div
          className="masters-modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeModal();
          }}
        >
          <div
            className="masters-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="status-modal-title"
          >
            <div className="masters-modal-header">
              <h2 id="status-modal-title">
                {editingItem ? 'Edit Status' : 'Add Status'}
              </h2>
              <button
                type="button"
                className="masters-modal-close"
                onClick={closeModal}
                aria-label="Close modal"
              >
                ✕
              </button>
            </div>

            {modalError && (
              <div className="masters-banner is-error" role="alert" style={{ marginBottom: 12 }}>
                {modalError}
              </div>
            )}

            <form onSubmit={handleSaveSubmit} onKeyDown={handleFormEnterKeyDown} noValidate>
              <div className="masters-form-row">
                <div className="masters-form-group">
                  <label htmlFor="status-master-entity">Module *</label>
                  <select
                    id="status-master-entity"
                    value={form.entityType}
                    className={fieldErrors.entityType ? 'ri-input-invalid' : ''}
                    onChange={(e) => {
                      const nextEntity = e.target.value;
                      setForm((prev) => ({
                        ...prev,
                        entityType: nextEntity,
                        status:
                          nextEntity !== 'client' &&
                          (prev.status === 'suspended' || prev.status === 'terminated')
                            ? 'active'
                            : prev.status,
                      }));
                      if (fieldErrors.entityType) {
                        setFieldErrors((prev) => ({ ...prev, entityType: '' }));
                      }
                    }}
                  >
                    <option value="ticket">Tickets</option>
                    <option value="client">Clients</option>
                    <option value="employee">Employees</option>
                  </select>
                  {fieldErrors.entityType && (
                    <span className="ri-field-error">{fieldErrors.entityType}</span>
                  )}
                </div>

                <div className="masters-form-group">
                  <label htmlFor="status-master-state">State</label>
                  <select
                    id="status-master-state"
                    value={form.status}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, status: e.target.value }))
                    }
                  >
                    {(form.entityType === 'client'
                      ? CLIENT_ROW_STATES
                      : STANDARD_ROW_STATES
                    ).map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="masters-form-group">
                <div className="masters-label-row">
                  <label htmlFor="status-master-label">Status Name *</label>
                  <span className="masters-char-count">{form.label.length}/50</span>
                </div>
                <input
                  id="status-master-label"
                  type="text"
                  maxLength={50}
                  className={fieldErrors.label ? 'ri-input-invalid' : ''}
                  aria-invalid={Boolean(fieldErrors.label)}
                  placeholder="e.g. Waiting on Client, On Hold, Pending KYC..."
                  value={form.label}
                  onChange={(e) => {
                    const nextLabel = e.target.value.slice(0, 50);
                    setForm((prev) => ({
                      ...prev,
                      label: nextLabel,
                    }));
                    if (fieldErrors.label) setFieldErrors((prev) => ({ ...prev, label: '' }));
                    if (modalError) setModalError('');
                  }}
                  autoFocus
                  required
                />
                {fieldErrors.label && (
                  <span className="ri-field-error">{fieldErrors.label}</span>
                )}
              </div>

              <div className="masters-form-group">
                <div className="masters-label-row">
                  <label htmlFor="status-master-color">Badge Color</label>
                  <span className="masters-char-count">{form.color}</span>
                </div>
                <div className="masters-color-picker-row">
                  <input
                    id="status-master-color"
                    type="color"
                    className="masters-color-input"
                    value={form.color}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, color: e.target.value }))
                    }
                    aria-label="Pick badge color"
                  />
                  <div className="masters-color-swatches">
                    {COLOR_PRESETS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        className={`masters-color-swatch ${
                          form.color.toLowerCase() === hex ? 'selected' : ''
                        }`}
                        style={{ backgroundColor: hex }}
                        onClick={() => setForm((prev) => ({ ...prev, color: hex }))}
                        aria-label={`Select color ${hex}`}
                        title={hex}
                      />
                    ))}
                  </div>
                  <span
                    className="masters-status-preview-pill"
                    style={{
                      backgroundColor: `${form.color}14`,
                      color: form.color,
                      borderColor: `${form.color}40`,
                      marginLeft: 'auto',
                    }}
                  >
                    <span
                      className="masters-status-dot"
                      style={{ backgroundColor: form.color }}
                    />
                    {form.label.trim() || 'Preview'}
                  </span>
                </div>
                {fieldErrors.color && (
                  <span className="ri-field-error">{fieldErrors.color}</span>
                )}
              </div>

              <div className="masters-form-group">
                <div className="masters-label-row">
                  <label htmlFor="status-master-desc">Description</label>
                  <span className="masters-char-count">{form.description.length}/255</span>
                </div>
                <textarea
                  id="status-master-desc"
                  rows={2}
                  maxLength={255}
                  className={fieldErrors.description ? 'ri-input-invalid' : ''}
                  aria-invalid={Boolean(fieldErrors.description)}
                  placeholder="Optional short note explaining when this status applies..."
                  value={form.description}
                  onChange={(e) => {
                    setForm((prev) => ({
                      ...prev,
                      description: e.target.value.slice(0, 255),
                    }));
                    if (fieldErrors.description) {
                      setFieldErrors((prev) => ({ ...prev, description: '' }));
                    }
                  }}
                />
                {fieldErrors.description && (
                  <span className="ri-field-error">{fieldErrors.description}</span>
                )}
              </div>

              <div className="masters-modal-actions">
                <button
                  type="button"
                  className="masters-secondary-btn"
                  onClick={closeModal}
                  disabled={saving}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="masters-primary-btn"
                  disabled={saving}
                >
                  {saving
                    ? 'Saving...'
                    : editingItem
                    ? 'Save Changes'
                    : 'Add Status'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Two-Step Delete Confirmation */}
      <DeleteConfirmDialog
        open={Boolean(deletingItem)}
        titleId="delete-status-title"
        title="Delete Status?"
        error={deleteError}
        loading={deleteLoading}
        onCancel={() => {
          setDeletingItem(null);
          setDeleteError('');
        }}
        onConfirm={confirmDelete}
      >
        {deletingItem && (
          <p style={{ margin: 0, fontSize: 13.5, color: '#475569' }}>
            Are you sure you want to remove{' '}
            <strong style={{ color: '#0f172a' }}>{deletingItem.label}</strong> from
            Status Master? Existing records using this status will remain unchanged.
          </p>
        )}
      </DeleteConfirmDialog>
    </div>
  );
}
