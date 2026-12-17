import { useEffect, useState, useRef, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { getToken } from '../auth/authApi.js';
import { API_BASE } from '../../config/api.js';
import ContactClientDialog from './ContactClientDialog.jsx';
import TicketLogsDialog from './TicketLogsDialog.jsx';
import TransferTicketDialog from './TransferTicketDialog.jsx';
import AskAdminDialog from './AskAdminDialog.jsx';
import AskEmployeeDialog from './AskEmployeeDialog.jsx';
import TicketCommentsPanel from './TicketCommentsPanel.jsx';
import DeleteConfirmDialog from '../../components/DeleteConfirmDialog.jsx';
import { validateTicketFields, firstErrorMessage } from '../../utils/formValidation.js';
import { handleFormEnterKeyDown } from '../../utils/formNavigation.js';
import { useMasterCategories } from '../masters/useMasterCategories.js';
import { useMasterStatuses } from '../masters/useMasterStatuses.js';
import '../../styles/TicketManagementPage.css';

const API = API_BASE;

export const INITIAL_FORM = {
  subject: '',
  userType: 'admin',
  client: '',
  clientMobile: '',
  clientEmail: '',
  customer: '',
  customerMobile: '',
  customerEmail: '',
  category: '',
  priority: '',
  description: '',
  assignedToId: '',
  status: '',
};

export function CreateTicketDialog({
  open,
  creating,
  ticketForm,
  createFieldErrors,
  formError,
  categories,
  onClose,
  onSubmit,
  onChangeField,
}) {
  if (!open) return null;

  return (
    <div
      className="ticket-dialog-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="ticket-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-ticket-title"
      >
        <div className="ticket-dialog-header">
          <div>
            <h2 id="create-ticket-title">Add Ticket</h2>
            <p>Enter the details of the support request.</p>
          </div>

          <button
            type="button"
            className="ticket-dialog-close"
            onClick={onClose}
            disabled={creating}
            aria-label="Close dialog"
          >
            ×
          </button>
        </div>

        {formError && (
          <div className="ticket-dialog-error" role="alert">
            {formError}
          </div>
        )}

        <form onSubmit={onSubmit} onKeyDown={handleFormEnterKeyDown} noValidate>
          <TicketFormFields
            idPrefix="create"
            values={ticketForm}
            onChange={onChangeField}
            errors={createFieldErrors}
            categories={categories}
          />

          <p className="ticket-form-hint">
            New tickets start unassigned. An administrator can assign them afterward.
          </p>

          <div className="ticket-dialog-actions">
            <button
              type="button"
              className="ticket-cancel-button"
              onClick={onClose}
              disabled={creating}
            >
              Cancel
            </button>

            <button
              type="submit"
              className="ticket-create-button"
              disabled={creating}
            >
              {creating ? 'Adding...' : 'Add Ticket'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

const PRIORITY_ORDER = {
  high: 1,
  medium: 2,
  low: 3,
};

const PRIORITY_COLORS = {
  high: '#dc2626',
  medium: '#334155',
  low: '#334155',
};

const PRIORITY_BACKGROUNDS = {
  high: '#ffffff',
  medium: '#ffffff',
  low: '#ffffff',
};

const STATUS_COLORS = {
  open: '#334155',
  'in-progress': '#334155',
  resolved: '#334155',
};

const STATUS_BACKGROUNDS = {
  open: '#ffffff',
  'in-progress': '#ffffff',
  resolved: '#ffffff',
};

const CATEGORY_COLORS = {
  recharge: '#334155',
  payment: '#334155',
  wallet: '#334155',
  technical: '#334155',
};

const CATEGORY_BACKGROUNDS = {
  recharge: '#ffffff',
  payment: '#ffffff',
  wallet: '#ffffff',
  technical: '#ffffff',
};

function getCategoryColor() {
  return '#334155';
}

function getCategoryBg() {
  return '#ffffff';
}
const DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});


/* -------------------------------------------------- */
/* Helpers                                            */
/* -------------------------------------------------- */

function authHeaders(extra = {}) {
  return {
    Authorization: `Bearer ${getToken()}`,
    ...extra,
  };
}

async function readResponse(response) {
  const text = await response.text();
  let data = {};

  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { message: text };
  }

  if (!response.ok) {
    throw new Error(
      data.error ||
        data.message ||
        `Request failed with status ${response.status}`
    );
  }

  return data;                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        
}

function getCurrentUserClaims() {
  try {
    const token = getToken();
    const payload = token?.split('.')[1];
    if (!payload) return {};

    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized.padEnd(
      Math.ceil(normalized.length / 4) * 4,
      '='
    );

    return JSON.parse(atob(padded));
  } catch {
    return {};
  }
}

// Used only to tailor controls; the backend enforces ticket permissions.
function getCurrentRole() {
  return getCurrentUserClaims().role || '';
}

function getCurrentUserId() {
  return getCurrentUserClaims().id ?? '';
}

function formatStatus(status) {
  if (!status) return 'Unknown';

  return status
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function capitalize(value) {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : 'Not set';
}

function formatDate(dateString) {
  if (!dateString) return '—';

  try {
    const date = new Date(dateString);
    if (isNaN(date.getTime())) return '—';

    return date.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return '—';
  }
}

function calculateResolutionTime(createdAt, resolvedAt) {
  if (!createdAt) return '< 1 min';
  const start = new Date(createdAt).getTime();
  const end = new Date(resolvedAt || new Date()).getTime();
  if (isNaN(start) || isNaN(end) || end <= start) return '< 1 min';

  const diffMs = end - start;
  const diffSecs = Math.floor(diffMs / 1000);
  const diffMins = Math.floor(diffSecs / 60);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffDays > 0) {
    const remHours = diffHours % 24;
    return remHours > 0 ? `${diffDays}d ${remHours}h` : `${diffDays}d`;
  }
  if (diffHours > 0) {
    const remMins = diffMins % 60;
    return remMins > 0 ? `${diffHours}h ${remMins}m` : `${diffHours}h`;
  }
  if (diffMins > 0) {
    return `${diffMins} min${diffMins > 1 ? 's' : ''}`;
  }
  return '< 1 min';
}

const NEW_TICKET_THRESHOLD_MS = 24 * 60 * 60 * 1000; // 24 hours

function isTicketNew(createdAt, status) {
  if (status === 'resolved') return false;
  if (!createdAt) return false;
  const createdTime = new Date(createdAt).getTime();
  if (isNaN(createdTime)) return false;
  const age = Date.now() - createdTime;
  return age >= 0 && age < NEW_TICKET_THRESHOLD_MS;
}

// Returns an error message, or '' when the form is valid.
export function validateTicket(ticket) {
  return firstErrorMessage(validateTicketFields(ticket));
}

// Builds the request body used by both create and edit.
export function buildPayload(ticket) {
  const clientName = (ticket.client || ticket.customer || '').trim();
  const mobile = (ticket.clientMobile || ticket.customerMobile || '').trim();
  const email = (ticket.clientEmail || ticket.customerEmail || ticket.email || '').trim();

  return {
    subject: (ticket.subject || '').trim(),
    userType: ticket.userType,
    client: clientName,
    customer: clientName,
    clientMobile: mobile,
    customerMobile: mobile,
    clientEmail: email,
    customerEmail: email,
    email: email,
    category: ticket.category,
    priority: ticket.priority,
    description: ticket.description.trim(),
    status: ticket.status,
    assignedToId:
      ticket.assignedToId && ticket.assignedToId !== 'unassigned'
        ? Number(ticket.assignedToId)
        : null,
  };
}

/* -------------------------------------------------- */
/* Small components                                   */
/* -------------------------------------------------- */

export function TicketIcon({ type }) {
  const common = {
    width: 18,
    height: 18,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
  };

  if (type === 'transfer') {
    return (
      <svg {...common} width={15} height={15}>
        <path d="M17 1l4 4-4 4" />
        <path d="M3 11V9a4 4 0 0 1 4-4h14" />
        <path d="M7 23l-4-4 4-4" />
        <path d="M21 13v2a4 4 0 0 1-4 4H3" />
      </svg>
    );
  }

  if (type === 'edit') {
    return (
      <svg {...common}>
        <path d="M12 20h9" />
        <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z" />
      </svg>
    );
  }

  if (type === 'view' || type === 'eye' || type === 'log' || type === 'history') {
    return (
      <svg {...common} width={15} height={15}>
        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    );
  }

  if (type === 'description') {
    return (
      <svg {...common} width={15} height={15}>
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
        <line x1="16" y1="13" x2="8" y2="13" />
        <line x1="16" y1="17" x2="8" y2="17" />
        <line x1="10" y1="9" x2="8" y2="9" />
      </svg>
    );
  }

  if (type === 'ask-admin' || type === 'help' || type === 'info' || type === 'i') {
    return (
      <svg {...common} width={14} height={14}>
        <circle cx="12" cy="12" r="10" />
        <line x1="12" y1="16" x2="12" y2="12" />
        <line x1="12" y1="8" x2="12.01" y2="8" strokeWidth={2.5} />
      </svg>
    );
  }

  return (
    <svg {...common}>
      <path d="M3 6h18" />
      <path d="M8 6V4h8v2" />
      <path d="M19 6l-1 14H6L5 6" />
      <path d="M10 11v5M14 11v5" />
    </svg>
  );
}

/**
 * Shared form fields used by BOTH the Create and Edit dialogs.
 *
 * `values`   - the form state (ticketForm or editingTicket)
 * `onChange` - (field, value) => void, updates that same state
 * `idPrefix` - keeps element ids unique per dialog ("create" / "edit")
 *
 * Both dialogs use the same component so their ticket fields stay consistent.
 */
export function TicketFormFields({
  values,
  onChange,
  idPrefix,
  errors = {},
  categories = null,
  fieldsOnly = false,
  isAdmin = false,
}) {
  const id = (name) => `${idPrefix}-ticket-${name}`;
  const isEditMode = idPrefix === 'edit' || idPrefix === 'db-edit';
  const fieldsOnlyMode = isEditMode && fieldsOnly;
  const {
    categoryNames: defaultCategoryNames,
    loadedFromApi: categoriesLoaded,
    loadError: categoryLoadError,
  } = useMasterCategories();
  const { ticketStatuses, getStatusLabel } = useMasterStatuses();
  const statusOptions =
    !values.status || ticketStatuses.some((opt) => opt.value === values.status)
      ? ticketStatuses
      : [...ticketStatuses, { value: values.status, label: getStatusLabel('ticket', values.status) }];
  const categoryOptions = Array.isArray(categories)
    ? categories
    : defaultCategoryNames;
  const normCategory = String(values.category || '').trim().toLowerCase();
  const matchedPresetCategory = categoryOptions.find(
    (cat) => cat.toLowerCase() === normCategory
  );

  return (
    <div className="ticket-form-grid">
      {!fieldsOnlyMode && <div className="ticket-form-field">
        <label htmlFor={id('client')}>Client Name *</label>
        <input
          id={id('client')}
          maxLength={150}
          className={errors.client ? 'ri-input-invalid' : ''}
          aria-invalid={Boolean(errors.client)}
          value={values.client ?? values.customer ?? ''}
          onChange={(e) => {
            onChange('client', e.target.value);
            onChange('customer', e.target.value);
          }}
          placeholder="Enter client name"
          required
        />
        {errors.client && <span className="ri-field-error">{errors.client}</span>}
      </div>}

      {!fieldsOnlyMode && <div className="ticket-form-field">
        <label htmlFor={id('mobile')}>Mobile Number *</label>
        <input
          id={id('mobile')}
          type="tel"
          inputMode="numeric"
          maxLength={10}
          className={errors.clientMobile ? 'ri-input-invalid' : ''}
          aria-invalid={Boolean(errors.clientMobile)}
          value={values.clientMobile ?? values.customerMobile ?? ''}
          onChange={(e) => {
            const val = e.target.value.replace(/\D/g, '').slice(0, 10);
            onChange('clientMobile', val);
            onChange('customerMobile', val);
          }}
          placeholder="10-digit mobile number"
          required
        />
        {errors.clientMobile && <span className="ri-field-error">{errors.clientMobile}</span>}
      </div>}
      {!fieldsOnlyMode && <div className={`ticket-form-field ${isEditMode ? 'ticket-form-full' : ''}`.trim()}>
        <label htmlFor={id('email')}>Email</label>
        <input
          id={id('email')}
          type="email"
          maxLength={150}
          className={errors.clientEmail ? 'ri-input-invalid' : ''}
          aria-invalid={Boolean(errors.clientEmail)}
          value={values.clientEmail ?? values.customerEmail ?? ''}
          onChange={(e) => {
            const val = e.target.value;
            onChange('clientEmail', val);
            onChange('customerEmail', val);
          }}
          placeholder="Enter email address (optional)"
        />
        {errors.clientEmail && <span className="ri-field-error">{errors.clientEmail}</span>}
      </div>}

      {(!isEditMode || fieldsOnlyMode) && (
        <>
          <div className="ticket-form-field">
            <label htmlFor={id('category-select')}>Category *</label>
            <select
              id={id('category-select')}
              className={errors.category ? 'ri-input-invalid' : ''}
              aria-invalid={Boolean(errors.category)}
              value={matchedPresetCategory || ''}
              onChange={(e) => {
                onChange('category', e.target.value);
              }}
            >
              <option value="" disabled>
                {values.category && !matchedPresetCategory
                  ? 'Select an active category'
                  : 'All Categories'}
              </option>
              {categoryOptions.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            {errors.category && <span className="ri-field-error">{errors.category}</span>}
            {categoriesLoaded &&
              !categoryLoadError &&
              values.category &&
              !matchedPresetCategory && (
              <span className="ticket-form-hint" role="status">
                Current value “{values.category}” is no longer active in Category Master.
              </span>
              )}
            {categoryLoadError && (
              <span className="ri-field-error" role="alert">
                {categoryLoadError}
              </span>
            )}
            {!isEditMode &&
              categoriesLoaded &&
              categoryOptions.length === 0 &&
              !categoryLoadError && (
                <span className="ticket-form-hint" role="status">
                  No active categories are configured. Add one in Category Master first.
                </span>
              )}
          </div>

          <div className="ticket-form-field">
            <label htmlFor={id('priority')}>Priority *</label>
            <select
              id={id('priority')}
              className={errors.priority ? 'ri-input-invalid' : ''}
              aria-invalid={Boolean(errors.priority)}
              value={values.priority || ''}
              onChange={(e) => onChange('priority', e.target.value)}
            >
              <option value="" disabled hidden>All Priorities</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
            {errors.priority && <span className="ri-field-error">{errors.priority}</span>}
          </div>

          <div className="ticket-form-field">
            <label htmlFor={id('status')}>Status *</label>
            <select
              id={id('status')}
              className={errors.status ? 'ri-input-invalid' : ''}
              aria-invalid={Boolean(errors.status)}
              value={values.status}
              onChange={(e) => onChange('status', e.target.value)}
              disabled={fieldsOnlyMode && values.status === 'resolved' && !isAdmin}
              title={
                fieldsOnlyMode && values.status === 'resolved' && !isAdmin
                  ? 'Only an administrator can change the status of a resolved ticket.'
                  : 'Select status'
              }
            >
              <option value="" disabled hidden>All Statuses</option>
              {statusOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            {errors.status && <span className="ri-field-error">{errors.status}</span>}
            {fieldsOnlyMode && values.status === 'resolved' && !isAdmin && (
              <span className="ri-field-error">
                Only an administrator can change a resolved ticket&apos;s status.
              </span>
            )}
          </div>

        </>
      )}

      {!fieldsOnlyMode && <div className="ticket-form-field ticket-form-full">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
          <label htmlFor={id('description')} style={{ margin: 0 }}>Description *</label>
          <span style={{ fontSize: '11.5px', color: (values.description || '').length >= 250 ? '#dc2626' : '#64748b', fontWeight: 600 }}>
            {(values.description || '').length}/250
          </span>
        </div>
        <textarea
          id={id('description')}
          rows={4}
          maxLength={250}
          className={errors.description ? 'ri-input-invalid' : ''}
          aria-invalid={Boolean(errors.description)}
          value={values.description}
          onChange={(e) => onChange('description', e.target.value.slice(0, 250))}
          placeholder="Explain the issue in detail (max 250 characters)..."
          required
        />
        {errors.description && <span className="ri-field-error">{errors.description}</span>}
      </div>}
    </div>
  );
}

/* -------------------------------------------------- */
/* Page                                               */
/* -------------------------------------------------- */

export default function TicketManagementPage() {
  const [tickets, setTickets] = useState([]);
  const [employees, setEmployees] = useState([]);

  const [loading, setLoading] = useState(true);
  const [employeesLoading, setEmployeesLoading] = useState(true);
  const [creatingTicket, setCreatingTicket] = useState(false);
  const [savingTicket, setSavingTicket] = useState(false);
  const [deletingTicket, setDeletingTicket] = useState(false);

  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [editingTicket, setEditingTicket] = useState(null);
  const [ticketToDelete, setTicketToDelete] = useState(null);
  const [viewingTicket, setViewingTicket] = useState(null);
  const [viewingLogsTicket, setViewingLogsTicket] = useState(null);
  const [transferringTicket, setTransferringTicket] = useState(null);
  const [askAdminTicket, setAskAdminTicket] = useState(null);
  const [askEmployeeTicket, setAskEmployeeTicket] = useState(null);
  const [newlyCreatedTicketId, setNewlyCreatedTicketId] = useState(null);
  const [contactDialog, setContactDialog] = useState(null);

  const [ticketForm, setTicketForm] = useState(INITIAL_FORM);

  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [createFieldErrors, setCreateFieldErrors] = useState({});
  const [editFieldErrors, setEditFieldErrors] = useState({});
  const [employeeError, setEmployeeError] = useState('');
  const [actionError, setActionError] = useState('');
  const [message, setMessage] = useState('');

  const {
    categoryNames: masterCategoryNames,
    loadedFromApi: masterCategoriesLoaded,
    loadError: masterCategoriesLoadError,
  } = useMasterCategories();
  const { ticketStatuses, getStatusLabel } = useMasterStatuses();
  const [statusFilter, setStatusFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [assignmentFilter, setAssignmentFilter] = useState('all');
  const [staffFilter, setStaffFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const location = useLocation();
  const navigate = useNavigate();
  const isAdmin = getCurrentRole() === 'admin';
  const currentUserId = String(getCurrentUserId());
  const ticketsInFlightRef = useRef(false);
  const lastTicketsSnapshotRef = useRef('');
  const handledDeepLinkRef = useRef('');

  function broadcastTicketsSync(detail) {
    window.dispatchEvent(new CustomEvent('tickets-updated', { detail }));
    try {
      localStorage.setItem('tickets_last_sync', String(Date.now()));
    } catch (e) {}
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        const ch = new BroadcastChannel('ri_desk_tickets_sync');
        ch.postMessage({ updatedAt: Date.now() });
        ch.close();
      }
    } catch {}
  }

  function canManageTicket(ticket) {
    if (isAdmin) return true;
    if (!currentUserId) return false;
    return [ticket.assignedToId, ticket.assignedEmployeeId, ticket.createdById].some(
      (id) => id !== null && id !== undefined && String(id).trim() === currentUserId
    );
  }

  function canEditTicketFields(ticket) {
    return isAdmin || isTicketUnassigned(ticket) || canManageTicket(ticket);
  }

  function canUseTicketActions(ticket) {
    return canManageTicket(ticket) || (Boolean(currentUserId) && isTicketUnassigned(ticket));
  }

  function isAssignedToCurrentUser(ticket) {
    if (!currentUserId) return false;
    return [ticket.assignedToId, ticket.assignedEmployeeId].some(
      (id) => id !== null && id !== undefined && String(id).trim() === currentUserId
    );
  }

  /* ---------- Data loading ---------- */

  async function fetchTickets(isBackground = false) {
    if (isBackground && (ticketsInFlightRef.current || document.visibilityState !== 'visible')) {
      return;
    }
    ticketsInFlightRef.current = true;
    try {
      if (!isBackground) {
        setLoading(true);
        setError('');
      }

      const response = await fetch(`${API}/tickets`, {
        headers: authHeaders(),
      });
      const text = await response.text();
      if (isBackground && response.ok && text && text === lastTicketsSnapshotRef.current) {
        return;
      }

      let data = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        data = { error: text || `Request failed (${response.status}).` };
      }

      if (!response.ok) {
        throw new Error(data.error || `Request failed (${response.status}).`);
      }

      lastTicketsSnapshotRef.current = text;
      const ticketList = Array.isArray(data.tickets) ? data.tickets : [];
      setTickets(ticketList);
      setViewingTicket((prev) =>
        prev ? ticketList.find((t) => String(t.id) === String(prev.id)) || prev : null
      );

      // Populate employees from incoming tickets if employees list is not yet populated
      setEmployees((prev) => {
        if (prev && prev.length > 0) return prev;
        const extracted = new Map();
        ticketList.forEach((t) => {
          if (
            t.assignedToId &&
            t.assignedTo &&
            String(t.assignedTo).trim().toLowerCase() !== 'unassigned'
          ) {
            extracted.set(String(t.assignedToId), {
              id: t.assignedToId,
              name: t.assignedTo,
              mobileNumber: t.assignedToMobile || '',
            });
          }
        });
        return Array.from(extracted.values());
      });
    } catch (err) {
      if (!isBackground) {
        setError(err.message || 'Failed to load tickets.');
      }
    } finally {
      ticketsInFlightRef.current = false;
      if (!isBackground) {
        setLoading(false);
      }
    }
  }

  async function fetchEmployees(ticketList) {
    try {
      setEmployeesLoading(true);
      setEmployeeError('');

      // Load full employee directory (with active/inactive status) so historical filters
      // keep working while assignable dropdowns exclude inactive employees.
      let res = await fetch(`${API}/tickets/employees?includeInactive=true`, {
        headers: authHeaders(),
      });
      if (!res.ok) {
        res = await fetch(`${API}/users`, {
          headers: authHeaders(),
        });
      }

      if (res.ok) {
        const data = await res.json();
        const apiEmployees = Array.isArray(data.employees)
          ? data.employees
          : Array.isArray(data.users)
          ? data.users.filter((u) => String(u.role || '').trim().toLowerCase() === 'employee')
          : Array.isArray(data)
          ? data.filter((u) => String(u.role || '').trim().toLowerCase() === 'employee')
          : null;
        if (apiEmployees !== null) {
          setEmployees(apiEmployees);
          setEmployeeError('');
          return;
        }
      }

      // 2. Fallback: extract unique employees from tickets
      const currentTickets = ticketList || tickets;
      const extracted = new Map();
      (currentTickets || []).forEach((t) => {
        if (
          t.assignedToId &&
          t.assignedTo &&
          String(t.assignedTo).trim().toLowerCase() !== 'unassigned'
        ) {
          extracted.set(String(t.assignedToId), {
            id: t.assignedToId,
            name: t.assignedTo,
            mobileNumber: t.assignedToMobile || '',
          });
        }
      });

      if (extracted.size > 0) {
        setEmployees(Array.from(extracted.values()));
        setEmployeeError('');
      } else if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setEmployeeError(errData.error || 'Failed to load employees.');
      }
    } catch (err) {
      const currentTickets = ticketList || tickets;
      const extracted = new Map();
      (currentTickets || []).forEach((t) => {
        if (
          t.assignedToId &&
          t.assignedTo &&
          String(t.assignedTo).trim().toLowerCase() !== 'unassigned'
        ) {
          extracted.set(String(t.assignedToId), {
            id: t.assignedToId,
            name: t.assignedTo,
            mobileNumber: t.assignedToMobile || '',
          });
        }
      });

      if (extracted.size > 0) {
        setEmployees(Array.from(extracted.values()));
        setEmployeeError('');
      } else {
        setEmployeeError(err.message || 'Failed to load employees.');
      }
    } finally {
      setEmployeesLoading(false);
    }
  }

  useEffect(() => {
    fetchTickets(false);
    fetchEmployees();

    // Smooth background auto-refresh when tab is visible
    const interval = setInterval(() => {
      fetchTickets(true);
    }, 2000);

    function handleFastSync() {
      fetchTickets(true);
      fetchEmployees();
    }

    function onVisibilityChange() {
      if (document.visibilityState === 'visible') {
        handleFastSync();
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', handleFastSync);
    window.addEventListener('tickets-updated', handleFastSync);
    window.addEventListener('employees-updated', handleFastSync);
    window.addEventListener('storage', handleFastSync);

    let channel = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel('ri_desk_tickets_sync');
        channel.addEventListener('message', handleFastSync);
      }
    } catch {}

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', handleFastSync);
      window.removeEventListener('tickets-updated', handleFastSync);
      window.removeEventListener('employees-updated', handleFastSync);
      window.removeEventListener('storage', handleFastSync);
      if (channel) {
        try {
          channel.removeEventListener('message', handleFastSync);
          channel.close();
        } catch {}
      }
    };
  }, []);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => {
      setMessage('');
    }, 2000);
    return () => clearTimeout(timer);
  }, [message]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, statusFilter, categoryFilter, priorityFilter, assignmentFilter, staffFilter, pageSize]);

  const openViewTicket = useCallback(async (ticket) => {
    if (!ticket) return;
    setViewingTicket(ticket);
    const token = getToken();
    if (!token || !ticket.id) return;
    try {
      const response = await fetch(`${API}/tickets/${encodeURIComponent(ticket.id)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) return;
      const data = await response.json().catch(() => ({}));
      if (data?.ticket) {
        setViewingTicket((prev) =>
          prev && String(prev.id) === String(data.ticket.id) ? data.ticket : prev
        );
        setTickets((prev) =>
          prev.map((row) =>
            String(row.id) === String(data.ticket.id) ? { ...row, ...data.ticket } : row
          )
        );
      }
    } catch {
      // Keep optimistic modal open
    }
  }, []);

  // Open a specific ticket automatically when opened via a Desk Link or Notification (?ticket=...)
  useEffect(() => {
    if (loading) return;
    const rawTarget = new URLSearchParams(location.search).get('ticket') || '';
    const targetId = rawTarget.trim().replace(/^#/, '');
    if (!targetId) {
      handledDeepLinkRef.current = '';
      return;
    }
    if (handledDeepLinkRef.current === targetId) return;

    handledDeepLinkRef.current = targetId;
    const targetLower = targetId.toLowerCase();
    const matched = tickets.find(
      (t) =>
        String(t.id ?? '').trim().replace(/^#/, '').toLowerCase() === targetLower ||
        String(t.ticketNumber ?? '').trim().replace(/^#/, '').toLowerCase() === targetLower
    );

    if (matched) {
      openViewTicket(matched);
    } else {
      const token = getToken();
      if (token) {
        fetch(`${API}/tickets/${encodeURIComponent(targetId)}`, {
          headers: { Authorization: `Bearer ${token}` },
        })
          .then((res) => (res.ok ? res.json() : null))
          .then((data) => {
            if (data?.ticket) {
              setViewingTicket(data.ticket);
            } else {
              setSearch(targetId);
            }
          })
          .catch(() => {
            setSearch(targetId);
          });
      } else {
        setSearch(targetId);
      }
    }

    const params = new URLSearchParams(location.search);
    params.delete('ticket');
    const nextSearch = params.toString();
    navigate(
      `${location.pathname}${nextSearch ? `?${nextSearch}` : ''}`,
      { replace: true }
    );
  }, [loading, tickets, location.pathname, location.search, navigate, openViewTicket]);

  /* ---------- Create ---------- */

  function updateTicketForm(field, value) {
    setTicketForm((previous) => ({ ...previous, [field]: value }));
    if (createFieldErrors[field]) {
      setCreateFieldErrors((prev) => ({ ...prev, [field]: '' }));
    }
    if (formError) setFormError('');
  }

  function openCreateDialog() {
    setTicketForm({
      ...INITIAL_FORM,
      category: '',
      status: '',
    });
    setCreateFieldErrors({});
    setFormError('');
    setError('');
    setMessage('');
    setShowCreateDialog(true);
  }

  function closeCreateDialog() {
    if (creatingTicket) return;
    setShowCreateDialog(false);
    setCreateFieldErrors({});
    setFormError('');
  }

  async function handleCreateTicket(event) {
    event.preventDefault();
    setFormError('');
    setError('');
    setMessage('');

    const errs = validateTicketFields(ticketForm);
    if (Object.keys(errs).length > 0) {
      setCreateFieldErrors(errs);
      setFormError(firstErrorMessage(errs));
      return;
    }
    setCreateFieldErrors({});

    try {
      setCreatingTicket(true);

      const response = await fetch(`${API}/tickets`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(buildPayload(ticketForm)),
      });
      const data = await readResponse(response);

      setShowCreateDialog(false);
      setTicketForm(INITIAL_FORM);
      setMessage(data.message || 'Ticket created successfully.');

      if (data.ticket?.id) {
        setNewlyCreatedTicketId(data.ticket.id);
        setTimeout(() => {
          setNewlyCreatedTicketId(null);
        }, 15000);
      }

      if (data.ticket) {
        setTickets((prev) => [data.ticket, ...prev.filter((t) => t.id !== data.ticket.id)]);
      }

      window.dispatchEvent(
        new CustomEvent('tickets-updated', { detail: data.ticket })
      );
      if (data.notification) {
        window.dispatchEvent(
          new CustomEvent('notifications-updated', { detail: data.notification })
        );
      }
      try {
        localStorage.setItem('tickets_last_sync', String(Date.now()));
      } catch (e) {}

      await fetchTickets(true);
    } catch (err) {
      setFormError(err.message || 'Failed to add ticket.');
    } finally {
      setCreatingTicket(false);
    }
  }

  /* ---------- Edit ---------- */

  function openEditTicket(ticket) {
    setActionError('');
    setEditFieldErrors({});
    setError('');
    setMessage('');

    const resolvedAssignedId =
      ticket.assignedToId !== null &&
      ticket.assignedToId !== undefined &&
      ticket.assignedToId !== 0 &&
      String(ticket.assignedToId) !== '0'
        ? String(ticket.assignedToId)
        : ticket.assignedEmployeeId !== null &&
          ticket.assignedEmployeeId !== undefined &&
          ticket.assignedEmployeeId !== 0 &&
          String(ticket.assignedEmployeeId) !== '0'
        ? String(ticket.assignedEmployeeId)
        : '';

    setEditingTicket({
      id: ticket.id,
      subject: ticket.subject || '',
      userType: ticket.userType || 'client',
      client: ticket.client || ticket.customer || '',
      customer: ticket.client || ticket.customer || '',
      clientMobile: ticket.clientMobile || ticket.customerMobile || '',
      customerMobile: ticket.clientMobile || ticket.customerMobile || '',
      clientEmail: ticket.clientEmail || ticket.customerEmail || ticket.email || '',
      customerEmail: ticket.clientEmail || ticket.customerEmail || ticket.email || '',
      category: ticket.category || 'recharge',
      priority: ticket.priority || 'medium',
      description: ticket.description || '',
      assignedTo: ticket.assignedTo || null,
      assignedToId: resolvedAssignedId,
      assignedEmployeeId:
        ticket.assignedEmployeeId !== null && ticket.assignedEmployeeId !== undefined
          ? ticket.assignedEmployeeId
          : null,
      createdById: ticket.createdById ?? null,
      status: ticket.status || 'open',
      originalStatus: ticket.status || 'open',
    });
  }

  function closeEditTicket() {
    if (savingTicket) return;
    setEditingTicket(null);
    setEditFieldErrors({});
    setActionError('');
  }

  function updateEditingTicket(field, value) {
    setEditingTicket((previous) => ({ ...previous, [field]: value }));
    if (editFieldErrors[field]) {
      setEditFieldErrors((prev) => ({ ...prev, [field]: '' }));
    }
    if (actionError) setActionError('');
  }

  async function handleUpdateTicket(event) {
    event.preventDefault();
    if (!editingTicket) return;

    setActionError('');

    const fieldsOnly = !isAdmin && !canManageTicket(editingTicket);
    if (!fieldsOnly) {
      const errs = validateTicketFields(editingTicket);
      if (Object.keys(errs).length > 0) {
        setEditFieldErrors(errs);
        setActionError(firstErrorMessage(errs));
        return;
      }
    }
    setEditFieldErrors({});

    try {
      setSavingTicket(true);

      const matchedEmployee = fieldsOnly
        ? null
        : employees.find((e) => String(e.id) === String(editingTicket.assignedToId));
      const payload = fieldsOnly
        ? {
            category: editingTicket.category,
            priority: editingTicket.priority,
            status: editingTicket.status,
          }
        : buildPayload(editingTicket);
      const optimisticUpdate = fieldsOnly
        ? { ...payload, updatedAt: new Date().toISOString() }
        : {
            ...editingTicket,
            assignedTo: matchedEmployee ? matchedEmployee.name : null,
            assignedToId: matchedEmployee ? matchedEmployee.id : null,
            updatedAt: new Date().toISOString(),
          };
      setTickets((prev) =>
        prev.map((t) => (t.id === editingTicket.id ? { ...t, ...optimisticUpdate } : t))
      );

      const response = await fetch(
        `${API}/tickets/${encodeURIComponent(editingTicket.id)}`,
        {
          method: fieldsOnly ? 'PATCH' : 'PUT',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(payload),
        }
      );
      const data = await readResponse(response);

      setEditingTicket(null);
      setMessage(data.message || 'Ticket updated successfully.');

      if (data.ticket) {
        setTickets((prev) =>
          prev.map((t) => (t.id === editingTicket.id ? { ...t, ...data.ticket } : t))
        );
      }

      broadcastTicketsSync(data.ticket || optimisticUpdate);
      if (data.notification) {
        window.dispatchEvent(
          new CustomEvent('notifications-updated', { detail: data.notification })
        );
      }

      await fetchTickets(true);
    } catch (err) {
      setActionError(err.message || 'Failed to update ticket.');
      await fetchTickets(true);
    } finally {
      setSavingTicket(false);
    }
  }

  /* ---------- Delete ---------- */

  function openDeleteTicket(ticket) {
    setActionError('');
    setError('');
    setMessage('');
    setTicketToDelete(ticket);
  }

  function closeDeleteTicket() {
    if (deletingTicket) return;
    setTicketToDelete(null);
    setActionError('');
  }

  async function handleDeleteTicket() {
    if (!ticketToDelete) return;

    try {
      setDeletingTicket(true);
      setActionError('');

      const response = await fetch(
        `${API}/tickets/${encodeURIComponent(ticketToDelete.id)}`,
        {
          method: 'DELETE',
          headers: authHeaders(),
        }
      );
      const data = await readResponse(response);

      const deletedId = ticketToDelete.id;
      setTickets((previous) =>
        previous.filter((ticket) => String(ticket.id) !== String(deletedId))
      );

      broadcastTicketsSync({ id: deletedId, deleted: true });

      setTicketToDelete(null);
      setMessage(data.message || 'Ticket deleted successfully.');
    } catch (err) {
      setActionError(err.message || 'Failed to delete ticket.');
    } finally {
      setDeletingTicket(false);
    }
  }

  /* ---------- Inline Row Updates ---------- */

  async function handleInlineUpdate(ticket, field, value) {
    if (!ticket || !field) return;

    if (field === 'assignedToId') {
      const curId = ticket.assignedToId ? String(ticket.assignedToId) : '';
      const nId = value ? String(value) : '';
      if (curId === nId) return;
    } else if (ticket[field] === value) {
      return;
    }

    const oldValue = ticket[field];
    const willBeResolved = field === 'status' && value === 'resolved';
    const nowIso = new Date().toISOString();
    const instantResolution = willBeResolved
      ? calculateResolutionTime(ticket.createdAt, nowIso)
      : (field === 'status' ? null : (ticket.resolution || ticket.resolutionTime));

    setTickets((prev) =>
      prev.map((t) =>
        t.id === ticket.id
          ? {
              ...t,
              [field]: value,
              ...(field === 'status'
                ? {
                    status: value,
                    resolvedAt: willBeResolved ? nowIso : null,
                    resolution: instantResolution,
                    resolutionTime: instantResolution,
                    resolvedBy: willBeResolved ? (t.assignedTo || 'Employee') : null,
                  }
                : {}),
              ...(field === 'assignedToId'
                ? {
                    assignedToId: value ? Number(value) : null,
                    assignedTo: value ? (employees.find((e) => String(e.id) === String(value))?.name || null) : null,
                  }
                : {}),
            }
          : t
      )
    );

    try {
      const res = await fetch(`${API}/tickets/${encodeURIComponent(ticket.id)}`, {
        method: 'PATCH',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ [field]: value }),
      });
      const data = await readResponse(res);
      if (!res.ok) {
        throw new Error(data.error || `Failed to update ${field}.`);
      }
      if (data.ticket) {
        setTickets((prev) =>
          prev.map((t) => (t.id === ticket.id ? { ...t, ...data.ticket } : t))
        );
      }

      broadcastTicketsSync(data.ticket || { id: ticket.id, [field]: value });
      if (data.notification) {
        window.dispatchEvent(
          new CustomEvent('notifications-updated', { detail: data.notification })
        );
      }

      const fieldTitle =
        field === 'priority'
          ? 'Priority'
          : field === 'status'
          ? 'Status'
          : field === 'assignedToId'
          ? 'Assignment'
          : capitalize(field);
      const oldFormatted =
        field === 'priority'
          ? capitalize(oldValue)
          : field === 'status'
          ? formatStatus(oldValue)
          : field === 'assignedToId'
          ? (ticket.assignedTo || 'Unassigned')
          : capitalize(oldValue);
      const newFormatted =
        field === 'priority'
          ? capitalize(value)
          : field === 'status'
          ? formatStatus(value)
          : field === 'assignedToId'
          ? (value ? (employees.find((e) => String(e.id) === String(value))?.name || 'Assigned') : 'Unassigned')
          : capitalize(value);

      setMessage(
        `✓ Ticket #${ticket.id}: ${fieldTitle} changed from "${oldFormatted}" to "${newFormatted}".`
      );
    } catch (err) {
      setTickets((prev) =>
        prev.map((t) =>
          t.id === ticket.id
            ? {
                ...t,
                [field]: oldValue,
                ...(field === 'assignedToId'
                  ? {
                      assignedToId: ticket.assignedToId,
                      assignedTo: ticket.assignedTo,
                    }
                  : {}),
              }
            : t
        )
      );
      setActionError(err.message || `Failed to update ${field}.`);
    }
  }

  /* ---------- Derived data ---------- */

  function isTicketUnassigned(ticket) {
    if (!ticket) return true;
    const hasValidId = [ticket.assignedToId, ticket.assignedEmployeeId].some((id) => {
      if (id === null || id === undefined) return false;
      const normalizedId = String(id).trim().toLowerCase();
      return normalizedId !== '' && normalizedId !== '0' && normalizedId !== 'unassigned';
    });
    const hasValidName =
      Boolean(ticket.assignedTo) &&
      String(ticket.assignedTo).trim().toLowerCase() !== 'unassigned' &&
      String(ticket.assignedTo).trim() !== '';

    return !hasValidId && !hasValidName;
  }

  function getAssignedName(ticket) {
    return (
      ticket.assignedTo ||
      employees.find(
        (employee) => String(employee.id) === String(ticket.assignedToId)
      )?.name ||
      'Unassigned'
    );
  }

  const searchText = search.trim().toLowerCase();

  const filterCategoryOptions = (() => {
    const seen = new Map();
    masterCategoryNames.forEach((cat) => {
      const clean = String(cat || '').trim();
      if (clean && !seen.has(clean.toLowerCase())) {
        seen.set(clean.toLowerCase(), clean);
      }
    });
    return Array.from(seen.values());
  })();

  const filteredTickets = [...tickets]
    .filter((ticket) => {
      const matchesStatus =
        statusFilter === 'all' || ticket.status === statusFilter;

      const matchesPriority =
        priorityFilter === 'all' || ticket.priority === priorityFilter;

      const matchesCategory =
        categoryFilter === 'all' ||
        String(ticket.category || '').trim().toLowerCase() ===
          String(categoryFilter).trim().toLowerCase();

      const matchesAssignment =
        assignmentFilter === 'all'
          ? true
          : assignmentFilter === 'unassigned'
          ? isTicketUnassigned(ticket)
          : !isTicketUnassigned(ticket);

      let matchesStaff = true;
      if (staffFilter === 'unassigned') {
        matchesStaff = isTicketUnassigned(ticket);
      } else if (staffFilter !== 'all') {
        const emp = employees.find((e) => String(e.id) === String(staffFilter));
        const empName = emp ? emp.name.toLowerCase() : '';
        matchesStaff =
          String(ticket.assignedToId) === String(staffFilter) ||
          (ticket.assignedTo && empName && ticket.assignedTo.toLowerCase() === empName);
      }

      const assignedName = getAssignedName(ticket);

      const matchesSearch =
        !searchText ||
        [
          ticket.id,
          ticket.createdBy,
          assignedName,
        ].some((value) =>
          String(value || '').toLowerCase().includes(searchText)
        );

      return (
        matchesStatus &&
        matchesPriority &&
        matchesCategory &&
        matchesAssignment &&
        matchesStaff &&
        matchesSearch
      );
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

  const effectivePageSize = pageSize;
  const totalPages = Math.max(1, Math.ceil(filteredTickets.length / effectivePageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const pageStartIndex = (safeCurrentPage - 1) * effectivePageSize;
  const paginatedTickets = filteredTickets.slice(
    pageStartIndex,
    pageStartIndex + effectivePageSize
  );

  /* ---------- Render ---------- */

  return (
    <div className="ticket-management">
      <div className="ticket-page-header">
        <div>
          <h1 className="db-page-title">Manage Tickets</h1>
        </div>

        <div className="ticket-header-actions">
          <button
            type="button"
            className="ticket-create-button"
            onClick={openCreateDialog}
          >
            + Add Ticket
          </button>
        </div>
      </div>

      <div className="ticket-controls">
          <input
            className="ticket-search"
            type="search"
            placeholder="Search ticket ID"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label="Search tickets"
          />

          <div className="ticket-filters-column">
            <select
              className="ticket-filter-select select-status-filter"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              aria-label="Filter by status"
            >
              <option value="all">All Statuses</option>
              {ticketStatuses.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <select
              className="ticket-filter-select select-category-filter"
              value={categoryFilter}
              onChange={(event) => setCategoryFilter(event.target.value)}
              aria-label="Filter by category"
            >
              <option value="all">All Categories</option>
              {filterCategoryOptions.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <select
              className="ticket-filter-select select-priority-filter"
              value={priorityFilter}
              onChange={(event) => setPriorityFilter(event.target.value)}
              aria-label="Filter by priority"
            >
              <option value="all">All Priorities</option>
              <option value="high">High Priority</option>
              <option value="medium">Medium Priority</option>
              <option value="low">Low Priority</option>
            </select>

            <select
              className="ticket-filter-select select-staff-filter"
              value={staffFilter}
              onChange={(event) => setStaffFilter(event.target.value)}
              aria-label="Choose support staff"
            >
              <option value="all">All Employees</option>
              <option value="unassigned">Unassigned</option>
              {employees.map((emp) => {
                const isInactive = String(emp.status || 'active').trim().toLowerCase() === 'inactive';
                return (
                  <option key={emp.id} value={String(emp.id)}>
                    {emp.name}
                    {isInactive ? ' (Inactive)' : ''}
                  </option>
                );
              })}
            </select>

            {(search || statusFilter !== 'all' || categoryFilter !== 'all' || priorityFilter !== 'all' || staffFilter !== 'all') && (
              <button
                type="button"
                className="ticket-clear-filters-btn client-clear-filters-btn"
                onClick={() => {
                  setSearch('');
                  setStatusFilter('all');
                  setCategoryFilter('all');
                  setPriorityFilter('all');
                  setStaffFilter('all');
                }}
                title="Reset all filters"
              >
                Clear
              </button>
            )}
          </div>
        </div>

      {/* ── Rows Filter Bar (Just Below Search Nav) ── */}
      <div className="ticket-rows-bar">
        <div className="ticket-rows-summary" aria-hidden="true" />

        <div className="ticket-rows-controls">
          <label className="ticket-pagesize-label">
            <span>Show:</span>
            <select
              className="ticket-filter-select ticket-pagesize-select"
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              aria-label="Tickets shown per page"
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </label>
        </div>
      </div>

      {error && (
        <div className="ticket-notice ticket-error" role="alert">
          {error}
        </div>
      )}

      {employeeError && employees.length === 0 && (
        <div className="ticket-notice ticket-error" role="alert">
          {employeeError} Use Refresh to try loading employees again.
        </div>
      )}

      {isAdmin && !employeesLoading && !employeeError && employees.length === 0 && (
        <div className="ticket-notice">
          No employees found. Add an employee before assigning tickets.
        </div>
      )}

      <div className="db-card ticket-table-card">
        {loading ? (
          <div className="ticket-message">Loading tickets...</div>
        ) : error && tickets.length === 0 ? (
          <div className="ticket-message ticket-error">
            Could not load tickets.
          </div>
        ) : filteredTickets.length === 0 ? (
          <div className="ticket-empty-state">
            <div className="ticket-empty-icon">◇</div>
            <h3>
              {tickets.length === 0 ? 'No tickets yet' : 'No matching tickets'}
            </h3>
            <p>
              {tickets.length === 0
                ? 'Tickets will appear here when support requests are submitted.'
                : 'Try changing your search or filter selections.'}
            </p>
          </div>
        ) : (
          <>
            <div className="ticket-table-scroll">
              <table className="db-table">
                <thead>
                  <tr>
                    <th>Ticket ID</th>
                    <th>Client</th>
                    <th>Category</th>
                    <th>Priority</th>
                    <th>Status</th>
                    <th style={{ width: 140 }}>Resolution time</th>
                    <th style={{ minWidth: 150 }}>Assigned To</th>
                    <th>Created at / Solved at</th>
                    <th className="ticket-actions-header">Actions</th>
                  </tr>
                </thead>

                <tbody>
                  {paginatedTickets.map((ticket) => {
                    const isResolved = ticket.status === 'resolved';
                    const isNew = !isResolved && isTicketNew(ticket.createdAt, ticket.status);
                    const isJustCreated = !isResolved && newlyCreatedTicketId === ticket.id;

                    const currentAssignedId = (() => {
                      if (
                        ticket.assignedToId !== null &&
                        ticket.assignedToId !== undefined &&
                        ticket.assignedToId !== '' &&
                        ticket.assignedToId !== 0
                      ) {
                        return String(ticket.assignedToId);
                      }
                      if (
                        ticket.assignedTo &&
                        String(ticket.assignedTo).trim().toLowerCase() !== 'unassigned'
                      ) {
                        const matched = employees.find(
                          (e) =>
                            String(e.name).trim().toLowerCase() ===
                            String(ticket.assignedTo).trim().toLowerCase()
                        );
                        if (matched) return String(matched.id);
                        return `custom_${ticket.assignedTo}`;
                      }
                      return '';
                    })();

                    return (
                      <tr
                        key={ticket.id}
                        className={`${isResolved ? 'db-row-resolved' : ''} ${isNew ? 'db-row-new' : ''} ${isJustCreated ? 'ticket-row-just-created' : ''}`.trim()}
                      >
                        {/* 1. Ticket ID */}
                        <td className="db-mono">
                          <div className="ticket-id-cell">
                            <span
                              className="ticket-id-text"
                              style={{ cursor: 'pointer', textDecoration: 'underline', textDecorationColor: '#cbd5e1' }}
                              title="Click to view ticket details"
                              onClick={() => openViewTicket(ticket)}
                            >
                              {ticket.id}
                            </span>
                            {isNew && (
                              <span className="ticket-new-badge" title="Created recently">
                                NEW
                              </span>
                            )}
                          </div>
                        </td>

                        {/* 2. Client */}
                        <td>
                          <div className="ticket-client-cell">
                            <div
                              className="ticket-client-avatar"
                              title={ticket.client || ticket.customer || ticket.createdBy || 'Client'}
                            >
                              <svg
                                width="14"
                                height="14"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2.2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                                <circle cx="12" cy="7" r="4" />
                              </svg>
                            </div>
                            <div className="ticket-client-info">
                              <span className="ticket-client-name">
                                {ticket.client || ticket.customer || ticket.createdBy || '—'}
                                {ticket.clientCode && (
                                  <span
                                    style={{
                                      marginLeft: 6,
                                      padding: '1px 6px',
                                      borderRadius: 999,
                                      background: '#eef2ff',
                                      color: '#3730a3',
                                      fontSize: '10.5px',
                                      fontWeight: 700,
                                      verticalAlign: 'middle',
                                    }}
                                  >
                                    {ticket.clientCode}
                                  </span>
                                )}
                              </span>
                              {(ticket.clientMobile || ticket.customerMobile) && (
                                <button
                                  type="button"
                                  className="ticket-client-phone"
                                  title={`Contact ${ticket.client || ticket.customer || 'client'} (${ticket.clientMobile || ticket.customerMobile})`}
                                  aria-label={`Contact ${ticket.client || ticket.customer || 'client'} at ${ticket.clientMobile || ticket.customerMobile}`}
                                  onClick={() =>
                                    setContactDialog({
                                      name: ticket.client || ticket.customer || ticket.createdBy || 'Client',
                                      phone: ticket.clientMobile || ticket.customerMobile,
                                      email: ticket.clientEmail || ticket.customerEmail || ticket.email || '',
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
                                  >
                                    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                                  </svg>
                                  <span>{ticket.clientMobile || ticket.customerMobile}</span>
                                </button>
                              )}
                              {(ticket.clientEmail || ticket.customerEmail || ticket.email) && (
                                <a
                                  href={`mailto:${ticket.clientEmail || ticket.customerEmail || ticket.email}`}
                                  className="ticket-client-email"
                                  title={`Send email to ${ticket.client || ticket.customer || 'client'} (${ticket.clientEmail || ticket.customerEmail || ticket.email})`}
                                  aria-label={`Send email to ${ticket.client || ticket.customer || 'client'} at ${ticket.clientEmail || ticket.customerEmail || ticket.email}`}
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
                                  <span>{ticket.clientEmail || ticket.customerEmail || ticket.email}</span>
                                </a>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* 3. Category */}
                        <td>
                          <div className="ticket-row-cell-wrap" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '3px' }}>
                            {(() => {
                              const rawCat = String(ticket.category || '').trim();
                              const matchedMasterCat = masterCategoryNames.find(
                                (cat) => cat.toLowerCase() === rawCat.toLowerCase()
                              );
                              const selectVal = matchedMasterCat || '';
                              return (
                                <>
                                  {masterCategoriesLoaded &&
                                    !masterCategoriesLoadError &&
                                    rawCat &&
                                    !matchedMasterCat && (
                                    <span style={{ fontSize: '11px', color: '#b45309' }}>
                                      {capitalize(rawCat)} (no longer active)
                                    </span>
                                  )}
                                  <select
                                    className="ticket-row-badge-select"
                                    disabled={!canEditTicketFields(ticket)}
                                    style={{
                                      color: '#334155',
                                      backgroundColor: '#ffffff',
                                      borderColor: '#e2e8f0',
                                    }}
                                    value={selectVal}
                                    onChange={(e) =>
                                      handleInlineUpdate(ticket, 'category', e.target.value)
                                    }
                                    title="Select active category"
                                  >
                                    <option value="" disabled>
                                      {masterCategoriesLoaded &&
                                      !masterCategoriesLoadError &&
                                      rawCat &&
                                      !matchedMasterCat
                                        ? 'Select active category'
                                        : 'All Categories'}
                                    </option>
                                    {masterCategoryNames.map((cat) => (
                                      <option key={cat} value={cat}>
                                        {cat}
                                      </option>
                                    ))}
                                  </select>
                                </>
                              );
                            })()}
                          </div>
                        </td>

                        {/* 4. Priority */}
                        <td>
                          <div className="ticket-row-cell-wrap">
                            <select
                              className="ticket-row-badge-select"
                              disabled={!canEditTicketFields(ticket)}
                              style={{
                                color: ticket.priority === 'high' ? '#dc2626' : '#334155',
                                backgroundColor: '#ffffff',
                                borderColor: ticket.priority === 'high' ? '#fecaca' : '#e2e8f0',
                                fontWeight: ticket.priority === 'high' ? 600 : 500,
                              }}
                              value={ticket.priority || 'medium'}
                              onChange={(e) =>
                                handleInlineUpdate(ticket, 'priority', e.target.value)
                              }
                              title="Select priority"
                            >
                              <option value="low">● Low</option>
                              <option value="medium">● Medium</option>
                              <option value="high">● High</option>
                            </select>
                          </div>
                        </td>

                        {/* 5. Status */}
                        <td>
                          <div className="ticket-row-cell-wrap">
                            {ticket.status === 'resolved' && !isAdmin ? (
                              <span
                                className="ticket-status-locked-badge"
                                title="Only an administrator can change a resolved ticket's status."
                              >
                                <svg
                                  width="11"
                                  height="11"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2.5"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  style={{ marginRight: 4, flexShrink: 0 }}
                                >
                                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                                </svg>
                                {getStatusLabel('ticket', 'resolved') || 'Resolved'}
                              </span>
                            ) : (
                              (() => {
                                const currentTicketStatus = ticket.status || 'open';
                                const isStatusResolved =
                                  String(currentTicketStatus).trim().toLowerCase() === 'resolved';
                                const rowStatusOptions = ticketStatuses.some(
                                  (opt) => opt.value === currentTicketStatus
                                )
                                  ? ticketStatuses
                                  : [
                                      ...ticketStatuses,
                                      {
                                        value: currentTicketStatus,
                                        label: getStatusLabel('ticket', currentTicketStatus),
                                      },
                                    ];
                                return (
                                  <select
                                    className={`ticket-row-badge-select${
                                      isStatusResolved ? ' is-resolved' : ''
                                    }`}
                                    disabled={!canEditTicketFields(ticket)}
                                    style={{
                                      color: isStatusResolved ? '#047857' : '#334155',
                                      backgroundColor: isStatusResolved ? '#ecfdf5' : '#ffffff',
                                      borderColor: isStatusResolved ? '#a7f3d0' : '#e2e8f0',
                                      fontWeight: isStatusResolved ? 600 : 500,
                                    }}
                                    value={currentTicketStatus}
                                    onChange={(e) =>
                                      handleInlineUpdate(ticket, 'status', e.target.value)
                                    }
                                    title="Select status"
                                  >
                                    {rowStatusOptions.map((opt) => (
                                      <option key={opt.value} value={opt.value}>
                                        {opt.label}
                                      </option>
                                    ))}
                                  </select>
                                );
                              })()
                            )}
                          </div>
                        </td>

                        {/* 6. Resolution time */}
                        <td>
                          {ticket.status === 'resolved' ? (
                            <span
                              className="db-resolution-badge resolved"
                              title={
                                ticket.resolvedAt
                                  ? `Resolved at ${formatDate(ticket.resolvedAt)}${
                                      ticket.resolvedBy ? ` by ${ticket.resolvedBy}` : ''
                                    }`
                                  : 'Resolved'
                              }
                            >
                              <svg
                                width="12"
                                height="12"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2.5"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <circle cx="12" cy="12" r="10" />
                                <polyline points="12 6 12 12 16 14" />
                              </svg>
                              {ticket.resolution ||
                                ticket.resolutionTime ||
                                (ticket.resolvedAt
                                  ? calculateResolutionTime(ticket.createdAt, ticket.resolvedAt)
                                  : '< 1 min')}
                            </span>
                          ) : (
                            <span className="db-resolution-badge pending">
                              Pending
                            </span>
                          )}
                        </td>

                        {/* 7. Assigned To */}
                        <td>
                          {isAdmin ? (
                            <div className="ticket-row-cell-wrap">
                              <select
                                className="ticket-row-badge-select ticket-row-assigned-select"
                                style={{
                                  color: currentAssignedId ? '#1e293b' : '#94a3b8',
                                  backgroundColor: '#ffffff',
                                  borderColor: '#e2e8f0',
                                  fontWeight: currentAssignedId ? 600 : 400,
                                }}
                                value={currentAssignedId}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  if (!val || val.startsWith('custom_')) {
                                    handleInlineUpdate(ticket, 'assignedToId', '');
                                  } else {
                                    handleInlineUpdate(ticket, 'assignedToId', Number(val));
                                  }
                                }}
                                title="Assign to employee"
                              >
                                <option value="" style={{ color: '#94a3b8' }}>
                                  Unassigned
                                </option>
                                {employees
                                  .filter(
                                    (emp) =>
                                      String(emp.status || 'active').trim().toLowerCase() !== 'inactive'
                                  )
                                  .map((emp) => (
                                    <option
                                      key={emp.id}
                                      value={String(emp.id)}
                                      style={{ color: '#1e293b' }}
                                    >
                                      {emp.name}
                                    </option>
                                  ))}
                                {(() => {
                                  if (!currentAssignedId || currentAssignedId.startsWith('custom_')) return null;
                                  const inactiveAssignee = employees.find(
                                    (emp) =>
                                      String(emp.id) === String(currentAssignedId) &&
                                      String(emp.status || 'active').trim().toLowerCase() === 'inactive'
                                  );
                                  if (!inactiveAssignee) return null;
                                  return (
                                    <option value={String(inactiveAssignee.id)} disabled>
                                      {inactiveAssignee.name} (Inactive)
                                    </option>
                                  );
                                })()}
                                {currentAssignedId.startsWith('custom_') && (
                                  <option value={currentAssignedId} style={{ color: '#1e293b' }}>
                                    {ticket.assignedTo}
                                  </option>
                                )}
                              </select>
                            </div>
                          ) : (
                            <span>{getAssignedName(ticket)}</span>
                          )}
                        </td>

                        {/* 8. Created at / Solved at */}
                        <td>
                          <div className="ticket-dates-wrap">
                            <div
                              className="ticket-date-row created"
                              title={`Created: ${formatDate(ticket.createdAt)}`}
                            >
                              <span className="ticket-date-label">Created:</span>
                              <span className="ticket-date-val">
                                {formatDate(ticket.createdAt)}
                              </span>
                            </div>
                            <div
                              className={`ticket-date-row solved ${
                                ticket.resolvedAt || ticket.solvedAt ? 'is-resolved' : 'is-pending'
                              }`}
                              title={
                                ticket.resolvedAt || ticket.solvedAt
                                  ? `Solved: ${formatDate(ticket.resolvedAt || ticket.solvedAt)}`
                                  : 'Not solved yet'
                              }
                            >
                              <span className="ticket-date-label">Solved:</span>
                              <span className="ticket-date-val">
                                {ticket.resolvedAt || ticket.solvedAt
                                  ? formatDate(ticket.resolvedAt || ticket.solvedAt)
                                  : '—'}
                              </span>
                            </div>
                          </div>
                        </td>

                        {/* 9. Actions */}
                        <td className="ticket-actions-cell" style={{ textAlign: 'center' }}>
                          <div className="ticket-row-actions">
                            {/* 1. View (Transfer History / Logs) */}
                            <button
                              type="button"
                              className="ticket-icon-button ticket-log-icon"
                              title="View Transfer History"
                              aria-label={`View transfer history for ticket ${ticket.id}`}
                              onClick={() => setViewingLogsTicket(ticket)}
                            >
                              <TicketIcon type="view" />
                            </button>

                            {/* 2. Edit */}
                            {canUseTicketActions(ticket) && (
                              <button
                                type="button"
                                className="ticket-icon-button ticket-edit-icon"
                                title="Edit ticket"
                                aria-label={`Edit ticket ${ticket.id}`}
                                onClick={() => openEditTicket(ticket)}
                              >
                                <TicketIcon type="edit" />
                              </button>
                            )}

                            {/* 3. Transfer (Employees only) */}
                            {!isAdmin && (
                              <button
                                type="button"
                                className="ticket-icon-button ticket-transfer-icon"
                                disabled={!isAssignedToCurrentUser(ticket)}
                                title={
                                  isAssignedToCurrentUser(ticket)
                                    ? 'Transfer ticket'
                                    : 'An administrator must assign this ticket before it can be transferred.'
                                }
                                aria-label={`Transfer ticket ${ticket.id} to another employee`}
                                onClick={() => setTransferringTicket(ticket)}
                                style={
                                  isAssignedToCurrentUser(ticket)
                                    ? undefined
                                    : { opacity: 0.45, cursor: 'not-allowed' }
                                }
                              >
                                <TicketIcon type="transfer" />
                              </button>
                            )}

                            {/* 4. Query / Communication */}
                            {!isAdmin ? (
                              <button
                                type="button"
                                className="ticket-icon-button ticket-ask-admin-icon"
                                title="Ask Admin for Help"
                                aria-label={`Ask admin for help on ticket ${ticket.id}`}
                                onClick={() => setAskAdminTicket(ticket)}
                              >
                                <TicketIcon type="ask-admin" />
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="ticket-icon-button ticket-ask-employee-icon"
                                title="Ask Employee / Query"
                                aria-label={`Ask employee on ticket ${ticket.id}`}
                                onClick={() => setAskEmployeeTicket(ticket)}
                              >
                                <TicketIcon type="ask-admin" />
                              </button>
                            )}

                            {/* 5. Delete (destructive action last) */}
                            {canUseTicketActions(ticket) && (
                              <button
                                type="button"
                                className="ticket-icon-button ticket-delete-icon"
                                title="Delete ticket"
                                aria-label={`Delete ticket ${ticket.id}`}
                                onClick={() => openDeleteTicket(ticket)}
                              >
                                <TicketIcon type="delete" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {filteredTickets.length > 0 && totalPages > 1 && (
              <div className="ticket-pagination-bar">
                <div className="ticket-pagination-info" aria-hidden="true" />

                <div className="ticket-page-btns">
                  <button
                    type="button"
                    className="ticket-page-btn"
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={safeCurrentPage <= 1}
                  >
                    ‹ Prev
                  </button>
                  <span className="ticket-page-indicator">
                    Page <strong>{safeCurrentPage}</strong> / {totalPages}
                  </span>
                  <button
                    type="button"
                    className="ticket-page-btn"
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    disabled={safeCurrentPage >= totalPages}
                  >
                    Next ›
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* CREATE TICKET DIALOG */}
      <CreateTicketDialog
        open={showCreateDialog}
        creating={creatingTicket}
        ticketForm={ticketForm}
        createFieldErrors={createFieldErrors}
        formError={formError}
        categories={masterCategoryNames}
        onClose={closeCreateDialog}
        onSubmit={handleCreateTicket}
        onChangeField={updateTicketForm}
      />

      {/* EDIT TICKET DIALOG */}
      {editingTicket && (
        <div className="ticket-dialog-overlay">
          <section
            className="ticket-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-ticket-title"
          >
            <div className="ticket-dialog-header">
              <div>
                <h2 id="edit-ticket-title">Edit Ticket</h2>
                <p>Update ticket #{editingTicket.id} details.</p>
              </div>

              <button
                type="button"
                className="ticket-dialog-close"
                onClick={closeEditTicket}
                disabled={savingTicket}
                aria-label="Close edit dialog"
              >
                ×
              </button>
            </div>

            {actionError && (
              <div className="ticket-dialog-error" role="alert">
                {actionError}
              </div>
            )}

            <form onSubmit={handleUpdateTicket} onKeyDown={handleFormEnterKeyDown} noValidate>
              <TicketFormFields
                idPrefix="edit"
                values={editingTicket}
                onChange={updateEditingTicket}
                errors={editFieldErrors}
                categories={masterCategoryNames}
                fieldsOnly={!isAdmin && !canManageTicket(editingTicket)}
                isAdmin={isAdmin}
              />

              <div className="ticket-dialog-actions">
                <button
                  type="button"
                  className="ticket-cancel-button"
                  onClick={closeEditTicket}
                  disabled={savingTicket}
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  className="ticket-create-button"
                  disabled={savingTicket}
                >
                  {savingTicket ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* DELETE CONFIRMATION DIALOG */}
      {ticketToDelete && (
        <DeleteConfirmDialog
          open
          titleId="delete-ticket-title"
          title="Delete Ticket?"
          icon={<TicketIcon type="delete" />}
          error={actionError}
          loading={deletingTicket}
          closeOnOverlayClick={false}
          onCancel={closeDeleteTicket}
          onConfirm={handleDeleteTicket}
        >
          <p>
            Are you sure you want to delete ticket{' '}
            <strong>#{ticketToDelete.id}</strong>?{' '}
            This action cannot be undone.
          </p>
        </DeleteConfirmDialog>
      )}

      {/* VIEW DESCRIPTION DIALOG */}
      {viewingTicket && (
        <div
          className="ticket-dialog-overlay"
          onClick={() => setViewingTicket(null)}
        >
          <section
            className="ticket-dialog ticket-desc-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="view-desc-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="ticket-dialog-header">
              <div>
                <h2 id="view-desc-title">Ticket Details</h2>
                <p>
                  Ticket #{viewingTicket.id}
                </p>
              </div>

              <button
                type="button"
                className="ticket-dialog-close"
                onClick={() => setViewingTicket(null)}
                aria-label="Close details dialog"
              >
                ×
              </button>
            </div>

            <div className="ticket-desc-content">
              <div className="ticket-desc-meta">
                <div className="ticket-desc-meta-item">
                  <span className="ticket-desc-meta-label">Category:</span>
                  <span
                    className="ticket-category"
                    style={{
                      color: '#0f172a',
                      background: '#ffffff',
                      border: '1px solid #cbd5e1',
                      padding: '3px 9px',
                      fontSize: '12.5px',
                      fontWeight: 700,
                    }}
                  >
                    {capitalize(viewingTicket.category)}
                  </span>
                </div>

                <div className="ticket-desc-meta-item">
                  <span className="ticket-desc-meta-label">Priority:</span>
                  <span
                    className="ticket-priority"
                    style={{
                      color: viewingTicket.priority === 'high' ? '#dc2626' : '#0f172a',
                      fontWeight: 700,
                    }}
                  >
                    <span
                      className="ticket-status-dot"
                      style={{
                        background: viewingTicket.priority === 'high' ? '#dc2626' : '#64748b',
                      }}
                    />
                    {capitalize(viewingTicket.priority)}
                  </span>
                </div>

                <div className="ticket-desc-meta-item">
                  <span className="ticket-desc-meta-label">Status:</span>
                  {(() => {
                    const isModalResolved =
                      String(viewingTicket.status || '').trim().toLowerCase() === 'resolved';
                    return (
                      <span
                        className="ticket-status"
                        style={{
                          color: isModalResolved ? '#047857' : '#0f172a',
                          background: isModalResolved ? '#ecfdf5' : '#ffffff',
                          border: isModalResolved ? '1px solid #a7f3d0' : '1px solid #cbd5e1',
                          padding: '3px 9px',
                          fontSize: '12.5px',
                          fontWeight: 700,
                        }}
                      >
                        {getStatusLabel('ticket', viewingTicket.status)}
                      </span>
                    );
                  })()}
                </div>

                <div className="ticket-desc-meta-item">
                  <span className="ticket-desc-meta-label">Assigned:</span>
                  <span
                    className="ticket-assigned-status"
                    style={{
                      color: viewingTicket.assignedTo ? '#0f172a' : '#475569',
                      background: '#ffffff',
                      border: '1px solid #cbd5e1',
                      padding: '3px 9px',
                      fontSize: '12.5px',
                      borderRadius: '6px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      fontWeight: 700,
                    }}
                  >
                    <span
                      className="ticket-status-dot"
                      style={{
                        background: viewingTicket.assignedTo ? '#10b981' : '#94a3b8',
                      }}
                    />
                    {viewingTicket.assignedTo
                      ? `Assigned (${viewingTicket.assignedTo})`
                      : 'Not Assigned'}
                  </span>
                </div>

                {viewingTicket.assignedAt && (
                  <div className="ticket-desc-meta-item">
                    <span className="ticket-desc-meta-label">Assigned At:</span>
                    <span>{formatDate(viewingTicket.assignedAt)}</span>
                  </div>
                )}

                {viewingTicket.assignedToId && (
                  <div className="ticket-desc-meta-item">
                    <span className="ticket-desc-meta-label">Last Employee Activity:</span>
                    <span>
                      {viewingTicket.last_employee_action_at
                        ? `${formatDate(viewingTicket.last_employee_action_at)}${
                            viewingTicket.last_employee_action_type
                              ? ` (${viewingTicket.last_employee_action_type})`
                              : ''
                          }`
                        : 'No employee action yet'}
                    </span>
                  </div>
                )}

                {(viewingTicket.client || viewingTicket.customer) && (
                  <div className="ticket-desc-meta-item">
                    <span className="ticket-desc-meta-label">Client:</span>
                    <span>
                      {viewingTicket.client || viewingTicket.customer}
                      {viewingTicket.clientCode && (
                        <span
                          style={{
                            marginLeft: 6,
                            padding: '1px 7px',
                            borderRadius: 999,
                            background: '#eef2ff',
                            color: '#3730a3',
                            fontSize: '11px',
                            fontWeight: 700,
                          }}
                        >
                          {viewingTicket.clientCode}
                        </span>
                      )}
                    </span>
                  </div>
                )}

                {(viewingTicket.clientMobile || viewingTicket.customerMobile) && (
                  <div className="ticket-desc-meta-item">
                    <span className="ticket-desc-meta-label">Mobile:</span>
                    <button
                      type="button"
                      className="ticket-client-phone"
                      title={`Contact ${viewingTicket.client || viewingTicket.customer || 'client'} (${viewingTicket.clientMobile || viewingTicket.customerMobile})`}
                      onClick={() =>
                        setContactDialog({
                          name: viewingTicket.client || viewingTicket.customer || 'Client',
                          phone: viewingTicket.clientMobile || viewingTicket.customerMobile,
                          email: viewingTicket.clientEmail || viewingTicket.customerEmail || viewingTicket.email || '',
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
                      >
                        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                      </svg>
                      <span>{viewingTicket.clientMobile || viewingTicket.customerMobile}</span>
                    </button>
                  </div>
                )}

                {(viewingTicket.clientEmail || viewingTicket.customerEmail || viewingTicket.email) && (
                  <div className="ticket-desc-meta-item">
                    <span className="ticket-desc-meta-label">Email:</span>
                    <a
                      href={`mailto:${viewingTicket.clientEmail || viewingTicket.customerEmail || viewingTicket.email}`}
                      className="ticket-client-email"
                      title={`Send email to ${viewingTicket.client || viewingTicket.customer || 'client'} (${viewingTicket.clientEmail || viewingTicket.customerEmail || viewingTicket.email})`}
                      aria-label={`Send email to ${viewingTicket.client || viewingTicket.customer || 'client'} at ${viewingTicket.clientEmail || viewingTicket.customerEmail || viewingTicket.email}`}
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
                      <span>{viewingTicket.clientEmail || viewingTicket.customerEmail || viewingTicket.email}</span>
                    </a>
                  </div>
                )}
              </div>

              <div className="ticket-desc-body">
                <label className="ticket-desc-label">Description</label>
                <div className="ticket-desc-text">
                  {viewingTicket.description || 'No description provided.'}
                </div>

                {/* Conditional Transaction Details if ticket was raised with transaction info */}
                {(viewingTicket.transactionId || viewingTicket.amount) && (
                  <div style={{ marginTop: '12px', background: '#f8fafc', padding: '14px 16px', borderRadius: '10px', border: '1.5px solid #cbd5e1' }}>
                    <div style={{ fontWeight: 700, fontSize: '13.5px', color: '#0f172a', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                        <rect width="20" height="14" x="2" y="5" rx="2" />
                        <line x1="2" x2="22" y1="10" y2="10" />
                      </svg>
                      <span>Transaction & Payment Details</span>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '10px 16px', fontSize: '13.5px' }}>
                      {viewingTicket.transactionId && (
                        <div>
                          <span style={{ color: '#475569', fontWeight: 600 }}>Txn / UTR: </span>
                          <strong style={{ color: '#0f172a', fontWeight: 700 }}>{viewingTicket.transactionId}</strong>
                        </div>
                      )}
                      {viewingTicket.amount !== undefined && viewingTicket.amount !== null && viewingTicket.amount !== '' && (
                        <div>
                          <span style={{ color: '#475569', fontWeight: 600 }}>Amount: </span>
                          <strong style={{ color: '#0f172a', fontWeight: 700 }}>₹{Number(viewingTicket.amount).toLocaleString('en-IN')}</strong>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Optional Screenshot Attachment (only render safe base64 image Data URIs) */}
                {typeof viewingTicket.screenshot === 'string' &&
                  /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(viewingTicket.screenshot.trim()) && (
                  <div style={{ marginTop: '12px' }}>
                    <label className="ticket-desc-label">Attachment / Screenshot</label>
                    <div style={{ marginTop: '6px' }}>
                      <a
                        href={viewingTicket.screenshot.trim()}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Click to view full image in a new tab"
                        style={{ display: 'inline-block' }}
                      >
                        <img
                          src={viewingTicket.screenshot.trim()}
                          alt="Ticket Attachment Preview"
                          style={{
                            maxWidth: '100%',
                            maxHeight: '200px',
                            borderRadius: '6px',
                            border: '1px solid #cbd5e1',
                            objectFit: 'contain',
                            display: 'block',
                          }}
                        />
                      </a>
                    </div>
                  </div>
                )}

                <TicketCommentsPanel
                  ticketId={viewingTicket.id}
                  canManage={canManageTicket(viewingTicket)}
                  isAdmin={isAdmin}
                />
              </div>
            </div>

            <div className="ticket-dialog-actions ticket-view-dialog-actions">
              <button
                type="button"
                className="ticket-view-logs-btn"
                onClick={() => {
                  const t = viewingTicket;
                  setViewingTicket(null);
                  setViewingLogsTicket(t);
                }}
                title="View complete audit & change logs for this ticket"
              >
                <TicketIcon type="log" />
                <span>View Ticket Logs</span>
              </button>

              <button
                type="button"
                className="ticket-view-close-btn"
                onClick={() => setViewingTicket(null)}
              >
                Close
              </button>
            </div>
          </section>
        </div>
      )}

      {/* ═══════════════════════════════════════
          TICKET LOGS POP-UP DIALOG
      ═══════════════════════════════════════ */}
      {viewingLogsTicket && (
        <TicketLogsDialog
          ticket={viewingLogsTicket}
          onClose={() => setViewingLogsTicket(null)}
        />
      )}

      {/* ═══════════════════════════════════════
          TRANSFER TICKET POP-UP DIALOG (EMPLOYEE)
      ═══════════════════════════════════════ */}
      {transferringTicket && (
        <TransferTicketDialog
          ticket={transferringTicket}
          employees={employees}
          onClose={() => setTransferringTicket(null)}
        />
      )}

      {/* ═══════════════════════════════════════
          ASK ADMIN FOR HELP POP-UP DIALOG (EMPLOYEE)
      ═══════════════════════════════════════ */}
      {askAdminTicket && (
        <AskAdminDialog
          ticket={askAdminTicket}
          onClose={() => setAskAdminTicket(null)}
        />
      )}

      {/* ═══════════════════════════════════════
          ASK EMPLOYEE POP-UP DIALOG (ADMIN)
      ═══════════════════════════════════════ */}
      {askEmployeeTicket && (
        <AskEmployeeDialog
          ticket={askEmployeeTicket}
          employees={employees}
          onClose={() => setAskEmployeeTicket(null)}
        />
      )}

      {/* ═══════════════════════════════════════
          CONTACT CLIENT POP-UP DIALOG
      ═══════════════════════════════════════ */}
      <ContactClientDialog
        contact={contactDialog}
        onClose={() => setContactDialog(null)}
      />
    </div>
  );
}
