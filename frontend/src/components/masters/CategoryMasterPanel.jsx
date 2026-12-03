import { useEffect, useMemo, useState } from 'react';
import {
  getAdminCategories,
  createCategory,
  updateCategory,
  toggleCategoryStatus,
  deleteCategory,
} from '../../api/categoryApi.js';
import {
  validateCategoryMasterForm,
  firstErrorMessage,
} from '../../utils/formValidation.js';
import { handleFormEnterKeyDown } from '../../utils/formNavigation.js';
import DeleteConfirmDialog from '../DeleteConfirmDialog.jsx';

const PROVIDER_TYPE_LABELS = {
  '': 'None',
  mobile: 'Mobile Operator',
  dth: 'DTH Service Provider',
  payment: 'Payment Gateway / App',
  electricity: 'Electricity Board / Provider',
};

const EMPTY_CATEGORY_FORM = {
  name: '',
  description: '',
  isTransaction: false,
  providerType: '',
  status: 'active',
};

const CATEGORY_STAT_CONFIG = {
  total: {
    key: 'total',
    title: 'All Categories',
    color: '#4f46e5',
    pillBg: '#eef2ff',
    pillColor: '#4338ca',
    pillBorder: '#c7d2fe',
  },
  active: {
    key: 'active',
    title: 'Active Categories',
    color: '#059669',
    pillBg: '#ecfdf5',
    pillColor: '#047857',
    pillBorder: '#a7f3d0',
  },
  inactive: {
    key: 'inactive',
    title: 'Inactive Categories',
    color: '#d97706',
    pillBg: '#fffbeb',
    pillColor: '#b45309',
    pillBorder: '#fde68a',
  },
};

export default function CategoryMasterPanel() {
  const [categories, setCategories] = useState([]);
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
  const [form, setForm] = useState(EMPTY_CATEGORY_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [modalError, setModalError] = useState('');
  const [saving, setSaving] = useState(false);

  // Status toggle loading state
  const [togglingId, setTogglingId] = useState(null);

  // Delete confirmation modal state
  const [deletingItem, setDeletingItem] = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  async function loadCategories() {
    setLoading(true);
    setPageError('');
    try {
      const list = await getAdminCategories();
      setCategories(list);
    } catch (err) {
      setPageError(err.message || 'Failed to load category master list.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadCategories();
  }, []);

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
    const active = categories.filter((c) => c.status !== 'inactive').length;
    return {
      total: categories.length,
      active,
      inactive: categories.length - active,
    };
  }, [categories]);

  const filteredCategories = useMemo(() => {
    const q = search.trim().toLowerCase();
    return categories.filter((item) => {
      const matchesStatus =
        statusFilter === 'all' || item.status === statusFilter;
      const matchesSearch =
        !q ||
        item.name.toLowerCase().includes(q) ||
        String(item.description || '').toLowerCase().includes(q) ||
        String(PROVIDER_TYPE_LABELS[item.providerType || ''] || '')
          .toLowerCase()
          .includes(q);
      return matchesStatus && matchesSearch;
    });
  }, [categories, search, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredCategories.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const paginatedCategories = filteredCategories.slice(
    startIndex,
    startIndex + pageSize
  );

  function openAddModal() {
    setEditingItem(null);
    setForm(EMPTY_CATEGORY_FORM);
    setFieldErrors({});
    setModalError('');
    setModalOpen(true);
  }

  function openEditModal(item) {
    setEditingItem(item);
    setForm({
      name: item.name || '',
      description: item.description || '',
      isTransaction: Boolean(item.isTransaction),
      providerType: item.providerType || '',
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
    const errs = validateCategoryMasterForm(form);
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
      isTransaction: Boolean(form.isTransaction),
      providerType: form.providerType || '',
      status: form.status === 'inactive' ? 'inactive' : 'active',
    };

    try {
      if (editingItem) {
        const updated = await updateCategory(editingItem.id, payload);
        setCategories((prev) =>
          prev.map((c) => (Number(c.id) === Number(updated.id) ? updated : c))
        );
        setNotice(`Category "${updated.name}" updated.`);
      } else {
        const created = await createCategory(payload);
        setCategories((prev) => [...prev, created]);
        setNotice(`Category "${created.name}" added.`);
      }
      window.dispatchEvent(new Event('categories-updated'));
      setModalOpen(false);
    } catch (err) {
      if (err.fieldErrors) setFieldErrors(err.fieldErrors);
      setModalError(err.message || 'Failed to save category.');
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusChange(item, nextStatus) {
    if (togglingId || !nextStatus || item.status === nextStatus) return;
    setTogglingId(item.id);
    setPageError('');
    try {
      const updated = await toggleCategoryStatus(item.id, nextStatus);
      setCategories((prev) =>
        prev.map((c) => (Number(c.id) === Number(updated.id) ? updated : c))
      );
      window.dispatchEvent(new Event('categories-updated'));
      setNotice(`"${updated.name}" marked ${nextStatus}.`);
    } catch (err) {
      setPageError(err.message || 'Failed to update category status.');
    } finally {
      setTogglingId(null);
    }
  }

  async function confirmDelete() {
    if (!deletingItem) return;
    setDeleteLoading(true);
    setDeleteError('');
    try {
      await deleteCategory(deletingItem.id);
      setCategories((prev) =>
        prev.filter((c) => Number(c.id) !== Number(deletingItem.id))
      );
      window.dispatchEvent(new Event('categories-updated'));
      setNotice(`Category "${deletingItem.name}" deleted.`);
      setDeletingItem(null);
    } catch (err) {
      setDeleteError(err.message || 'Failed to delete category.');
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
      label: 'Total Categories',
      value: counts.total,
      accentClass: '',
      accent: '#4f46e5',
      bg: '#f5f3ff',
      border: '#c7d2fe',
      ariaLabel: `Total Categories: ${counts.total}. Click to filter list.`,
      title: `Click to view all ${counts.total} categories as a list`,
    },
    {
      key: 'active',
      label: 'Active Categories',
      value: counts.active,
      accentClass: 'stat-accent-green',
      accent: '#059669',
      bg: '#ecfdf5',
      border: '#a7f3d0',
      ariaLabel: `Active Categories: ${counts.active}. Click to filter active categories.`,
      title: `Click to filter active categories (${counts.active})`,
    },
    {
      key: 'inactive',
      label: 'Inactive Categories',
      value: counts.inactive,
      accentClass: 'stat-accent-amber',
      accent: '#d97706',
      bg: '#fffbeb',
      border: '#fde68a',
      ariaLabel: `Inactive Categories: ${counts.inactive}. Click to filter inactive categories.`,
      title: `Click to filter inactive categories (${counts.inactive})`,
    },
  ];

  return (
    <div className="masters-panel">
      {/* Header */}
      <div className="masters-header">
        <div>
          <h1 className="masters-title">Category Master</h1>
        </div>
        <button
          type="button"
          className="masters-primary-btn"
          onClick={openAddModal}
        >
          + Add Category
        </button>
      </div>

      {/* ── Overview Statistics Cards (Accessible & Filterable, matching Client page) ── */}
      <div
        className="masters-stat-grid"
        role="region"
        aria-label="Category statistics overview"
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

      {/* ── Filter & Search Toolbar (Matched to Client Management) ── */}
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
            placeholder="Search category name, provider, or description..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search categories"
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

          {(search || statusFilter !== 'all' || cardFilter) && (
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

      {/* ── Rows / Shows Filter Bar (Just Below Search Nav) ── */}
      <div className="masters-rows-bar">
        <div className="masters-rows-summary">
          {filteredCategories.length === 0 ? (
            <span>Showing <strong>0</strong> categories</span>
          ) : (
            <span>
              Showing{' '}
              <strong>
                {startIndex + 1}–{Math.min(startIndex + paginatedCategories.length, filteredCategories.length)}
              </strong>{' '}
              of <strong>{filteredCategories.length}</strong>{' '}
              {filteredCategories.length === 1 ? 'category' : 'categories'}
            </span>
          )}
        </div>

        <label className="masters-pagesize-label">
          <span>Shows:</span>
          <select
            className="masters-filter-select masters-pagesize-select"
            value={pageSize}
            onChange={(e) => setPageSize(Number(e.target.value))}
            aria-label="Categories shown per page"
          >
            <option value={10}>10</option>
            <option value={25}>25</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </select>
        </label>
      </div>

      {/* Category Table */}
      <div className="masters-table-card">
        {cardFilter && CATEGORY_STAT_CONFIG[cardFilter] && (
          <div
            className="masters-stat-filter-header"
            style={{
              borderLeft: `4px solid ${CATEGORY_STAT_CONFIG[cardFilter].color}`,
            }}
          >
            <div className="masters-stat-filter-header-left">
              <div className="masters-stat-filter-title-row">
                <span className="masters-stat-filter-title">
                  {CATEGORY_STAT_CONFIG[cardFilter].title}
                </span>
                <span
                  className="masters-stat-filter-pill"
                  style={{
                    background: CATEGORY_STAT_CONFIG[cardFilter].pillBg,
                    color: CATEGORY_STAT_CONFIG[cardFilter].pillColor,
                    border: `1px solid ${CATEGORY_STAT_CONFIG[cardFilter].pillBorder}`,
                  }}
                >
                  {filteredCategories.length}{' '}
                  {filteredCategories.length === 1 ? 'category' : 'categories'}
                </span>
              </div>
              <span className="masters-stat-filter-sub">
                {CATEGORY_STAT_CONFIG[cardFilter].description}
              </span>
            </div>
          </div>
        )}
        {loading ? (
          <div className="masters-empty-state">Loading categories...</div>
        ) : paginatedCategories.length === 0 ? (
          <div className="masters-empty-state">
            {categories.length === 0
              ? 'No categories found yet. Click "+ Add Category" to create your first one.'
              : 'No categories match the current search or filter.'}
          </div>
        ) : (
          <div className="masters-table-scroll">
            <table className="masters-table">
              <thead>
                <tr>
                  <th style={{ width: 56 }}>#</th>
                  <th style={{ minWidth: 180 }}>Category Name</th>
                  <th>Description</th>
                  <th style={{ minWidth: 130 }}>Txn Fields</th>
                  <th style={{ minWidth: 150 }}>Provider List</th>
                  <th style={{ width: 110 }}>Status</th>
                  <th style={{ width: 140, textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedCategories.map((item, idx) => {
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
                        <span
                          className={`masters-pill ${
                            item.isTransaction ? 'is-info' : 'is-neutral'
                          }`}
                        >
                          {item.isTransaction ? 'Required' : 'Optional'}
                        </span>
                      </td>
                      <td>
                        <span className="masters-provider-text">
                          {PROVIDER_TYPE_LABELS[item.providerType || ''] || 'None'}
                        </span>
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
                          title="Change category status"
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
        {!loading && filteredCategories.length > 0 && (
          <div className="masters-pagination">
            <span className="masters-pagination-info">
              Showing {startIndex + 1}–{Math.min(startIndex + pageSize, filteredCategories.length)} of{' '}
              {filteredCategories.length} categories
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

      {/* Add / Edit Category Modal */}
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
            aria-labelledby="category-modal-title"
          >
            <div className="masters-modal-header">
              <h2 id="category-modal-title">
                {editingItem ? 'Edit Category' : 'Add Category'}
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
                  <label htmlFor="cat-master-name">Category Name *</label>
                  <span className="masters-char-count">{form.name.length}/75</span>
                </div>
                <input
                  id="cat-master-name"
                  type="text"
                  maxLength={75}
                  className={fieldErrors.name ? 'ri-input-invalid' : ''}
                  aria-invalid={Boolean(fieldErrors.name)}
                  placeholder="e.g. Mobile Recharge, Broadband, KYC Update..."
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
                <div className="masters-label-row">
                  <label htmlFor="cat-master-desc">Description</label>
                  <span className="masters-char-count">{form.description.length}/255</span>
                </div>
                <textarea
                  id="cat-master-desc"
                  rows={2}
                  maxLength={255}
                  className={fieldErrors.description ? 'ri-input-invalid' : ''}
                  aria-invalid={Boolean(fieldErrors.description)}
                  placeholder="Optional short note describing when to pick this category..."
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

              <div className="masters-form-row">
                <div className="masters-form-group">
                  <label htmlFor="cat-master-provider">Linked Provider List</label>
                  <select
                    id="cat-master-provider"
                    value={form.providerType}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, providerType: e.target.value }))
                    }
                  >
                    <option value="">None</option>
                    <option value="mobile">Mobile Operator</option>
                    <option value="dth">DTH Service Provider</option>
                    <option value="payment">Payment Gateway / App</option>
                    <option value="electricity">Electricity Board / Provider</option>
                  </select>
                </div>

                <div className="masters-form-group">
                  <label htmlFor="cat-master-status">Status</label>
                  <select
                    id="cat-master-status"
                    value={form.status}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, status: e.target.value }))
                    }
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
              </div>

              <label className="masters-checkbox-row">
                <input
                  type="checkbox"
                  checked={form.isTransaction}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, isTransaction: e.target.checked }))
                  }
                />
                <span>Require Transaction Details (Txn ID / UTR &amp; Amount) on Raise Ticket</span>
              </label>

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
                    : 'Add Category'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Shared Two-Step Delete Confirmation */}
      <DeleteConfirmDialog
        open={Boolean(deletingItem)}
        titleId="delete-category-title"
        title="Delete Category?"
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
            <strong style={{ color: '#0f172a' }}>{deletingItem.name}</strong> from
            Category Master? Existing tickets using this label will remain intact.
          </p>
        )}
      </DeleteConfirmDialog>
    </div>
  );
}
