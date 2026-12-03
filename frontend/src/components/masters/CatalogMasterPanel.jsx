import { useEffect, useMemo, useState } from 'react';
import {
  servicesMasterApi,
  featuresMasterApi,
} from '../../api/catalogMasterApi.js';
import {
  validateCatalogMasterForm,
  firstErrorMessage,
} from '../../utils/formValidation.js';
import { handleFormEnterKeyDown } from '../../utils/formNavigation.js';
import DeleteConfirmDialog from '../DeleteConfirmDialog.jsx';

const CATALOG_CONFIG = {
  services: {
    kind: 'services',
    pageTitle: 'Services Master',
    singular: 'Service',
    plural: 'Services',
    singularLower: 'service',
    pluralLower: 'services',
    namePlaceholder: 'e.g. Recharge, Broadband, Insurance, UPI...',
    descPlaceholder: 'Optional short note about this subscribed service...',
    emptyHint: 'Existing clients keeping this service will remain unchanged.',
    api: servicesMasterApi,
    eventName: 'services-updated',
  },
  features: {
    kind: 'features',
    pageTitle: 'Features Master',
    singular: 'Feature',
    plural: 'Features',
    singularLower: 'feature',
    pluralLower: 'features',
    namePlaceholder: 'e.g. WhatsApp, Email, Webhook, IVR...',
    descPlaceholder: 'Optional short note explaining this feature capability...',
    emptyHint: 'Existing clients keeping this feature will remain unchanged.',
    api: featuresMasterApi,
    eventName: 'features-updated',
  },
};

const EMPTY_FORM = {
  name: '',
  description: '',
  status: 'active',
};

function buildStatConfig(cfg) {
  return {
    total: {
      key: 'total',
      title: `All ${cfg.plural}`,
      description: `Showing every ${cfg.singularLower} in the ${cfg.pluralLower} catalog.`,
      color: '#4f46e5',
      pillBg: '#eef2ff',
      pillColor: '#4338ca',
      pillBorder: '#c7d2fe',
    },
    active: {
      key: 'active',
      title: `Active ${cfg.plural}`,
      description: `${cfg.plural} currently available in Client profiles and filters.`,
      color: '#059669',
      pillBg: '#ecfdf5',
      pillColor: '#047857',
      pillBorder: '#a7f3d0',
    },
    inactive: {
      key: 'inactive',
      title: `Inactive ${cfg.plural}`,
      description: `Hidden ${cfg.pluralLower} excluded from new Client selections.`,
      color: '#d97706',
      pillBg: '#fffbeb',
      pillColor: '#b45309',
      pillBorder: '#fde68a',
    },
  };
}

export default function CatalogMasterPanel({ kind = 'services' }) {
  const cfg = CATALOG_CONFIG[kind] || CATALOG_CONFIG.services;
  const statConfig = useMemo(() => buildStatConfig(cfg), [cfg]);

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [notice, setNotice] = useState('');

  // Search, filter & pagination ("Shows" 10/25/50/100)
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [cardFilter, setCardFilter] = useState(null);
  const [pageSize, setPageSize] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);

  // Add / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [modalError, setModalError] = useState('');
  const [saving, setSaving] = useState(false);

  // Status toggle loading state
  const [togglingId, setTogglingId] = useState(null);

  // Delete confirmation modal
  const [deletingItem, setDeletingItem] = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  async function loadItems() {
    setLoading(true);
    setPageError('');
    try {
      const list = await cfg.api.getAdmin();
      setItems(list);
    } catch (err) {
      setPageError(err.message || `Failed to load ${cfg.pluralLower} master list.`);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadItems();
  }, [cfg.kind]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 3000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, statusFilter, cardFilter, pageSize]);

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
    const active = items.filter((item) => item.status !== 'inactive').length;
    return {
      total: items.length,
      active,
      inactive: items.length - active,
    };
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      const matchesStatus = statusFilter === 'all' || item.status === statusFilter;
      const matchesSearch =
        !q ||
        item.name.toLowerCase().includes(q) ||
        String(item.description || '').toLowerCase().includes(q);
      return matchesStatus && matchesSearch;
    });
  }, [items, search, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const paginatedItems = filteredItems.slice(startIndex, startIndex + pageSize);

  function openAddModal() {
    setEditingItem(null);
    setForm(EMPTY_FORM);
    setFieldErrors({});
    setModalError('');
    setModalOpen(true);
  }

  function openEditModal(item) {
    setEditingItem(item);
    setForm({
      name: item.name || '',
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
    const errs = validateCatalogMasterForm(form, cfg.singular);
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      setModalError(firstErrorMessage(errs));
      return;
    }

    setFieldErrors({});
    setModalError('');
    setSaving(true);

    const payload = {
      name: form.name.trim(),
      description: form.description.trim(),
      status: form.status === 'inactive' ? 'inactive' : 'active',
    };

    try {
      if (editingItem) {
        const updated = await cfg.api.update(editingItem.id, payload);
        setItems((prev) =>
          prev.map((row) => (Number(row.id) === Number(updated.id) ? updated : row))
        );
        setNotice(`${cfg.singular} "${updated.name}" updated.`);
      } else {
        const created = await cfg.api.create(payload);
        setItems((prev) => [...prev, created]);
        setNotice(`${cfg.singular} "${created.name}" added.`);
      }
      window.dispatchEvent(new Event(cfg.eventName));
      setModalOpen(false);
    } catch (err) {
      if (err.fieldErrors) setFieldErrors(err.fieldErrors);
      setModalError(err.message || `Failed to save ${cfg.singularLower}.`);
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusChange(item, nextStatus) {
    if (togglingId || !nextStatus || item.status === nextStatus) return;
    setTogglingId(item.id);
    setPageError('');
    try {
      const updated = await cfg.api.toggleStatus(item.id, nextStatus);
      setItems((prev) =>
        prev.map((row) => (Number(row.id) === Number(updated.id) ? updated : row))
      );
      window.dispatchEvent(new Event(cfg.eventName));
      setNotice(`"${updated.name}" marked ${nextStatus}.`);
    } catch (err) {
      setPageError(err.message || `Failed to update ${cfg.singularLower} status.`);
    } finally {
      setTogglingId(null);
    }
  }

  async function confirmDelete() {
    if (!deletingItem) return;
    setDeleteLoading(true);
    setDeleteError('');
    try {
      await cfg.api.remove(deletingItem.id);
      setItems((prev) =>
        prev.filter((row) => Number(row.id) !== Number(deletingItem.id))
      );
      window.dispatchEvent(new Event(cfg.eventName));
      setNotice(`${cfg.singular} "${deletingItem.name}" deleted.`);
      setDeletingItem(null);
    } catch (err) {
      setDeleteError(err.message || `Failed to delete ${cfg.singularLower}.`);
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
      label: `Total ${cfg.plural}`,
      value: counts.total,
      accentClass: '',
      accent: '#4f46e5',
      bg: '#f5f3ff',
      border: '#c7d2fe',
      ariaLabel: `Total ${cfg.plural}: ${counts.total}. Click to view all ${cfg.pluralLower}.`,
      title: `Click to view all ${counts.total} ${cfg.pluralLower}`,
    },
    {
      key: 'active',
      label: `Active ${cfg.plural}`,
      value: counts.active,
      accentClass: 'stat-accent-green',
      accent: '#059669',
      bg: '#ecfdf5',
      border: '#a7f3d0',
      ariaLabel: `Active ${cfg.plural}: ${counts.active}. Click to filter active ${cfg.pluralLower}.`,
      title: `Click to filter active ${cfg.pluralLower} (${counts.active})`,
    },
    {
      key: 'inactive',
      label: `Inactive ${cfg.plural}`,
      value: counts.inactive,
      accentClass: 'stat-accent-amber',
      accent: '#d97706',
      bg: '#fffbeb',
      border: '#fde68a',
      ariaLabel: `Inactive ${cfg.plural}: ${counts.inactive}. Click to filter inactive ${cfg.pluralLower}.`,
      title: `Click to filter inactive ${cfg.pluralLower} (${counts.inactive})`,
    },
  ];

  const hasActiveFilters =
    Boolean(search) || statusFilter !== 'all' || Boolean(cardFilter);

  return (
    <div className="masters-panel">
      {/* Header */}
      <div className="masters-header">
        <div>
          <h1 className="masters-title">{cfg.pageTitle}</h1>
        </div>
        <button
          type="button"
          className="masters-primary-btn"
          onClick={openAddModal}
        >
          + Add {cfg.singular}
        </button>
      </div>

      {/* Accessible Stat Cards */}
      <div
        className="masters-stat-grid"
        role="region"
        aria-label={`${cfg.singular} statistics overview`}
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
            placeholder={`Search ${cfg.singularLower} name or description...`}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label={`Search ${cfg.pluralLower}`}
          />
        </div>

        <div className="masters-filters-wrap">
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
          {filteredItems.length === 0 ? (
            <span>Showing <strong>0</strong> {cfg.pluralLower}</span>
          ) : (
            <span>
              Showing{' '}
              <strong>
                {startIndex + 1}–{Math.min(startIndex + paginatedItems.length, filteredItems.length)}
              </strong>{' '}
              of <strong>{filteredItems.length}</strong>{' '}
              {filteredItems.length === 1 ? cfg.singularLower : cfg.pluralLower}
            </span>
          )}
        </div>

        <label className="masters-pagesize-label">
          <span>Shows:</span>
          <select
            className="masters-filter-select masters-pagesize-select"
            value={pageSize}
            onChange={(e) => setPageSize(Number(e.target.value))}
            aria-label={`${cfg.plural} shown per page`}
          >
            <option value={10}>10</option>
            <option value={25}>25</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </select>
        </label>
      </div>

      {/* Table Card */}
      <div className="masters-table-card">
        {cardFilter && statConfig[cardFilter] && (
          <div
            className="masters-stat-filter-header"
            style={{
              borderLeft: `4px solid ${statConfig[cardFilter].color}`,
            }}
          >
            <div className="masters-stat-filter-header-left">
              <div className="masters-stat-filter-title-row">
                <span className="masters-stat-filter-title">
                  {statConfig[cardFilter].title}
                </span>
                <span
                  className="masters-stat-filter-pill"
                  style={{
                    background: statConfig[cardFilter].pillBg,
                    color: statConfig[cardFilter].pillColor,
                    border: `1px solid ${statConfig[cardFilter].pillBorder}`,
                  }}
                >
                  {filteredItems.length}{' '}
                  {filteredItems.length === 1 ? cfg.singularLower : cfg.pluralLower}
                </span>
              </div>
              <span className="masters-stat-filter-sub">
                {statConfig[cardFilter].description}
              </span>
            </div>
          </div>
        )}

        {loading ? (
          <div className="masters-empty-state">Loading {cfg.pluralLower}...</div>
        ) : paginatedItems.length === 0 ? (
          <div className="masters-empty-state">
            {items.length === 0
              ? `No ${cfg.pluralLower} configured yet. Click "+ Add ${cfg.singular}" to create your first one.`
              : `No ${cfg.pluralLower} match the current search or filter.`}
          </div>
        ) : (
          <div className="masters-table-scroll">
            <table className="masters-table">
              <thead>
                <tr>
                  <th style={{ width: 56 }}>#</th>
                  <th style={{ minWidth: 200 }}>{cfg.singular} Name</th>
                  <th>Description</th>
                  <th style={{ width: 115 }}>Status</th>
                  <th style={{ width: 110, textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedItems.map((item, idx) => {
                  const isActive = item.status !== 'inactive';
                  return (
                    <tr key={item.id}>
                      <td className="masters-col-num">{startIndex + idx + 1}</td>
                      <td>
                        <div className="masters-name-cell">{item.name}</div>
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
                          aria-label={`Change status for ${item.name}`}
                          title={`Change ${cfg.singularLower} status`}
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
                            title={`Edit ${item.name}`}
                            aria-label={`Edit ${item.name}`}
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
                            title={`Delete ${item.name}`}
                            aria-label={`Delete ${item.name}`}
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
        {!loading && filteredItems.length > 0 && (
          <div className="masters-pagination">
            <span className="masters-pagination-info">
              Showing {startIndex + 1}–{Math.min(startIndex + pageSize, filteredItems.length)} of{' '}
              {filteredItems.length} {cfg.pluralLower}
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

      {/* Add / Edit Modal */}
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
            aria-labelledby={`catalog-modal-title-${cfg.kind}`}
          >
            <div className="masters-modal-header">
              <h2 id={`catalog-modal-title-${cfg.kind}`}>
                {editingItem ? `Edit ${cfg.singular}` : `Add ${cfg.singular}`}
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
                  <label htmlFor={`catalog-master-name-${cfg.kind}`}>
                    {cfg.singular} Name *
                  </label>
                  <span className="masters-char-count">{form.name.length}/75</span>
                </div>
                <input
                  id={`catalog-master-name-${cfg.kind}`}
                  type="text"
                  maxLength={75}
                  className={fieldErrors.name ? 'ri-input-invalid' : ''}
                  aria-invalid={Boolean(fieldErrors.name)}
                  placeholder={cfg.namePlaceholder}
                  value={form.name}
                  onChange={(e) => {
                    setForm((prev) => ({ ...prev, name: e.target.value.slice(0, 75) }));
                    if (fieldErrors.name) setFieldErrors((prev) => ({ ...prev, name: '' }));
                    if (modalError) setModalError('');
                  }}
                  autoFocus
                  required
                />
                {fieldErrors.name && (
                  <span className="ri-field-error">{fieldErrors.name}</span>
                )}
              </div>

              <div className="masters-form-group">
                <label htmlFor={`catalog-master-status-${cfg.kind}`}>Status</label>
                <select
                  id={`catalog-master-status-${cfg.kind}`}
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
                  <label htmlFor={`catalog-master-desc-${cfg.kind}`}>Description</label>
                  <span className="masters-char-count">{form.description.length}/255</span>
                </div>
                <textarea
                  id={`catalog-master-desc-${cfg.kind}`}
                  rows={2}
                  maxLength={255}
                  className={fieldErrors.description ? 'ri-input-invalid' : ''}
                  aria-invalid={Boolean(fieldErrors.description)}
                  placeholder={cfg.descPlaceholder}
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
                    : `Add ${cfg.singular}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Two-Step Delete Confirmation */}
      <DeleteConfirmDialog
        open={Boolean(deletingItem)}
        titleId={`delete-catalog-title-${cfg.kind}`}
        title={`Delete ${cfg.singular}?`}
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
            <strong style={{ color: '#0f172a' }}>{deletingItem.name}</strong> from{' '}
            {cfg.pageTitle}? {cfg.emptyHint}
          </p>
        )}
      </DeleteConfirmDialog>
    </div>
  );
}
