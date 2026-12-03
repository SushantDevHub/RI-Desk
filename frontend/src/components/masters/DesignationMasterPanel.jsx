import { useEffect, useMemo, useState } from 'react';
import {
  getAdminDesignations,
  createDesignation,
  updateDesignation,
  toggleDesignationStatus,
  deleteDesignation,
} from '../../api/designationApi.js';
import {
  validateDesignationMasterForm,
  firstErrorMessage,
} from '../../utils/formValidation.js';
import { handleFormEnterKeyDown } from '../../utils/formNavigation.js';
import DeleteConfirmDialog from '../DeleteConfirmDialog.jsx';

const DEFAULT_DEPARTMENTS = [
  'Support',
  'Technical Support',
  'Helpdesk',
  'Client Relations',
  'Operations',
  'Billing & Accounts',
  'IT & Admin',
  'Management',
];

const EMPTY_DESIGNATION_FORM = {
  title: '',
  code: '',
  department: 'Support',
  description: '',
  status: 'active',
};

const DESIGNATION_STAT_CONFIG = {
  total: {
    key: 'total',
    title: 'All Designations',
    description: 'Showing every job designation configured across employee rosters.',
    color: '#4f46e5',
    pillBg: '#eef2ff',
    pillColor: '#4338ca',
    pillBorder: '#c7d2fe',
  },
  active: {
    key: 'active',
    title: 'Active Designations',
    description: 'Designations currently visible in Create and Edit Employee forms.',
    color: '#059669',
    pillBg: '#ecfdf5',
    pillColor: '#047857',
    pillBorder: '#a7f3d0',
  },
  inactive: {
    key: 'inactive',
    title: 'Inactive Designations',
    description: 'Hidden designations excluded from new employee dropdowns.',
    color: '#d97706',
    pillBg: '#fffbeb',
    pillColor: '#b45309',
    pillBorder: '#fde68a',
  },
};

export default function DesignationMasterPanel() {
  const [designations, setDesignations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [notice, setNotice] = useState('');

  // Search, filter & pagination ("Shows" 10/25/50/100)
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [cardFilter, setCardFilter] = useState(null);
  const [pageSize, setPageSize] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);

  // Add / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [form, setForm] = useState(EMPTY_DESIGNATION_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [modalError, setModalError] = useState('');
  const [saving, setSaving] = useState(false);

  // Status toggle loading state
  const [togglingId, setTogglingId] = useState(null);

  // Delete confirmation modal
  const [deletingItem, setDeletingItem] = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  async function loadDesignations() {
    setLoading(true);
    setPageError('');
    try {
      const list = await getAdminDesignations();
      setDesignations(list);
    } catch (err) {
      setPageError(err.message || 'Failed to load designation master list.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDesignations();
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 3000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, deptFilter, statusFilter, cardFilter, pageSize]);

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
    const active = designations.filter((d) => d.status !== 'inactive').length;
    return {
      total: designations.length,
      active,
      inactive: designations.length - active,
    };
  }, [designations]);

  const departmentOptions = useMemo(() => {
    const existingDepts = designations
      .map((d) => String(d.department || '').trim())
      .filter(Boolean);
    return Array.from(new Set(existingDepts)).sort((a, b) => a.localeCompare(b));
  }, [designations]);

  const modalDepartmentSuggestions = useMemo(() => {
    return Array.from(new Set([...DEFAULT_DEPARTMENTS, ...departmentOptions])).sort((a, b) =>
      a.localeCompare(b)
    );
  }, [departmentOptions]);

  const filteredDesignations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return designations.filter((item) => {
      const matchesDept =
        deptFilter === 'all' ||
        String(item.department || '').trim().toLowerCase() === deptFilter.toLowerCase();
      const matchesStatus =
        statusFilter === 'all' || item.status === statusFilter;
      const matchesSearch =
        !q ||
        item.title.toLowerCase().includes(q) ||
        String(item.code || '').toLowerCase().includes(q) ||
        String(item.department || '').toLowerCase().includes(q) ||
        String(item.description || '').toLowerCase().includes(q);
      return matchesDept && matchesStatus && matchesSearch;
    });
  }, [designations, search, deptFilter, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredDesignations.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const paginatedDesignations = filteredDesignations.slice(
    startIndex,
    startIndex + pageSize
  );

  function openAddModal() {
    setEditingItem(null);
    setForm({
      ...EMPTY_DESIGNATION_FORM,
      department: deptFilter !== 'all' ? deptFilter : 'Support',
    });
    setFieldErrors({});
    setModalError('');
    setModalOpen(true);
  }

  function openEditModal(item) {
    setEditingItem(item);
    setForm({
      title: item.title || '',
      code: item.code || '',
      department: item.department || 'Support',
      description: item.description || '',
      status: item.status === 'inactive' ? 'inactive' : 'active',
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
    const errs = validateDesignationMasterForm(form);
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      setModalError(firstErrorMessage(errs));
      return;
    }

    setFieldErrors({});
    setModalError('');
    setSaving(true);

    const payload = {
      title: form.title.trim(),
      code: form.code.trim().toUpperCase(),
      department: form.department.trim() || 'Support',
      description: form.description.trim(),
      status: form.status === 'inactive' ? 'inactive' : 'active',
    };

    try {
      if (editingItem) {
        const updated = await updateDesignation(editingItem.id, payload);
        setDesignations((prev) =>
          prev.map((d) => (Number(d.id) === Number(updated.id) ? updated : d))
        );
        setNotice(`Designation "${updated.title}" updated.`);
      } else {
        const created = await createDesignation(payload);
        setDesignations((prev) => [...prev, created]);
        setNotice(`Designation "${created.title}" added.`);
      }
      window.dispatchEvent(new Event('designations-updated'));
      setModalOpen(false);
    } catch (err) {
      if (err.fieldErrors) setFieldErrors(err.fieldErrors);
      setModalError(err.message || 'Failed to save designation.');
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusChange(item, nextStatus) {
    if (togglingId || !nextStatus || item.status === nextStatus) return;
    setTogglingId(item.id);
    setPageError('');
    try {
      const updated = await toggleDesignationStatus(item.id, nextStatus);
      setDesignations((prev) =>
        prev.map((d) => (Number(d.id) === Number(updated.id) ? updated : d))
      );
      window.dispatchEvent(new Event('designations-updated'));
      setNotice(`"${updated.title}" marked ${nextStatus}.`);
    } catch (err) {
      setPageError(err.message || 'Failed to update designation status.');
    } finally {
      setTogglingId(null);
    }
  }

  async function confirmDelete() {
    if (!deletingItem) return;
    setDeleteLoading(true);
    setDeleteError('');
    try {
      await deleteDesignation(deletingItem.id);
      setDesignations((prev) =>
        prev.filter((d) => Number(d.id) !== Number(deletingItem.id))
      );
      window.dispatchEvent(new Event('designations-updated'));
      setNotice(`Designation "${deletingItem.title}" deleted.`);
      setDeletingItem(null);
    } catch (err) {
      setDeleteError(err.message || 'Failed to delete designation.');
    } finally {
      setDeleteLoading(false);
    }
  }

  function toggleStatCard(key) {
    const next = cardFilter === key ? null : key;
    setCardFilter(next);
    if (next === 'active' || next === 'inactive') {
      setStatusFilter(next);
    } else {
      setStatusFilter('all');
    }
  }

  const statCards = [
    {
      key: 'total',
      label: 'Total Designations',
      value: counts.total,
      accentClass: '',
      accent: '#4f46e5',
      bg: '#f5f3ff',
      border: '#c7d2fe',
      ariaLabel: `Total Designations: ${counts.total}. Click to view all designations.`,
      title: `Click to view all ${counts.total} designations`,
    },
    {
      key: 'active',
      label: 'Active Designations',
      value: counts.active,
      accentClass: 'stat-accent-green',
      accent: '#059669',
      bg: '#ecfdf5',
      border: '#a7f3d0',
      ariaLabel: `Active Designations: ${counts.active}. Click to filter active designations.`,
      title: `Click to filter active designations (${counts.active})`,
    },
    {
      key: 'inactive',
      label: 'Inactive Designations',
      value: counts.inactive,
      accentClass: 'stat-accent-amber',
      accent: '#d97706',
      bg: '#fffbeb',
      border: '#fde68a',
      ariaLabel: `Inactive Designations: ${counts.inactive}. Click to filter inactive designations.`,
      title: `Click to filter inactive designations (${counts.inactive})`,
    },
  ];

  const hasActiveFilters =
    Boolean(search) ||
    deptFilter !== 'all' ||
    statusFilter !== 'all' ||
    Boolean(cardFilter);

  return (
    <div className="masters-panel">
      {/* Header */}
      <div className="masters-header">
        <div>
          <h1 className="masters-title">Designation Master</h1>
        </div>
        <button
          type="button"
          className="masters-primary-btn"
          onClick={openAddModal}
        >
          + Add Designation
        </button>
      </div>

      {/* Accessible Stat Cards */}
      <div
        className="masters-stat-grid"
        role="region"
        aria-label="Designation statistics overview"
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
            placeholder="Search designation name, code, department, or description..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search designations"
          />
        </div>

        <div className="masters-filters-wrap">
          <select
            className="masters-filter-select select-department-filter"
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            aria-label="Filter by department"
          >
            <option value="all">All Departments</option>
            {departmentOptions.map((dept) => (
              <option key={dept} value={dept}>
                {dept}
              </option>
            ))}
          </select>

          <select
            className="masters-filter-select select-status-filter"
            value={statusFilter}
            onChange={(e) => {
              const val = e.target.value;
              setStatusFilter(val);
              setCardFilter(val === 'active' || val === 'inactive' ? val : null);
            }}
            aria-label="Filter by status"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active Only</option>
            <option value="inactive">Inactive Only</option>
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              className="masters-clear-filters-btn"
              onClick={() => {
                setSearch('');
                setDeptFilter('all');
                setStatusFilter('all');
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
          {filteredDesignations.length === 0 ? (
            <span>Showing <strong>0</strong> designations</span>
          ) : (
            <span>
              Showing{' '}
              <strong>
                {startIndex + 1}–{Math.min(startIndex + paginatedDesignations.length, filteredDesignations.length)}
              </strong>{' '}
              of <strong>{filteredDesignations.length}</strong>{' '}
              {filteredDesignations.length === 1 ? 'designation' : 'designations'}
            </span>
          )}
        </div>

        <label className="masters-pagesize-label">
          <span>Shows:</span>
          <select
            className="masters-filter-select masters-pagesize-select"
            value={pageSize}
            onChange={(e) => setPageSize(Number(e.target.value))}
            aria-label="Designations shown per page"
          >
            <option value={10}>10</option>
            <option value={25}>25</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </select>
        </label>
      </div>

      {/* Designation Table Card */}
      <div className="masters-table-card">
        {cardFilter && DESIGNATION_STAT_CONFIG[cardFilter] && (
          <div
            className="masters-stat-filter-header"
            style={{
              borderLeft: `4px solid ${DESIGNATION_STAT_CONFIG[cardFilter].color}`,
            }}
          >
            <div className="masters-stat-filter-header-left">
              <div className="masters-stat-filter-title-row">
                <span className="masters-stat-filter-title">
                  {DESIGNATION_STAT_CONFIG[cardFilter].title}
                </span>
                <span
                  className="masters-stat-filter-pill"
                  style={{
                    background: DESIGNATION_STAT_CONFIG[cardFilter].pillBg,
                    color: DESIGNATION_STAT_CONFIG[cardFilter].pillColor,
                    border: `1px solid ${DESIGNATION_STAT_CONFIG[cardFilter].pillBorder}`,
                  }}
                >
                  {filteredDesignations.length}{' '}
                  {filteredDesignations.length === 1 ? 'designation' : 'designations'}
                </span>
              </div>
              <span className="masters-stat-filter-sub">
                {DESIGNATION_STAT_CONFIG[cardFilter].description}
              </span>
            </div>
          </div>
        )}

        {loading ? (
          <div className="masters-empty-state">Loading designations...</div>
        ) : paginatedDesignations.length === 0 ? (
          <div className="masters-empty-state">
            {designations.length === 0
              ? 'No designations configured yet. Click "+ Add Designation" to create your first one.'
              : 'No designations match the current search or filter.'}
          </div>
        ) : (
          <div className="masters-table-scroll">
            <table className="masters-table">
              <thead>
                <tr>
                  <th style={{ width: 56 }}>#</th>
                  <th style={{ minWidth: 200 }}>Designation Name</th>
                  <th style={{ width: 95 }}>Code</th>
                  <th style={{ minWidth: 150 }}>Department</th>
                  <th>Description</th>
                  <th style={{ width: 115 }}>Status</th>
                  <th style={{ width: 110, textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedDesignations.map((item, idx) => {
                  const isActive = item.status !== 'inactive';
                  return (
                    <tr key={item.id}>
                      <td className="masters-col-num">{startIndex + idx + 1}</td>
                      <td>
                        <div className="masters-name-cell">{item.title}</div>
                      </td>
                      <td>
                        <span className="masters-pill is-info">
                          {item.code || '—'}
                        </span>
                      </td>
                      <td>
                        <span className="masters-pill is-neutral">
                          {item.department || 'Support'}
                        </span>
                      </td>
                      <td>
                        <div className="masters-desc-cell">
                          {item.description || <span className="masters-muted">—</span>}
                        </div>
                      </td>
                      <td>
                        <select
                          className={`masters-status-badge-select status-${
                            isActive ? 'active' : 'inactive'
                          }`}
                          value={isActive ? 'active' : 'inactive'}
                          disabled={togglingId === item.id}
                          onChange={(e) => handleStatusChange(item, e.target.value)}
                          aria-label={`Change status for ${item.title}`}
                          title="Change designation status"
                        >
                          <option value="active">Active</option>
                          <option value="inactive">Inactive</option>
                        </select>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div className="masters-row-actions">
                          <button
                            type="button"
                            className="masters-icon-btn edit-btn"
                            onClick={() => openEditModal(item)}
                            title={`Edit ${item.title}`}
                            aria-label={`Edit ${item.title}`}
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
                            title={`Delete ${item.title}`}
                            aria-label={`Delete ${item.title}`}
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
        {!loading && filteredDesignations.length > 0 && (
          <div className="masters-pagination">
            <span className="masters-pagination-info">
              Showing {startIndex + 1}–{Math.min(startIndex + pageSize, filteredDesignations.length)} of{' '}
              {filteredDesignations.length} designations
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

      {/* Add / Edit Designation Modal */}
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
            aria-labelledby="designation-modal-title"
          >
            <div className="masters-modal-header">
              <h2 id="designation-modal-title">
                {editingItem ? 'Edit Designation' : 'Add Designation'}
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
              <div className="masters-form-group">
                <div className="masters-label-row">
                  <label htmlFor="desig-master-title">Designation Name *</label>
                  <span className="masters-char-count">{form.title.length}/100</span>
                </div>
                <input
                  id="desig-master-title"
                  type="text"
                  maxLength={100}
                  className={fieldErrors.title ? 'ri-input-invalid' : ''}
                  aria-invalid={Boolean(fieldErrors.title)}
                  placeholder="e.g. Support Engineer, Operations Lead..."
                  value={form.title}
                  onChange={(e) => {
                    setForm((prev) => ({ ...prev, title: e.target.value.slice(0, 100) }));
                    if (fieldErrors.title) setFieldErrors((prev) => ({ ...prev, title: '' }));
                    if (modalError) setModalError('');
                  }}
                  autoFocus
                  required
                />
                {fieldErrors.title && (
                  <span className="ri-field-error">{fieldErrors.title}</span>
                )}
              </div>

              <div className="masters-form-row">
                <div className="masters-form-group">
                  <label htmlFor="desig-master-dept">Department</label>
                  <input
                    id="desig-master-dept"
                    type="text"
                    maxLength={60}
                    list="desig-department-suggestions"
                    className={fieldErrors.department ? 'ri-input-invalid' : ''}
                    placeholder="e.g. Support, Operations..."
                    value={form.department}
                    onChange={(e) => {
                      setForm((prev) => ({
                        ...prev,
                        department: e.target.value.slice(0, 60),
                      }));
                      if (fieldErrors.department) {
                        setFieldErrors((prev) => ({ ...prev, department: '' }));
                      }
                    }}
                  />
                  <datalist id="desig-department-suggestions">
                    {modalDepartmentSuggestions.map((dept) => (
                      <option key={dept} value={dept} />
                    ))}
                  </datalist>
                  {fieldErrors.department && (
                    <span className="ri-field-error">{fieldErrors.department}</span>
                  )}
                </div>

                <div className="masters-form-group">
                  <label htmlFor="desig-master-code">Short Code</label>
                  <input
                    id="desig-master-code"
                    type="text"
                    maxLength={20}
                    className={fieldErrors.code ? 'ri-input-invalid' : ''}
                    placeholder="Auto from initials if blank"
                    value={form.code}
                    onChange={(e) => {
                      setForm((prev) => ({
                        ...prev,
                        code: e.target.value
                          .toUpperCase()
                          .replace(/[^A-Z0-9_-]/g, '')
                          .slice(0, 20),
                      }));
                      if (fieldErrors.code) {
                        setFieldErrors((prev) => ({ ...prev, code: '' }));
                      }
                    }}
                  />
                  {fieldErrors.code && (
                    <span className="ri-field-error">{fieldErrors.code}</span>
                  )}
                </div>
              </div>

              <div className="masters-form-group">
                <label htmlFor="desig-master-status">Status</label>
                <select
                  id="desig-master-status"
                  value={form.status}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, status: e.target.value }))
                  }
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>

              <div className="masters-form-group">
                <div className="masters-label-row">
                  <label htmlFor="desig-master-desc">Description</label>
                  <span className="masters-char-count">{form.description.length}/255</span>
                </div>
                <textarea
                  id="desig-master-desc"
                  rows={2}
                  maxLength={255}
                  className={fieldErrors.description ? 'ri-input-invalid' : ''}
                  aria-invalid={Boolean(fieldErrors.description)}
                  placeholder="Optional short summary of role responsibilities..."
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
                    : 'Add Designation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Two-Step Delete Confirmation */}
      <DeleteConfirmDialog
        open={Boolean(deletingItem)}
        titleId="delete-designation-title"
        title="Delete Designation?"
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
            <strong style={{ color: '#0f172a' }}>{deletingItem.title}</strong> from
            Designation Master? Existing employees keeping this title will remain unchanged.
          </p>
        )}
      </DeleteConfirmDialog>
    </div>
  );
}
