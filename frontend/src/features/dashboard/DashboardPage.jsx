import RoundedSelect from '../../components/RoundedSelect.jsx';
import { Component, useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';

import {
  clearToken,
  getToken,
  changePassword,
  changePin,
} from '../auth/authApi.js';
import { API_BASE } from '../../config/api.js';
import TicketManagementPage, {
  buildPayload,
  TicketIcon,
  TicketFormFields,
  CreateTicketDialog,
  INITIAL_FORM,
} from '../tickets/TicketManagementPage.jsx';
import ContactClientDialog from '../tickets/ContactClientDialog.jsx';
import TicketLogsDialog from '../tickets/TicketLogsDialog.jsx';
import TransferTicketDialog from '../tickets/TransferTicketDialog.jsx';
import AskAdminDialog from '../tickets/AskAdminDialog.jsx';
import AskEmployeeDialog from '../tickets/AskEmployeeDialog.jsx';
import TicketCommentsPanel from '../tickets/TicketCommentsPanel.jsx';
import { createRealtimeSocket } from '../../utils/socketClient.js';
import DeleteConfirmDialog from '../../components/DeleteConfirmDialog.jsx';
import TablePagination from '../../components/TablePagination.jsx';
import AppLoader from '../../components/AppLoader.jsx';
import viewAllPeekCat from '../../assets/view-all-peek-cat.png';
import {
  validateTicketFields,
  validateChangePasswordForm,
  validateChangePinForm,
  firstErrorMessage,
} from '../../utils/formValidation.js';
import { handleFormEnterKeyDown } from '../../utils/formNavigation.js';
import {
  getMastersSubTabFromPath,
} from '../masters/mastersConfig.js';
import {
  getExtrasSubTabFromPath,
} from '../extras/extrasConfig.js';
import { useMasterStatuses } from '../masters/useMasterStatuses.js';
import { useMasterCategories } from '../masters/useMasterCategories.js';

const loadEmployeeListPage = () => import('../employees/EmployeeListPage.jsx');
const loadCreateEmployeePage = () => import('../employees/CreateEmployeePage.jsx');
const loadClientManagementPage = () => import('../clients/ClientManagementPage.jsx');
const loadAnalyticsPage = () => import('./AnalyticsPage.jsx');
const loadMastersPage = () => import('../masters/MastersPage.jsx');
const loadExtrasPage = () => import('../extras/ExtrasPage.jsx');
const loadNotificationSettingsPage = () => import('../notifications/NotificationSettingsPage.jsx');
const loadAdminProfilePage = () => import('./AdminProfilePage.jsx');
const loadMyPerformancePage = () => import('./MyPerformancePage.jsx');

const EmployeeListPage = lazy(loadEmployeeListPage);
const CreateEmployeePage = lazy(loadCreateEmployeePage);
const ClientManagementPage = lazy(loadClientManagementPage);
const AnalyticsPage = lazy(loadAnalyticsPage);
const MastersPage = lazy(loadMastersPage);
const ExtrasPage = lazy(loadExtrasPage);
const NotificationSettingsPage = lazy(loadNotificationSettingsPage);
const AdminProfilePage = lazy(loadAdminProfilePage);
const MyPerformancePage = lazy(loadMyPerformancePage);

const TAB_CHUNK_LOADERS = {
  employees: loadEmployeeListPage,
  'create-employee': loadCreateEmployeePage,
  clients: loadClientManagementPage,
  masters: loadMastersPage,
  extras: loadExtrasPage,
  'notification-settings': loadNotificationSettingsPage,
  profile: loadAdminProfilePage,
  'employee-analytics': loadAnalyticsPage,
  'client-analytics': loadAnalyticsPage,
  'my-performance': loadMyPerformancePage,
};

function prefetchTabChunk(tabKey) {
  const loader = TAB_CHUNK_LOADERS[tabKey];
  if (loader) {
    loader().catch(() => {});
  }
}
import '../../styles/TicketManagementPage.css';
import '../../styles/DashboardPage.css';

/* ─────────────────────────────────────────────
   Helpers
───────────────────────────────────────────── */

async function safeReadJson(res) {
  const text = await res.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return { error: text && !text.includes('<!DOCTYPE') ? text : `Request failed (${res.status})` };
  }
}

function initials(name = '') {
  return name
    .split(' ')
    .map((word) => word[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

function formatNotifTime(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (isNaN(date.getTime())) return '';
  const now = new Date();
  const diffSec = Math.floor((now.getTime() - date.getTime()) / 1000);
  if (diffSec < 45) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 172800) return 'Yesterday';
  return date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatExactNotifDateTime(isoString) {
  if (!isoString) return 'No activity yet';
  const date = new Date(isoString);
  if (isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function EyeIcon({ visible }) {
  if (visible) {
    return (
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
        <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    );
  }

  return (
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
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  );
}

function TransferNotificationLogo({ size = 20, className = 'db-notif-icon' }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  );
}

function WhatsAppNotificationLogo({ size = 19, className = 'db-notif-icon' }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
    </svg>
  );
}

function EmailNotificationLogo({ size = 19, className = 'db-notif-icon' }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="2" y="4" width="20" height="16" rx="2" />
      <polyline points="22,6 12,13 2,6" />
    </svg>
  );
}

/* ─────────────────────────────────────────────
   Priority styles
───────────────────────────────────────────── */

const PRIORITY_ORDER = {
  high: 1,
  medium: 2,
  low: 3,
};

const PRIORITY_STYLE = {
  high: {
    bg: '#ffffff',
    color: '#dc2626',
    dot: '#dc2626',
    borderColor: '#fecaca',
    fontWeight: 600,
  },

  medium: {
    bg: '#ffffff',
    color: '#334155',
    dot: '#94a3b8',
    borderColor: '#e2e8f0',
    fontWeight: 500,
  },

  low: {
    bg: '#ffffff',
    color: '#334155',
    dot: '#94a3b8',
    borderColor: '#e2e8f0',
    fontWeight: 500,
  },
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

function isTicketAssignedToUser(ticket, user) {
  const userId = String(user?.id ?? '').trim();
  if (!userId || user?.role !== 'employee') return false;
  return [ticket?.assignedToId, ticket?.assignedEmployeeId].some(
    (id) => id !== null && id !== undefined && String(id).trim() === userId
  );
}

function canManageTicket(ticket, user) {
  if (user?.role === 'admin') return true;
  const userId = String(user?.id ?? '').trim();
  if (!userId || user?.role !== 'employee') return false;
  return (
    isTicketAssignedToUser(ticket, user) ||
    (ticket?.createdById !== null &&
      ticket?.createdById !== undefined &&
      String(ticket.createdById).trim() === userId)
  );
}

function canEditTicketFields(ticket, user) {
  return user?.role === 'admin' || isTicketUnassigned(ticket) || canManageTicket(ticket, user);
}

function canUseTicketActions(ticket, user) {
  return (
    canManageTicket(ticket, user) ||
    (user?.role === 'employee' && isTicketUnassigned(ticket))
  );
}

/* ─────────────────────────────────────────────
   Main navigation
───────────────────────────────────────────── */

const NAV = [
  {
    key: 'dashboard',
    label: 'Dashboard',
    icon: (
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      >
        <rect x="3" y="3" width="7" height="9" />
        <rect x="14" y="3" width="7" height="5" />
        <rect x="14" y="12" width="7" height="9" />
        <rect x="3" y="16" width="7" height="5" />
      </svg>
    ),
  },
];

function getActiveTabFromPath(pathname = '') {
  const p = pathname.toLowerCase();
  if (p.includes('/employees/create')) return 'create-employee';
  if (p.includes('/my-performance')) return 'my-performance';
  if (p.includes('/employees')) return 'employees';
  if (p.includes('/client-analytics')) return 'client-analytics';
  if (p.includes('/employee-analytics') || p === '/analytics' || p.startsWith('/analytics/')) return 'employee-analytics';
  if (p.includes('/clients')) return 'clients';
  if (p.includes('/tickets')) return 'tickets';
  if (p.includes('/masters')) return 'masters';
  if (p.includes('/notification-settings')) return 'notification-settings';
  if (p.includes('/extras')) return 'extras';
  if (p.includes('/profile')) return 'profile';
  return 'dashboard';
}

/* ─────────────────────────────────────────────
   Dashboard Page
───────────────────────────────────────────── */

class PageRenderBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unable to load this section.',
    };
  }

  componentDidUpdate(prevProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="db-card"
          style={{ padding: 28, textAlign: 'center', marginTop: 12 }}
          role="alert"
        >
          <div style={{ fontSize: 16, fontWeight: 700, color: '#0f172a', marginBottom: 6 }}>
            This section could not be displayed
          </div>
          <div style={{ fontSize: 13.5, color: '#64748b', marginBottom: 16 }}>
            {this.state.errorMessage}
          </div>
          <button
            type="button"
            className="ticket-view-btn"
            onClick={() => window.location.reload()}
          >
            Reload Page
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function DashboardPage({
  user,
  onLogout,
  onUserUpdate,
}) {
  const isAdmin = user?.role === 'admin';
  const isEmployee = user?.role === 'employee';

  const navigate = useNavigate();
  const location = useLocation();

  /* ── Navigation state synchronized with browser URL & history ── */

  const active = getActiveTabFromPath(location.pathname);
  const mastersSubTab = getMastersSubTabFromPath(location.pathname);
  const extrasSubTab = getExtrasSubTabFromPath(location.pathname);
  const isMobileMoreActive = [
    'masters',
    'extras',
    'notification-settings',
    'employee-analytics',
    'client-analytics',
    'my-performance',
  ].includes(active);
  const mobileNavCount = isAdmin ? 5 : 4;
  const mobileActiveIndex = isMobileMoreActive
    ? mobileNavCount - 1
    : active === 'dashboard'
      ? 0
      : isAdmin && (active === 'employees' || active === 'create-employee')
        ? 1
        : active === 'clients'
          ? (isAdmin ? 2 : 1)
          : active === 'tickets'
            ? (isAdmin ? 3 : 2)
            : -1;

  function setActive(targetTab, subTab = 'category') {
    let targetPath = '/dashboard';
    if (targetTab === 'employees') targetPath = '/employees';
    else if (targetTab === 'create-employee') targetPath = '/employees/create';
    else if (targetTab === 'employee-analytics') targetPath = '/employee-analytics';
    else if (targetTab === 'client-analytics') targetPath = '/client-analytics';
    else if (targetTab === 'clients') targetPath = '/clients';
    else if (targetTab === 'tickets') targetPath = '/tickets';
    else if (targetTab === 'my-performance') targetPath = '/my-performance';
    else if (targetTab === 'masters') targetPath = `/masters/${subTab || 'category'}`;
    else if (targetTab === 'notification-settings') targetPath = '/notification-settings';
    else if (targetTab === 'extras') targetPath = `/extras/${subTab || 'whatsapp'}`;
    else if (targetTab === 'profile') targetPath = '/profile';

    if (location.pathname.toLowerCase() !== targetPath.toLowerCase()) {
      navigate(targetPath);
    }
  }

  // Normalize root path to /dashboard, bare /masters to /masters/category, and bare /extras to /extras/whatsapp
  useEffect(() => {
    const lowerPath = location.pathname.toLowerCase();
    if (location.pathname === '/') {
      navigate('/dashboard', { replace: true });
    } else if (lowerPath === '/masters' || lowerPath === '/masters/') {
      navigate('/masters/category', { replace: true });
    } else if (lowerPath === '/extras' || lowerPath === '/extras/') {
      navigate('/extras/whatsapp', { replace: true });
    }
  }, [location.pathname, navigate]);

  // Prevent non-admin access to admin tabs
  useEffect(() => {
    if (user && user.role !== 'employee' && active === 'my-performance') {
      navigate('/dashboard', { replace: true });
    } else if (user && user.role !== 'admin') {
      if (
        active === 'employees' ||
        active === 'create-employee' ||
        active === 'employee-analytics' ||
        active === 'client-analytics' ||
        active === 'masters' ||
        active === 'notification-settings' ||
        active === 'extras'
      ) {
        navigate('/dashboard', { replace: true });
      }
    }
  }, [user, active, navigate]);

  const [employeesOpen, setEmployeesOpen] = useState(false);
  const [showLogoutDialog, setShowLogoutDialog] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const logoutTimerRef = useRef(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const mobileMoreButtonRef = useRef(null);
  const mobileMoreCloseButtonRef = useRef(null);
  const [contactDialog, setContactDialog] = useState(null);
  const mainRef = useRef(null);

  function closeMobileMore() {
    setMobileMoreOpen(false);
    mobileMoreButtonRef.current?.focus();
  }

  useEffect(() => {
    setMobileMoreOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileMoreOpen) return undefined;

    mobileMoreCloseButtonRef.current?.focus();

    function handleMobileMoreKeyDown(event) {
      if (event.key === 'Escape') {
        setMobileMoreOpen(false);
        mobileMoreButtonRef.current?.focus();
        return;
      }

      if (event.key !== 'Tab') return;

      const dialog = document.querySelector('.db-mobile-more-sheet');
      const focusable = dialog?.querySelectorAll('button:not(:disabled)');
      if (!focusable?.length) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', handleMobileMoreKeyDown);
    return () => document.removeEventListener('keydown', handleMobileMoreKeyDown);
  }, [mobileMoreOpen]);

  useEffect(() => {
    if (mainRef.current && mainRef.current.scrollTop > 0) {
      mainRef.current.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [active, location.pathname]);

  useEffect(() => {
    if (navigator?.connection?.saveData) return undefined;
    const warmKeys = isAdmin
      ? [
          'clients',
          'employees',
          'masters',
          'extras',
          'notification-settings',
          'employee-analytics',
          'profile',
        ]
      : ['clients', 'my-performance'];
    const warmChunks = () => {
      warmKeys.forEach((key) => prefetchTabChunk(key));
    };
    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      const idleId = window.requestIdleCallback(warmChunks, { timeout: 2000 });
      return () => window.cancelIdleCallback(idleId);
    }
    const timer = window.setTimeout(warmChunks, 800);
    return () => window.clearTimeout(timer);
  }, [isAdmin]);

  /* ── Dashboard ticket pagination ── */
  const [ticketPageSize, setTicketPageSize] = useState(10);
  const [selectedStatPage, setSelectedStatPage] = useState(1);
  const [unassignedPage, setUnassignedPage] = useState(1);
  const [openPage, setOpenPage] = useState(1);

  /* ── User dropdown & change password modal state ── */
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [pwdFieldErrors, setPwdFieldErrors] = useState({});
  const [passwordSuccess, setPasswordSuccess] = useState('');

  /* ── Change PIN modal state ── */
  const [showPinModal, setShowPinModal] = useState(false);
  const [pinCurrentPassword, setPinCurrentPassword] = useState('');
  const [newPinValue, setNewPinValue] = useState('');
  const [confirmPinValue, setConfirmPinValue] = useState('');
  const [pinLoading, setPinLoading] = useState(false);
  const [pinError, setPinError] = useState('');
  const [pinFieldErrors, setPinFieldErrors] = useState({});
  const [pinSuccess, setPinSuccess] = useState('');
  const userDropdownRef = useRef(null);

  useEffect(() => {
    function handleClickOutside(event) {
      if (userDropdownRef.current && !userDropdownRef.current.contains(event.target)) {
        setUserMenuOpen(false);
      }
    }
    if (userMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [userMenuOpen]);

  function resetPasswordForm() {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setShowCurrentPassword(false);
    setShowNewPassword(false);
    setShowConfirmPassword(false);
    setPasswordError('');
    setPwdFieldErrors({});
    setPasswordSuccess('');
  }

  async function handleChangePassword(e) {
    e.preventDefault();
    setPasswordError('');
    setPasswordSuccess('');

    const errs = validateChangePasswordForm({
      currentPassword,
      newPassword,
      confirmPassword,
    });
    if (Object.keys(errs).length > 0) {
      setPwdFieldErrors(errs);
      setPasswordError(firstErrorMessage(errs));
      return;
    }
    setPwdFieldErrors({});

    try {
      setPasswordLoading(true);
      await changePassword({
        currentPassword: currentPassword.trim(),
        newPassword: newPassword.trim(),
      });

      resetPasswordForm();
      setShowPasswordModal(false);
    } catch (err) {
      setPasswordError(err.message || 'Failed to change password.');
    } finally {
      setPasswordLoading(false);
    }
  }

  function resetPinForm() {
    setPinCurrentPassword('');
    setNewPinValue('');
    setConfirmPinValue('');
    setPinError('');
    setPinFieldErrors({});
    setPinSuccess('');
  }

  async function handleChangePin(e) {
    e.preventDefault();
    setPinError('');
    setPinSuccess('');

    const errs = validateChangePinForm({
      currentPassword: pinCurrentPassword,
      newPin: newPinValue,
      confirmPin: confirmPinValue,
    });
    if (Object.keys(errs).length > 0) {
      setPinFieldErrors(errs);
      setPinError(firstErrorMessage(errs));
      return;
    }
    setPinFieldErrors({});

    try {
      setPinLoading(true);
      await changePin({
        currentPassword: pinCurrentPassword.trim(),
        newPin: newPinValue.trim(),
      });
      resetPinForm();
      setShowPinModal(false);
    } catch (err) {
      setPinError(err.message || 'Failed to update PIN.');
    } finally {
      setPinLoading(false);
    }
  }

  /* ── Ticket state ── */

  const [tickets, setTickets] = useState([]);
  const [employees, setEmployees] = useState([]);
  const { ticketStatuses, getStatusLabel } = useMasterStatuses();
  const {
    categoryNames: masterCategoryNames,
    loadedFromApi: masterCategoriesLoaded,
    loadError: masterCategoriesLoadError,
  } = useMasterCategories();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [resolvingId, setResolvingId] = useState(null);
  const [noticeMessage, setNoticeMessage] = useState('');
  const [viewingLogsTicket, setViewingLogsTicket] = useState(null);
  const [transferringTicket, setTransferringTicket] = useState(null);
  const [askAdminTicket, setAskAdminTicket] = useState(null);
  const [askEmployeeTicket, setAskEmployeeTicket] = useState(null);
  const [selectedStat, setSelectedStat] = useState(null);

  useEffect(() => {
    setSelectedStatPage(1);
    setUnassignedPage(1);
    setOpenPage(1);
  }, [ticketPageSize, selectedStat]);

  const [viewingTicket, setViewingTicket] = useState(null);
  const [editingTicket, setEditingTicket] = useState(null);
  const [savingTicket, setSavingTicket] = useState(false);
  const [editActionError, setEditActionError] = useState('');
  const [editFieldErrors, setEditFieldErrors] = useState({});

  const [ticketToDelete, setTicketToDelete] = useState(null);
  const [deletingTicket, setDeletingTicket] = useState(false);
  const [deleteActionError, setDeleteActionError] = useState('');
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [creatingTicket, setCreatingTicket] = useState(false);
  const [ticketForm, setTicketForm] = useState(INITIAL_FORM);
  const [createFieldErrors, setCreateFieldErrors] = useState({});
  const [createFormError, setCreateFormError] = useState('');

  /* ── Notifications state (topbar notification logos with counts) ── */
  const [notifications, setNotifications] = useState([]);
  const [unreadNotifCount, setUnreadNotifCount] = useState(0);
  const [notifMenuOpen, setNotifMenuOpen] = useState(false);

  const [whatsappNotifications, setWhatsappNotifications] = useState([]);
  const [whatsappUnreadCount, setWhatsappUnreadCount] = useState(0);
  const [waMenuOpen, setWaMenuOpen] = useState(false);

  const [emailNotifications, setEmailNotifications] = useState([]);
  const [emailUnreadCount, setEmailUnreadCount] = useState(0);
  const [emailMenuOpen, setEmailMenuOpen] = useState(false);

  const [activeMobileNotifModal, setActiveMobileNotifModal] = useState(null);
  const notifDropdownRef = useRef(null);
  const waDropdownRef = useRef(null);
  const emailDropdownRef = useRef(null);
  const notifsInFlightRef = useRef(false);
  const lastNotifsFingerprintRef = useRef('');

  const fetchNotifications = useCallback(async (isBackground = false) => {
    if (isBackground && (notifsInFlightRef.current || document.visibilityState !== 'visible')) {
      return;
    }
    notifsInFlightRef.current = true;
    try {
      const token = getToken();
      if (!token) return;
      const res = await fetch(`${API_BASE}/notifications`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      if (res.status === 401 || res.status === 403) {
        const text = await res.text().catch(() => '');
        if (res.status === 401 || /inactive/i.test(text)) {
          clearToken();
          window.dispatchEvent(new CustomEvent('ri-auth-expired'));
          return;
        }
      }
      if (!res.ok) return;
      const text = await res.text();
      if (isBackground && text && text === lastNotifsFingerprintRef.current) {
        return;
      }
      lastNotifsFingerprintRef.current = text;

      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = null;
      }
      if (data && Array.isArray(data.notifications)) {
        setNotifications(data.notifications);
        setUnreadNotifCount(
          typeof data.unreadCount === 'number' ? data.unreadCount : 0
        );
      }
      if (data && Array.isArray(data.whatsappNotifications)) {
        setWhatsappNotifications(data.whatsappNotifications);
        setWhatsappUnreadCount(
          typeof data.whatsappUnreadCount === 'number' ? data.whatsappUnreadCount : 0
        );
      }
      if (data && Array.isArray(data.emailNotifications)) {
        setEmailNotifications(data.emailNotifications);
        setEmailUnreadCount(
          typeof data.emailUnreadCount === 'number' ? data.emailUnreadCount : 0
        );
      }
    } catch (err) {
      console.error('Fetch notifications error:', err);
    } finally {
      notifsInFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (user) {
      fetchNotifications(false);
      const interval = setInterval(() => fetchNotifications(true), 10000);

      const handleNotifUpdate = () => {
        fetchNotifications(false);
      };
      const handleStorage = (e) => {
        if (e.key === 'ri_desk_notif_sync') {
          fetchNotifications();
        }
      };

      window.addEventListener('notifications-updated', handleNotifUpdate);
      window.addEventListener('tickets-updated', handleNotifUpdate);
      window.addEventListener('storage', handleStorage);

      return () => {
        clearInterval(interval);
        window.removeEventListener('notifications-updated', handleNotifUpdate);
        window.removeEventListener('tickets-updated', handleNotifUpdate);
        window.removeEventListener('storage', handleStorage);
      };
    }
  }, [user, fetchNotifications]);

  useEffect(() => {
    function handleClickOutside(event) {
      if (
        notifDropdownRef.current &&
        !notifDropdownRef.current.contains(event.target)
      ) {
        setNotifMenuOpen(false);
      }
      if (
        waDropdownRef.current &&
        !waDropdownRef.current.contains(event.target)
      ) {
        setWaMenuOpen(false);
      }
      if (
        emailDropdownRef.current &&
        !emailDropdownRef.current.contains(event.target)
      ) {
        setEmailMenuOpen(false);
      }
    }
    if (notifMenuOpen || waMenuOpen || emailMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [notifMenuOpen, waMenuOpen, emailMenuOpen]);

  async function handleMarkNotifRead(notifId, e, channel = null) {
    if (e) {
      e.stopPropagation();
    }
    if (channel === 'whatsapp') {
      setWhatsappNotifications((prev) =>
        prev.map((n) => (n.id === notifId ? { ...n, read: true } : n))
      );
      setWhatsappUnreadCount((prev) => Math.max(0, prev - 1));
    } else if (channel === 'email') {
      setEmailNotifications((prev) =>
        prev.map((n) => (n.id === notifId ? { ...n, read: true } : n))
      );
      setEmailUnreadCount((prev) => Math.max(0, prev - 1));
    } else {
      setNotifications((prev) =>
        prev.map((n) => (n.id === notifId ? { ...n, read: true } : n))
      );
      setUnreadNotifCount((prev) => Math.max(0, prev - 1));
    }

    try {
      const token = getToken();
      if (!token) return;
      await fetch(`${API_BASE}/notifications/${notifId}/read`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      lastNotifsFingerprintRef.current = '';
    } catch (err) {
      console.error('Mark notification read error:', err);
    }
  }

  async function handleMarkAllNotifsRead(channel = null) {
    if (channel === 'whatsapp') {
      setWhatsappNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      setWhatsappUnreadCount(0);
    } else if (channel === 'email') {
      setEmailNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      setEmailUnreadCount(0);
    } else {
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      setUnreadNotifCount(0);
    }

    try {
      const token = getToken();
      if (!token) return;
      await fetch(`${API_BASE}/notifications/mark-all-read`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(channel ? { channel } : {}),
      });
      lastNotifsFingerprintRef.current = '';
    } catch (err) {
      console.error('Mark all read error:', err);
    }
  }

  async function handleNotificationClick(notif, channel = null) {
    if (!notif.read) {
      handleMarkNotifRead(notif.id, null, channel);
    }
    setNotifMenuOpen(false);
    setWaMenuOpen(false);
    setEmailMenuOpen(false);

    if (notif.type === 'mobile_notification') {
      setActiveMobileNotifModal(notif);
      return;
    }

    if (!notif.ticketId) {
      return;
    }

    if (notif.type === 'ticket_inactivity_alert') {
      navigate(`/tickets?ticket=${encodeURIComponent(notif.ticketId)}`);
      return;
    }

    let targetTicket = tickets.find(
      (t) => String(t.id) === String(notif.ticketId)
    );

    try {
      const token = getToken();
      if (token) {
        const res = await fetch(
          `${API_BASE}/tickets/${notif.ticketId}`,
          {
            headers: { Authorization: `Bearer ${token}` },
          }
        );
        if (res.ok) {
          const data = await safeReadJson(res);
          if (data && data.ticket) {
            targetTicket = data.ticket;
          }
        }
      }
    } catch (err) {
      console.error('Fetch ticket details error:', err);
    }

    if (targetTicket) {
      setViewingLogsTicket(targetTicket);
    }
  }

  const openViewTicket = useCallback(async (ticket) => {
    if (!ticket) return;
    setViewingTicket(ticket);
    const token = getToken();
    if (!token || !ticket.id) return;
    try {
      const res = await fetch(`${API_BASE}/tickets/${encodeURIComponent(ticket.id)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const data = await safeReadJson(res);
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

  /* ── Auto-dismiss notice ── */

  useEffect(() => {
    if (!noticeMessage) return;
    const timer = setTimeout(() => setNoticeMessage(''), 2000);
    return () => clearTimeout(timer);
  }, [noticeMessage]);

  /* ─────────────────────────────────────────────
     Fetch tickets
  ───────────────────────────────────────────── */

  useEffect(() => {
    let isMounted = true;
    let inFlight = false;
    let lastTicketsRaw = '';

    async function fetchTickets(isBackground = false) {
      if (isBackground && (inFlight || document.visibilityState !== 'visible')) {
        return;
      }
      inFlight = true;
      try {
        if (!isBackground) {
          setLoading(true);
        }

        const res = await fetch(
          `${API_BASE}/tickets`,
          {
            headers: {
              Authorization: `Bearer ${getToken()}`,
            },
          }
        );

        const text = await res.text();
        if (res.status === 401 || (res.status === 403 && /inactive/i.test(text))) {
          clearToken();
          window.dispatchEvent(new CustomEvent('ri-auth-expired'));
          return;
        }
        if (isBackground && res.ok && text && text === lastTicketsRaw) {
          return;
        }

        let data = {};
        try {
          data = text ? JSON.parse(text) : {};
        } catch {
          data = {};
        }

        if (!res.ok) {
          throw new Error(
            data.error || 'Failed to load tickets.'
          );
        }

        lastTicketsRaw = text;
        if (isMounted) {
          const nextTickets = data.tickets || [];
          setTickets(nextTickets);
          setViewingTicket((prev) =>
            prev ? nextTickets.find((t) => String(t.id) === String(prev.id)) || prev : null
          );
        }
      } catch (err) {
        if (isMounted && !isBackground) {
          setError(err.message);
        }
      } finally {
        inFlight = false;
        if (isMounted && !isBackground) {
          setLoading(false);
        }
      }
    }

    async function fetchEmployees() {
      try {
        let res = await fetch(`${API_BASE}/tickets/employees?includeInactive=true`, {
          headers: { Authorization: `Bearer ${getToken()}` },
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.employees)) {
            if (isMounted) setEmployees(data.employees);
            return;
          }
        }
        res = await fetch(`${API_BASE}/users`, {
          headers: { Authorization: `Bearer ${getToken()}` },
        });
        if (res.ok) {
          const data = await res.json();
          const empList = Array.isArray(data.users)
            ? data.users.filter((u) => u.role === 'employee')
            : Array.isArray(data)
            ? data.filter((u) => u.role === 'employee')
            : [];
          if (isMounted) setEmployees(empList);
        }
      } catch (err) {
        // silent fallback
      }
    }

    fetchTickets(false);
    fetchEmployees();

    // Poll tickets smoothly when tab is active (local mutations sync instantly via events)
    const interval = setInterval(() => {
      fetchTickets(true);
    }, 2000);

    function handleFastSync() {
      fetchTickets(true);
      fetchEmployees();
    }

    function handleStorageSync(event) {
      if (event?.key && event.key !== 'tickets_last_sync') {
        return;
      }
      handleFastSync();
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
    window.addEventListener('storage', handleStorageSync);

    let channel = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel('ri_desk_tickets_sync');
        channel.addEventListener('message', handleFastSync);
      }
    } catch {}

    const socket = createRealtimeSocket(getToken());
    if (socket) {
      socket.on('ticket:created', handleFastSync);
      socket.on('ticket:updated', handleFastSync);
      socket.on('ticket:comment', handleFastSync);
      socket.on('ticket:deleted', handleFastSync);
    }

    return () => {
      isMounted = false;
      clearInterval(interval);
      if (socket) {
        socket.disconnect();
      }
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', handleFastSync);
      window.removeEventListener('tickets-updated', handleFastSync);
      window.removeEventListener('employees-updated', handleFastSync);
      window.removeEventListener('storage', handleStorageSync);
      if (channel) {
        try {
          channel.removeEventListener('message', handleFastSync);
          channel.close();
        } catch {}
      }
    };
  }, []);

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

  /* ─────────────────────────────────────────────
     Logout
  ───────────────────────────────────────────── */

  function handleConfirmLogout() {
    if (logoutTimerRef.current) return;

    const completeLogout = () => {
      logoutTimerRef.current = null;
      setShowLogoutDialog(false);
      clearToken();

      if (onLogout) {
        onLogout();
      }

      navigate('/login', { replace: true });
    };

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      completeLogout();
      return;
    }

    setIsLoggingOut(true);
    logoutTimerRef.current = window.setTimeout(completeLogout, 300);
  }

  function handleCancelLogout() {
    if (logoutTimerRef.current) return;
    setShowLogoutDialog(false);
  }

  useEffect(() => {
    return () => {
      if (logoutTimerRef.current) {
        window.clearTimeout(logoutTimerRef.current);
        logoutTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        if (showLogoutDialog && !logoutTimerRef.current) setShowLogoutDialog(false);
        if (mobileMenuOpen) setMobileMenuOpen(false);
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showLogoutDialog, mobileMenuOpen]);

  useEffect(() => {
    function handleResize() {
      if (window.innerWidth > 768) {
        setMobileMenuOpen(false);
      }
    }

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  /* ─────────────────────────────────────────────
     Dashboard tickets & Statistics
     (Clicking any stat card shows that list; otherwise shows unassigned open tickets)
  ───────────────────────────────────────────── */

  const openStatTickets = tickets.filter(
    (ticket) => ticket.status !== 'resolved'
  );

  const resolvedStatTickets = tickets.filter(
    (ticket) => ticket.status === 'resolved'
  );

  const highStatTickets = openStatTickets.filter(
    (ticket) => ticket.priority === 'high'
  );

  const mediumStatTickets = openStatTickets.filter(
    (ticket) => ticket.priority === 'medium'
  );

  const lowStatTickets = openStatTickets.filter(
    (ticket) => ticket.priority === 'low'
  );

  function sortDescending(a, b) {
    const timeA = new Date(a.createdAt || 0).getTime();
    const timeB = new Date(b.createdAt || 0).getTime();
    if (!isNaN(timeA) && !isNaN(timeB) && timeB !== timeA) {
      return timeB - timeA;
    }
    return String(b.id || '').localeCompare(String(a.id || ''), undefined, {
      numeric: true,
    });
  }

  const unassignedOpenTickets = tickets
    .filter((ticket) => {
      if (ticket.status === 'resolved') return false;
      return isTicketUnassigned(ticket);
    })
    .sort(sortDescending);

  // Open tickets slab only includes assigned open tickets so unassigned tickets are not duplicated
  const openTicketsDescending = openStatTickets
    .filter((ticket) => !isTicketUnassigned(ticket))
    .sort(sortDescending);

  const allOpenTicketsDescending = openStatTickets.slice().sort(sortDescending);

  const selectedStatTickets =
    selectedStat === 'open'
      ? allOpenTicketsDescending
      : selectedStat === 'high'
      ? highStatTickets.slice().sort(sortDescending)
      : selectedStat === 'medium'
      ? mediumStatTickets.slice().sort(sortDescending)
      : selectedStat === 'low'
      ? lowStatTickets.slice().sort(sortDescending)
      : selectedStat === 'resolved'
      ? resolvedStatTickets.slice().sort(sortDescending)
      : [];

  /* ─────────────────────────────────────────────
     Dashboard statistics
  ───────────────────────────────────────────── */

  const STAT_CARDS = [
    {
      key: 'open',
      label: 'Open Tickets',
      num: openStatTickets.length,
      accent: '#4f46e5',
      bg: '#f5f3ff',
      border: '#c7d2fe',
    },
    {
      key: 'high',
      label: 'High Priority',
      num: highStatTickets.length,
      accent: '#e11d48',
      bg: '#fff1f2',
      border: '#fecdd3',
    },
    {
      key: 'medium',
      label: 'Medium Priority',
      num: mediumStatTickets.length,
      accent: '#d97706',
      bg: '#fffbeb',
      border: '#fde68a',
    },
    {
      key: 'low',
      label: 'Low Priority',
      num: lowStatTickets.length,
      accent: '#059669',
      bg: '#ecfdf5',
      border: '#a7f3d0',
    },
    {
      key: 'resolved',
      label: 'Resolved Tickets',
      num: resolvedStatTickets.length,
      accent: '#0891b2',
      bg: '#ecfeff',
      border: '#a5f3fc',
    },
  ];

  /* ─────────────────────────────────────────────
     Inline ticket updates handler (Category, Priority, Status, Assignment)
  ───────────────────────────────────────────── */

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

    setTickets((previous) =>
      previous.map((t) =>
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
                    resolvedBy: willBeResolved ? (user?.name || t.assignedTo) : null,
                    resolvedById: willBeResolved ? user?.id : null,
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
    if (field === 'status') {
      setResolvingId(ticket.id);
    }

    try {
      const res = await fetch(
        `${API_BASE}/tickets/${encodeURIComponent(ticket.id)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${getToken()}`,
          },
          body: JSON.stringify({ [field]: value }),
        }
      );

      const data = await safeReadJson(res);
      if (!res.ok) {
        throw new Error(data.error || `Failed to update ${field}.`);
      }

      if (data.ticket) {
        setTickets((previous) =>
          previous.map((t) => (t.id === ticket.id ? { ...t, ...data.ticket } : t))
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

      setNoticeMessage(
        field === 'status' && value === 'resolved'
          ? `✓ Ticket #${ticket.id}: Status changed from "${oldFormatted}" to "Resolved" (${instantResolution}).`
          : `✓ Ticket #${ticket.id}: ${fieldTitle} changed from "${oldFormatted}" to "${newFormatted}".`
      );
    } catch (err) {
      setTickets((previous) =>
        previous.map((t) =>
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
      setError(err.message || `Failed to update ${field}.`);
    } finally {
      if (field === 'status') {
        setResolvingId(null);
      }
    }
  }

  /* ---------- Create Ticket Modal Handlers ---------- */
  function updateTicketForm(field, value) {
    setTicketForm((previous) => ({ ...previous, [field]: value }));
    if (createFieldErrors[field]) {
      setCreateFieldErrors((prev) => ({ ...prev, [field]: '' }));
    }
    if (createFormError) setCreateFormError('');
  }

  function openCreateDialog() {
    setTicketForm({
      ...INITIAL_FORM,
      category: '',
      status: '',
    });
    setCreateFieldErrors({});
    setCreateFormError('');
    setShowCreateDialog(true);
  }

  function closeCreateDialog() {
    if (creatingTicket) return;
    setShowCreateDialog(false);
    setCreateFieldErrors({});
    setCreateFormError('');
  }

  async function handleCreateTicket(event) {
    event.preventDefault();
    setCreateFormError('');

    const errs = validateTicketFields(ticketForm);
    if (Object.keys(errs).length > 0) {
      setCreateFieldErrors(errs);
      setCreateFormError(firstErrorMessage(errs));
      return;
    }
    setCreateFieldErrors({});

    try {
      setCreatingTicket(true);
      const token = getToken();
      if (!token) {
        throw new Error('Authentication required. Please log in again.');
      }

      const response = await fetch(`${API_BASE}/tickets`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(buildPayload(ticketForm)),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'Failed to create ticket.');
      }

      setShowCreateDialog(false);
      setTicketForm(INITIAL_FORM);

      if (data.ticket) {
        setTickets((prev) => [
          data.ticket,
          ...prev.filter((t) => String(t.id) !== String(data.ticket.id)),
        ]);
      }

      setNoticeMessage(
        data.ticket?.id
          ? `✓ Ticket #${data.ticket.id} created successfully.`
          : '✓ Ticket created successfully.'
      );
      broadcastTicketsSync(data.ticket);
      if (data.notification) {
        window.dispatchEvent(
          new CustomEvent('notifications-updated', { detail: data.notification })
        );
      }
    } catch (err) {
      setCreateFormError(err.message || 'Failed to create ticket.');
    } finally {
      setCreatingTicket(false);
    }
  }

  /* ---------- Edit Ticket Modal Handlers ---------- */
  function openEditTicket(ticket) {
    setEditActionError('');
    setEditFieldErrors({});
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
    setEditActionError('');
  }

  function updateEditingTicket(field, value) {
    setEditingTicket((previous) => ({ ...previous, [field]: value }));
    if (editFieldErrors[field]) {
      setEditFieldErrors((prev) => ({ ...prev, [field]: '' }));
    }
    if (editActionError) setEditActionError('');
  }

  async function handleUpdateTicket(event) {
    event.preventDefault();
    if (!editingTicket) return;

    setEditActionError('');

    const fieldsOnly = !isAdmin && !canManageTicket(editingTicket, user);
    if (!fieldsOnly) {
      const errs = validateTicketFields(editingTicket);
      if (Object.keys(errs).length > 0) {
        setEditFieldErrors(errs);
        setEditActionError(firstErrorMessage(errs));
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
      const optimisticUpdate = {
        ...(fieldsOnly
          ? payload
          : {
              ...editingTicket,
              ...payload,
              assignedTo: matchedEmployee ? matchedEmployee.name : null,
            }),
      };

      setTickets((prev) =>
        prev.map((t) => (t.id === editingTicket.id ? { ...t, ...optimisticUpdate } : t))
      );

      const response = await fetch(
        `${API_BASE}/tickets/${encodeURIComponent(editingTicket.id)}`,
        {
          method: fieldsOnly ? 'PATCH' : 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${getToken()}`,
          },
          body: JSON.stringify(payload),
        }
      );

      const data = await safeReadJson(response);
      if (!response.ok) {
        throw new Error(data.error || 'Failed to update ticket.');
      }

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

      closeEditTicket();
      await fetchTickets(true);
      setNoticeMessage(`✓ Ticket #${editingTicket.id} updated successfully.`);
    } catch (err) {
      setEditActionError(err.message || 'Failed to update ticket.');
    } finally {
      setSavingTicket(false);
    }
  }

  /* ---------- Delete Ticket Modal Handlers ---------- */
  function openDeleteTicket(ticket) {
    setDeleteActionError('');
    setTicketToDelete(ticket);
  }

  function closeDeleteTicket() {
    if (deletingTicket) return;
    setTicketToDelete(null);
    setDeleteActionError('');
  }

  async function handleDeleteTicket() {
    if (!ticketToDelete) return;

    try {
      setDeletingTicket(true);
      setDeleteActionError('');

      const response = await fetch(
        `${API_BASE}/tickets/${encodeURIComponent(ticketToDelete.id)}`,
        {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${getToken()}`,
          },
        }
      );

      const data = await safeReadJson(response);
      if (!response.ok) {
        throw new Error(data.error || 'Failed to delete ticket.');
      }

      setTickets((prev) => prev.filter((t) => t.id !== ticketToDelete.id));

      broadcastTicketsSync({ id: ticketToDelete.id, deleted: true });

      closeDeleteTicket();
    } catch (err) {
      setDeleteActionError(err.message || 'Failed to delete ticket.');
    } finally {
      setDeletingTicket(false);
    }
  }

  function renderTicketTable(ticketList, emptyText, currentPage = 1, onPageChange = null) {
    if (loading) {
      return (
        <div style={{ padding: 32, textAlign: 'center', color: '#94a3b8' }}>
          Loading tickets…
        </div>
      );
    }
    if (error) {
      return (
        <div style={{ padding: 24, textAlign: 'center', color: '#e11d48' }}>
          {error}
        </div>
      );
    }
    if (!ticketList || ticketList.length === 0) {
      const isUnassigned = typeof emptyText === 'string' && emptyText.toLowerCase().includes('unassigned');
      return (
        <div className="db-empty-state">
          <div className="db-empty-icon-box">
            {isUnassigned ? (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                <polyline points="22 4 12 14.01 9 11.01" />
              </svg>
            ) : (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect width="20" height="14" x="2" y="5" rx="2" />
                <line x1="2" x2="22" y1="10" y2="10" />
              </svg>
            )}
          </div>
          <div className="db-empty-title">
            {isUnassigned ? 'No Unassigned Tickets' : 'No Tickets to Display'}
          </div>
          <div className="db-empty-subtext">
            {isUnassigned
              ? ''
              : typeof emptyText === 'string'
              ? emptyText.replace(/^[✓•\s]+/, '')
              : 'There are currently no tickets matching this view.'}
          </div>
        </div>
      );
    }

    const effectiveSize = ticketPageSize;
    const totalPages = Math.max(1, Math.ceil(ticketList.length / effectiveSize));
    const safePage = Math.min(Math.max(1, currentPage), totalPages);
    const startIndex = (safePage - 1) * effectiveSize;
    const displayedTickets = ticketList.slice(startIndex, startIndex + effectiveSize);

    return (
      <>
        <div className="db-table-scroll">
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
                <th style={{ width: 105, textAlign: 'center' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {displayedTickets.map((ticket) => {
              const isResolved = ticket.status === 'resolved';
              const isNew = !isResolved && isTicketNew(ticket.createdAt, ticket.status);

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
                  className={`${isResolved ? 'db-row-resolved' : ''} ${isNew ? 'db-row-new' : ''}`.trim()}
                >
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
                            <RoundedSelect
                              className="ticket-row-badge-select"
                              disabled={!canEditTicketFields(ticket, user)}
                              style={{
                                color: '#334155',
                                backgroundColor: '#ffffff',
                                borderColor: '#e2e8f0',
                                fontWeight: 500,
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
                            </RoundedSelect>
                          </>
                        );
                      })()}
                    </div>
                  </td>

                  <td>
                    <div className="ticket-row-cell-wrap">
                      <RoundedSelect
                        className="ticket-row-badge-select"
                        disabled={!canEditTicketFields(ticket, user)}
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
                        <option value="low" style={{ color: '#334155' }}>● Low</option>
                        <option value="medium" style={{ color: '#334155' }}>● Medium</option>
                        <option value="high" style={{ color: '#dc2626', fontWeight: 600 }}>● High</option>
                      </RoundedSelect>
                    </div>
                  </td>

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
                            <RoundedSelect
                              className={`ticket-row-badge-select${
                                isStatusResolved ? ' is-resolved' : ''
                              }`}
                              disabled={!canEditTicketFields(ticket, user)}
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
                            </RoundedSelect>
                          );
                        })()
                      )}
                    </div>
                  </td>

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

                  <td>
                    {isAdmin ? (
                      <div className="ticket-row-cell-wrap">
                        <RoundedSelect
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
                          title="Assign Employee"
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
                        </RoundedSelect>
                      </div>
                    ) : (
                      <span>{ticket.assignedTo || 'Unassigned'}</span>
                    )}
                  </td>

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
                      {canUseTicketActions(ticket, user) && (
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
                          disabled={!isTicketAssignedToUser(ticket, user)}
                          title={
                            isTicketAssignedToUser(ticket, user)
                              ? 'Transfer ticket'
                              : 'An administrator must assign this ticket before it can be transferred.'
                          }
                          aria-label={`Transfer ticket ${ticket.id} to another employee`}
                          onClick={() => setTransferringTicket(ticket)}
                          style={
                            isTicketAssignedToUser(ticket, user)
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
                      {canUseTicketActions(ticket, user) && (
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
        {onPageChange && (
          <TablePagination
            currentPage={safePage}
            totalPages={totalPages}
            onPageChange={onPageChange}
          />
        )}
      </>
    );
  }

  /* ─────────────────────────────────────────────
     Render
  ───────────────────────────────────────────── */

  return (
    <>
    <div className={`db-shell${isLoggingOut ? ' is-logging-out' : ''}`}>

      {/* ═══════════════════════════════════════
          TOPBAR
      ═══════════════════════════════════════ */}

      <div className="db-topbar">

        <button
          type="button"
          className="db-mobile-menu-btn"
          aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          onClick={() => setMobileMenuOpen((prev) => !prev)}
        >
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {mobileMenuOpen ? (
              <>
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </>
            ) : (
              <>
                <line x1="3" y1="12" x2="21" y2="12" />
                <line x1="3" y1="6" x2="21" y2="6" />
                <line x1="3" y1="18" x2="21" y2="18" />
              </>
            )}
          </svg>
        </button>

        <div className="db-brand">
          <img
            src="/img.jpg"
            className="db-brand-logo"
            alt="RI-Desk Logo"
            onError={(e) => {
              e.currentTarget.src = 'img.jpg';
            }}
          />

          <div className="db-brand-text">
            <div className="db-brand-title">
              <span className="db-brand-a">RI-</span>
              <span className="db-brand-b">Desk</span>
            </div>

            <div className="db-brand-slogan">
              One-stop Solution for all.
            </div>
          </div>
        </div>
        <div className="db-topbar-right">

          {/* ── WhatsApp Notification Icon with Count (Admin & Employees) ── */}
          {user && (
            <div className="db-notif-container" ref={waDropdownRef}>
              <button
                type="button"
                className={`db-notif-btn db-notif-btn-whatsapp ${waMenuOpen ? 'active' : ''} ${whatsappUnreadCount > 0 ? 'has-unread' : ''}`}
                onClick={() => {
                  setWaMenuOpen((prev) => !prev);
                  setEmailMenuOpen(false);
                  setNotifMenuOpen(false);
                }}
                aria-label="WhatsApp Notifications"
                aria-expanded={waMenuOpen}
                title={
                  whatsappUnreadCount > 0
                    ? `${whatsappUnreadCount} unread WhatsApp notification${whatsappUnreadCount > 1 ? 's' : ''}`
                    : 'WhatsApp Notifications'
                }
              >
                <WhatsAppNotificationLogo size={19} />
                {whatsappUnreadCount > 0 && (
                  <span className="db-notif-badge db-notif-badge-wa">
                    {whatsappUnreadCount > 99 ? '99+' : whatsappUnreadCount}
                  </span>
                )}
              </button>

              {waMenuOpen && (
                <div className="db-notif-dropdown" role="menu">
                  <div className="db-notif-header">
                    <div className="db-notif-header-title db-notif-header-with-tag">
                      <span>WhatsApp</span>
                      {whatsappUnreadCount > 0 && (
                        <span className="db-notif-channel-tag wa">{whatsappUnreadCount} new</span>
                      )}
                    </div>
                    {whatsappUnreadCount > 0 && (
                      <button
                        type="button"
                        className="db-notif-mark-all"
                        onClick={() => handleMarkAllNotifsRead('whatsapp')}
                      >
                        Mark all read
                      </button>
                    )}
                  </div>

                  <div className="db-notif-list">
                    {whatsappNotifications.length === 0 ? (
                      <div className="db-notif-empty">
                        <div className="db-notif-empty-title">No WhatsApp notifications</div>
                        <div className="db-notif-empty-desc">
                          Incoming WhatsApp alerts and queries will appear here.
                        </div>
                      </div>
                    ) : (
                      whatsappNotifications.map((notif) => (
                        <div
                          key={notif.id}
                          className={`db-notif-item ${!notif.read ? 'unread unread-wa' : ''}`}
                          onClick={() => handleNotificationClick(notif, 'whatsapp')}
                          role="menuitem"
                          tabIndex={0}
                        >
                          <div className="db-notif-item-body">
                            <div className="db-notif-item-title">
                              <strong>{notif.senderName || 'Team Member'}</strong>
                              {notif.ticketId ? (
                                <>
                                  {' '}via WhatsApp on{' '}
                                  <span className="db-notif-ticket-id">
                                    #{notif.ticketNumber || notif.ticketId}
                                  </span>
                                </>
                              ) : (
                                <> — {notif.title || 'WhatsApp Alert'}</>
                              )}
                            </div>
                            {notif.message && (
                              <div className="db-notif-item-desc">{notif.message}</div>
                            )}
                            <div className="db-notif-item-meta">
                              {notif.clientName ? `${notif.clientName} • ` : ''}
                              {formatNotifTime(notif.createdAt)}
                            </div>
                          </div>
                          {!notif.read && (
                            <span className="db-notif-dot wa" title="Unread" />
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ── Email Notification Icon with Count (Admin & Employees) ── */}
          {user && (
            <div className="db-notif-container" ref={emailDropdownRef}>
              <button
                type="button"
                className={`db-notif-btn db-notif-btn-email ${emailMenuOpen ? 'active' : ''} ${emailUnreadCount > 0 ? 'has-unread' : ''}`}
                onClick={() => {
                  setEmailMenuOpen((prev) => !prev);
                  setWaMenuOpen(false);
                  setNotifMenuOpen(false);
                }}
                aria-label="Email Notifications"
                aria-expanded={emailMenuOpen}
                title={
                  emailUnreadCount > 0
                    ? `${emailUnreadCount} unread Email notification${emailUnreadCount > 1 ? 's' : ''}`
                    : 'Email Notifications'
                }
              >
                <EmailNotificationLogo size={19} />
                {emailUnreadCount > 0 && (
                  <span className="db-notif-badge db-notif-badge-email">
                    {emailUnreadCount > 99 ? '99+' : emailUnreadCount}
                  </span>
                )}
              </button>

              {emailMenuOpen && (
                <div className="db-notif-dropdown" role="menu">
                  <div className="db-notif-header">
                    <div className="db-notif-header-title db-notif-header-with-tag">
                      <span>Email</span>
                      {emailUnreadCount > 0 && (
                        <span className="db-notif-channel-tag email">{emailUnreadCount} new</span>
                      )}
                    </div>
                    {emailUnreadCount > 0 && (
                      <button
                        type="button"
                        className="db-notif-mark-all"
                        onClick={() => handleMarkAllNotifsRead('email')}
                      >
                        Mark all read
                      </button>
                    )}
                  </div>

                  <div className="db-notif-list">
                    {emailNotifications.length === 0 ? (
                      <div className="db-notif-empty">
                        <div className="db-notif-empty-title">No Email notifications</div>
                        <div className="db-notif-empty-desc">
                          Incoming email alerts and queries will appear here.
                        </div>
                      </div>
                    ) : (
                      emailNotifications.map((notif) => (
                        <div
                          key={notif.id}
                          className={`db-notif-item ${!notif.read ? 'unread unread-email' : ''}`}
                          onClick={() => handleNotificationClick(notif, 'email')}
                          role="menuitem"
                          tabIndex={0}
                        >
                          <div className="db-notif-item-body">
                            <div className="db-notif-item-title">
                              <strong>{notif.senderName || 'Team Member'}</strong>
                              {notif.ticketId ? (
                                <>
                                  {' '}via Email on{' '}
                                  <span className="db-notif-ticket-id">
                                    #{notif.ticketNumber || notif.ticketId}
                                  </span>
                                </>
                              ) : (
                                <> — {notif.title || 'Email Alert'}</>
                              )}
                            </div>
                            {notif.message && (
                              <div className="db-notif-item-desc">{notif.message}</div>
                            )}
                            <div className="db-notif-item-meta">
                              {notif.clientName ? `${notif.clientName} • ` : ''}
                              {formatNotifTime(notif.createdAt)}
                            </div>
                          </div>
                          {!notif.read && (
                            <span className="db-notif-dot email" title="Unread" />
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ── Notification Bell Logo with Count (Employees & Admin) ── */}
          {user && (
            <div className="db-notif-container" ref={notifDropdownRef}>
              <button
                type="button"
                className={`db-notif-btn ${notifMenuOpen ? 'active' : ''} ${unreadNotifCount > 0 ? 'has-unread' : ''}`}
                onClick={() => {
                  setNotifMenuOpen((prev) => !prev);
                  setWaMenuOpen(false);
                  setEmailMenuOpen(false);
                }}
                aria-label="Notifications"
                aria-expanded={notifMenuOpen}
                title={
                  unreadNotifCount > 0
                    ? `${unreadNotifCount} unread notification${unreadNotifCount > 1 ? 's' : ''}`
                    : 'Notifications'
                }
              >
                <TransferNotificationLogo size={21} />
                {unreadNotifCount > 0 && (
                  <span className="db-notif-badge">
                    {unreadNotifCount > 99 ? '99+' : unreadNotifCount}
                  </span>
                )}
              </button>

              {notifMenuOpen && (
                <div className="db-notif-dropdown" role="menu">
                  <div className="db-notif-header">
                    <div className="db-notif-header-title">
                      <span>Notifications</span>
                    </div>
                    {unreadNotifCount > 0 && (
                      <button
                        type="button"
                        className="db-notif-mark-all"
                        onClick={() => handleMarkAllNotifsRead(null)}
                      >
                        Mark all read
                      </button>
                    )}
                  </div>

                  <div className="db-notif-list">
                    {notifications.length === 0 ? (
                      <div className="db-notif-empty">
                        <div className="db-notif-empty-title">No notifications</div>
                        <div className="db-notif-empty-desc">
                          Ticket assignments, transfers &amp; alerts will appear here.
                        </div>
                      </div>
                    ) : (
                      notifications.map((notif) => {
                        const isMobile = notif.type === 'mobile_notification';
                        const isAssigned = notif.type === 'ticket_assigned';
                        const isComment = notif.type === 'ticket_comment';
                        const isInactivityAlert = notif.type === 'ticket_inactivity_alert';
                        return (
                          <div
                            key={notif.id}
                            className={`db-notif-item ${!notif.read ? 'unread' : ''} ${
                              isInactivityAlert ? 'inactivity-alert' : ''
                            }`.trim()}
                            onClick={() => handleNotificationClick(notif)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleNotificationClick(notif);
                              }
                            }}
                            role="menuitem"
                            tabIndex={0}
                          >
                            <div className="db-notif-item-body">
                              {isInactivityAlert ? (
                                <>
                                  <div className="db-notif-item-title">
                                    <span className="db-notif-alert-pill">24h+ Inactive</span>{' '}
                                    <span className="db-notif-ticket-id">
                                      #{notif.ticketNumber || notif.ticketId}
                                    </span>{' '}
                                    <strong>{notif.ticketSubject || 'Support Ticket'}</strong>
                                  </div>
                                  <div className="db-notif-alert-details">
                                    <div>
                                      <strong>Employee:</strong>{' '}
                                      {notif.employeeName || 'Assigned Employee'}
                                      {notif.employeeMobile ? ` (${notif.employeeMobile})` : ''}
                                    </div>
                                    <div>
                                      <strong>Assigned:</strong>{' '}
                                      {formatExactNotifDateTime(notif.assignedAt)}
                                    </div>
                                    <div>
                                      <strong>Last Activity:</strong>{' '}
                                      {notif.lastEmployeeActionAt
                                        ? `${formatExactNotifDateTime(notif.lastEmployeeActionAt)}${
                                            notif.lastEmployeeActionType
                                              ? ` (${notif.lastEmployeeActionType})`
                                              : ''
                                          }`
                                        : 'No employee action yet'}
                                    </div>
                                    <div>
                                      <strong>Inactive Duration:</strong>{' '}
                                      <span className="db-notif-duration-val">
                                        {notif.inactivityDuration || '24h+'}
                                      </span>
                                    </div>
                                  </div>
                                  <div className="db-notif-item-meta">
                                    Alerted {formatNotifTime(notif.createdAt)} • Click to open ticket
                                  </div>
                                </>
                              ) : isMobile ? (
                                <>
                                  <div className="db-notif-item-title">
                                    <strong>{notif.title || 'Notification'}</strong>
                                  </div>
                                  <div className="db-notif-item-desc">
                                    {notif.message}
                                  </div>
                                  <div className="db-notif-item-meta">
                                    {notif.senderName || 'Admin'} • {formatNotifTime(notif.createdAt)}
                                  </div>
                                </>
                              ) : (
                                <>
                                  <div className="db-notif-item-title">
                                    {isAssigned ? (
                                      <>
                                        <strong>{notif.senderName || 'Admin'}</strong> assigned ticket{' '}
                                        <span className="db-notif-ticket-id">
                                          #{notif.ticketNumber || notif.ticketId}
                                        </span>{' '}
                                        to you
                                      </>
                                    ) : isComment ? (
                                      <>
                                        <strong>{notif.senderName || 'Client'}</strong> commented on ticket{' '}
                                        <span className="db-notif-ticket-id">
                                          #{notif.ticketNumber || notif.ticketId}
                                        </span>
                                      </>
                                    ) : (
                                      <>
                                        <strong>{notif.senderName || 'Team Member'}</strong> transferred ticket{' '}
                                        <span className="db-notif-ticket-id">
                                          #{notif.ticketNumber || notif.ticketId}
                                        </span>{' '}
                                        to you
                                      </>
                                    )}
                                  </div>
                                  {notif.ticketSubject && (
                                    <div className="db-notif-item-desc">
                                      Subject: {notif.ticketSubject}
                                    </div>
                                  )}
                                  {notif.workLeft && (
                                    <div className="db-notif-item-desc">
                                      Note: {notif.workLeft}
                                    </div>
                                  )}
                                  <div className="db-notif-item-meta">
                                    {formatNotifTime(notif.createdAt)}
                                  </div>
                                </>
                              )}
                            </div>
                            {!notif.read && (
                              <span className="db-notif-dot" title="Unread" />
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="db-user-dropdown-container" ref={userDropdownRef}>
            <button
              type="button"
              className={`db-user-pill ${userMenuOpen ? 'active' : ''}`}
              onClick={() => setUserMenuOpen((prev) => !prev)}
              aria-expanded={userMenuOpen}
              aria-haspopup="true"
              aria-label="Admin user menu"
            >
              <span className="db-avatar">
                {initials(user?.name)}
              </span>

              <span className="db-user-name">
                {user?.name || 'Admin User'}
              </span>

              <svg
                className={`db-user-chevron ${userMenuOpen ? 'open' : ''}`}
                width="14"
                height="14"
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

            {userMenuOpen && (
              <div className="db-user-dropdown-menu" role="menu">
                <div className="db-dropdown-header">
                  <div className="db-dropdown-user-info">
                    <span className="db-dropdown-name">{user?.name || 'Admin User'}</span>
                    <span className="db-dropdown-role-badge">
                      {user?.role ? user.role.toUpperCase() : 'ADMIN'}
                    </span>
                  </div>
                  {user?.mobileNumber && (
                    <span className="db-dropdown-subtext">{user.mobileNumber}</span>
                  )}
                </div>

                <div className="db-dropdown-divider" />

                <div className="db-dropdown-items">
                  {isAdmin && (
                    <button
                      type="button"
                      className="db-dropdown-item"
                      onMouseEnter={() => prefetchTabChunk('profile')}
                      onFocus={() => prefetchTabChunk('profile')}
                      onClick={() => {
                        setUserMenuOpen(false);
                        setActive('profile');
                      }}
                    >
                      <div className="db-dropdown-item-left">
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
                          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                          <circle cx="12" cy="7" r="4" />
                        </svg>
                        <span>Profile</span>
                      </div>
                      <svg
                        className="db-dropdown-item-arrow"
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
                        <polyline points="9 18 15 12 9 6" />
                      </svg>
                    </button>
                  )}

                  <button
                    type="button"
                    className="db-dropdown-item"
                    onClick={() => {
                      setUserMenuOpen(false);
                      resetPasswordForm();
                      setShowPasswordModal(true);
                    }}
                  >
                    <div className="db-dropdown-item-left">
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
                        <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                      </svg>
                      <span>Change Password</span>
                    </div>
                    <svg
                      className="db-dropdown-item-arrow"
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
                      <polyline points="9 18 15 12 9 6" />
                    </svg>
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      className="db-dropdown-item"
                      onClick={() => {
                        setUserMenuOpen(false);
                        resetPinForm();
                        setShowPinModal(true);
                      }}
                    >
                      <div className="db-dropdown-item-left">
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
                          <rect x="4" y="4" width="16" height="16" rx="2" />
                          <path d="M8 10h.01M12 10h.01M16 10h.01M8 14h.01M12 14h.01M16 14h.01" />
                        </svg>
                        <span>Change PIN</span>
                      </div>
                      <svg
                        className="db-dropdown-item-arrow"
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
                        <polyline points="9 18 15 12 9 6" />
                      </svg>
                    </button>
                  )}

                  <button
                    type="button"
                    className="db-dropdown-item db-dropdown-item-logout"
                    onClick={() => {
                      setUserMenuOpen(false);
                      setShowLogoutDialog(true);
                    }}
                  >
                    <div className="db-dropdown-item-left">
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
                        <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                        <polyline points="16 17 21 12 16 7" />
                        <line x1="21" y1="12" x2="9" y2="12" />
                      </svg>
                      <span>Log Out</span>
                    </div>
                    <svg
                      className="db-dropdown-item-arrow"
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
                      <polyline points="9 18 15 12 9 6" />
                    </svg>
                  </button>
                </div>
              </div>
            )}
          </div>

        </div>

      </div>

      {/* ═══════════════════════════════════════
          BODY
      ═══════════════════════════════════════ */}

      <div className="db-body">

        {/* Backdrop for mobile drawer */}
        {mobileMenuOpen && (
          <div
            className="db-sidebar-backdrop"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
        )}

        {/* ─────────────────────────────────────
            SIDEBAR
        ───────────────────────────────────── */}

        <div className={`db-sidebar ${mobileMenuOpen ? 'mobile-open' : ''}`}>

          {/* Mobile drawer header */}
          <div className="db-sidebar-mobile-header">
            <span className="db-sidebar-mobile-title">Navigation</span>
            <button
              type="button"
              className="db-sidebar-close-btn"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation menu"
            >
              ✕
            </button>
          </div>

          {/* Main navigation */}

          {NAV.map((item) => (
            <button
              key={item.key}
              className={`db-nav-item ${
                active === item.key ? 'active' : ''
              }`}
              onClick={() => {
                setActive(item.key);
                setMobileMenuOpen(false);
              }}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}

          {/* Admin-only Employees menu */}

          {isAdmin && (
            <button
              className={`db-nav-item ${
                active === 'employees' ||
                active === 'create-employee'
                  ? 'active'
                  : ''
              }`}
              onMouseEnter={() => {
                prefetchTabChunk('employees');
                prefetchTabChunk('create-employee');
              }}
              onFocus={() => prefetchTabChunk('employees')}
              onClick={() => {
                setActive('employees');
                setEmployeesOpen((prev) => !prev);
                setMobileMenuOpen(false);
              }}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
              <span>Employees</span>
            </button>
          )}

          {/* Client menu */}
          <button
            className={`db-nav-item ${
              active === 'clients' ? 'active' : ''
            }`}
            onMouseEnter={() => prefetchTabChunk('clients')}
            onFocus={() => prefetchTabChunk('clients')}
            onClick={() => {
              setActive('clients');
              setMobileMenuOpen(false);
            }}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 21h18" />
              <path d="M5 21V7l8-4v18" />
              <path d="M19 21V11l-6-3" />
              <path d="M9 9h1" />
              <path d="M9 13h1" />
              <path d="M9 17h1" />
            </svg>
            <span>Clients</span>
          </button>

          {/* Tickets menu (available to both Admin and Employee) */}
          <button
            className={`db-nav-item ${
              active === 'tickets' ? 'active' : ''
            }`}
            onClick={() => {
              setActive('tickets');
              setMobileMenuOpen(false);
            }}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M4 4h16v16H4z" />
              <path d="M8 9h8M8 13h8M8 17h5" />
            </svg>
            <span>Tickets</span>
          </button>

          {isEmployee && (
            <button
              type="button"
              className={`db-nav-item ${active === 'my-performance' ? 'active' : ''}`}
              onMouseEnter={() => prefetchTabChunk('my-performance')}
              onFocus={() => prefetchTabChunk('my-performance')}
              onClick={() => {
                setActive('my-performance');
                setMobileMenuOpen(false);
              }}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M3 3v18h18" />
                <path d="M7 14l4-4 3 3 6-7" />
              </svg>
              <span>Analytics</span>
            </button>
          )}

          {/* Admin-only Masters menu */}
          {isAdmin && (
            <button
              type="button"
              className={`db-nav-item ${
                active === 'masters' ? 'active' : ''
              }`}
              onMouseEnter={() => prefetchTabChunk('masters')}
              onFocus={() => prefetchTabChunk('masters')}
              onClick={() => {
                setActive('masters', mastersSubTab);
                setMobileMenuOpen(false);
              }}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <ellipse cx="12" cy="5" rx="9" ry="3" />
                <path d="M3 5v14a9 3 0 0 0 18 0V5" />
                <path d="M3 12a9 3 0 0 0 18 0" />
              </svg>
              <span>Masters</span>
            </button>
          )}

          {/* Admin-only Extras menu */}
          {isAdmin && (
            <button
              type="button"
              className={`db-nav-item ${
                active === 'extras' ? 'active' : ''
              }`}
              onMouseEnter={() => prefetchTabChunk('extras')}
              onFocus={() => prefetchTabChunk('extras')}
              onClick={() => {
                setActive('extras', extrasSubTab);
                setMobileMenuOpen(false);
              }}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="2" y="7" width="20" height="5" />
                <line x1="12" y1="22" x2="12" y2="7" />
                <path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z" />
                <path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z" />
              </svg>
              <span>Extras</span>
            </button>
          )}

          {/* Admin-only Notification Settings section */}
          {isAdmin && (
            <div className="db-nav-group">
              <button
                type="button"
                className={`db-nav-item ${
                  active === 'notification-settings' ? 'active' : ''
                }`}
                onMouseEnter={() => prefetchTabChunk('notification-settings')}
                onFocus={() => prefetchTabChunk('notification-settings')}
                onClick={() => {
                  setActive('notification-settings');
                  setMobileMenuOpen(false);
                }}
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                  <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                </svg>
                <span>Notifications</span>
              </button>
            </div>
          )}

          {isAdmin && (
            <button
              className={`db-nav-item ${
                active === 'employee-analytics' || active === 'client-analytics' ? 'active' : ''
              }`}
              onMouseEnter={() => prefetchTabChunk('employee-analytics')}
              onFocus={() => prefetchTabChunk('employee-analytics')}
              onClick={() => {
                setActive('employee-analytics');
                setMobileMenuOpen(false);
              }}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M3 3v18h18" />
                <path d="m19 9-5 5-4-4-5 5" />
              </svg>
              <span>Analytics</span>
            </button>
          )}
        </div>

        <button
          type="button"
          className={`db-mobile-more-backdrop${mobileMoreOpen ? ' is-open' : ''}`}
          onClick={closeMobileMore}
          aria-label="Close More navigation"
          aria-hidden={!mobileMoreOpen}
          tabIndex={mobileMoreOpen ? 0 : -1}
        />
        <section
          className={`db-mobile-more-sheet${mobileMoreOpen ? ' is-open' : ''}`}
          id="db-mobile-more-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="db-mobile-more-title"
          aria-hidden={!mobileMoreOpen}
        >
              <div className="db-mobile-more-header">
                <h2 id="db-mobile-more-title">More</h2>
                <button
                  type="button"
                  className="db-mobile-more-close"
                  ref={mobileMoreCloseButtonRef}
                  onClick={closeMobileMore}
                  aria-label="Close More navigation"
                >
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    aria-hidden="true"
                  >
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>
              <nav className="db-mobile-more-links" aria-label="More navigation">
                {isAdmin ? (
                  <>
                    <button
                      type="button"
                      className={`db-mobile-more-link ${active === 'masters' ? 'active' : ''}`}
                      onClick={() => {
                        setActive('masters', mastersSubTab);
                        closeMobileMore();
                      }}
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <ellipse cx="12" cy="5" rx="9" ry="3" />
                        <path d="M3 5v14a9 3 0 0 0 18 0V5" />
                        <path d="M3 12a9 3 0 0 0 18 0" />
                      </svg>
                      <span>Masters</span>
                    </button>
                    <button
                      type="button"
                      className={`db-mobile-more-link ${
                        active === 'employee-analytics' || active === 'client-analytics' ? 'active' : ''
                      }`}
                      onClick={() => {
                        setActive('employee-analytics');
                        closeMobileMore();
                      }}
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M3 3v18h18" />
                        <path d="m19 9-5 5-4-4-5 5" />
                      </svg>
                      <span>Analytics</span>
                    </button>
                    <button
                      type="button"
                      className={`db-mobile-more-link ${active === 'notification-settings' ? 'active' : ''}`}
                      onClick={() => {
                        setActive('notification-settings');
                        closeMobileMore();
                      }}
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                      </svg>
                      <span>Notifications</span>
                    </button>
                    <button
                      type="button"
                      className={`db-mobile-more-link ${active === 'extras' ? 'active' : ''}`}
                      onClick={() => {
                        setActive('extras', extrasSubTab);
                        closeMobileMore();
                      }}
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <rect x="2" y="7" width="20" height="5" />
                        <line x1="12" y1="22" x2="12" y2="7" />
                        <path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z" />
                        <path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z" />
                      </svg>
                      <span>Extras</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className={`db-mobile-more-link ${active === 'my-performance' ? 'active' : ''}`}
                    onClick={() => {
                      setActive('my-performance');
                      closeMobileMore();
                    }}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M3 3v18h18" />
                      <path d="M7 14l4-4 3 3 6-7" />
                    </svg>
                    <span>Analytics</span>
                  </button>
                )}
              </nav>
            </section>

        <nav className="db-mobile-bottom-nav" aria-label="Primary navigation">
          <span
            className="db-mobile-nav-indicator"
            aria-hidden="true"
            style={{
              width: `calc((100% - 12px) / ${mobileNavCount})`,
              transform: `translate3d(${Math.max(mobileActiveIndex, 0) * 100}%, 0, 0)`,
              opacity: mobileActiveIndex >= 0 ? 1 : 0,
            }}
          />
          <button
            type="button"
            className={`db-mobile-nav-item ${active === 'dashboard' ? 'active' : ''}`}
            onClick={() => setActive('dashboard')}
            aria-current={active === 'dashboard' ? 'page' : undefined}
          >
            <span className="db-mobile-nav-icon">{NAV[0].icon}</span>
            <span>Dashboard</span>
          </button>
          {isAdmin && (
            <button
              type="button"
              className={`db-mobile-nav-item ${
                active === 'employees' || active === 'create-employee' ? 'active' : ''
              }`}
              onClick={() => setActive('employees')}
              aria-current={
                active === 'employees' || active === 'create-employee' ? 'page' : undefined
              }
            >
              <span className="db-mobile-nav-icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                  <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
              </span>
              <span>Employees</span>
            </button>
          )}
          <button
            type="button"
            className={`db-mobile-nav-item ${active === 'clients' ? 'active' : ''}`}
            onClick={() => setActive('clients')}
            aria-current={active === 'clients' ? 'page' : undefined}
          >
            <span className="db-mobile-nav-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 21h18" />
                <path d="M5 21V7l8-4v18" />
                <path d="M19 21V11l-6-3" />
                <path d="M9 9h1" />
                <path d="M9 13h1" />
                <path d="M9 17h1" />
              </svg>
            </span>
            <span>Clients</span>
          </button>
          <button
            type="button"
            className={`db-mobile-nav-item ${active === 'tickets' ? 'active' : ''}`}
            onClick={() => setActive('tickets')}
            aria-current={active === 'tickets' ? 'page' : undefined}
          >
            <span className="db-mobile-nav-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M4 4h16v16H4z" />
                <path d="M8 9h8M8 13h8M8 17h5" />
              </svg>
            </span>
            <span>Tickets</span>
          </button>
          <button
            type="button"
            className={`db-mobile-nav-item ${isMobileMoreActive ? 'active' : ''}`}
            ref={mobileMoreButtonRef}
            onClick={() => setMobileMoreOpen((open) => !open)}
            aria-expanded={mobileMoreOpen}
            aria-haspopup="dialog"
            aria-controls={mobileMoreOpen ? 'db-mobile-more-dialog' : undefined}
          >
            <span className="db-mobile-nav-icon">
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <circle cx="5" cy="12" r="1.8" />
                <circle cx="12" cy="12" r="1.8" />
                <circle cx="19" cy="12" r="1.8" />
              </svg>
            </span>
            <span>More</span>
          </button>
        </nav>

        {/* ─────────────────────────────────────
            MAIN CONTENT
        ───────────────────────────────────── */}

        <div className="db-main" ref={mainRef}>
          <PageRenderBoundary resetKey={`${active}:${location.pathname}`}>
          <div key={active} className="ri-page-enter">
          {active === 'my-performance' && isEmployee ? (
            <Suspense fallback={<AppLoader compact message="Loading My Performance" />}>
              <MyPerformancePage user={user} />
            </Suspense>
          ) : active === 'tickets' ? (
            <TicketManagementPage />
          ) : (active === 'employee-analytics' || active === 'client-analytics') && isAdmin ? (
            <Suspense fallback={<AppLoader compact message="Loading Analytics" />}>
              <AnalyticsPage
                activeMode={active === 'client-analytics' ? 'clients' : 'employees'}
                onModeChange={(nextMode) =>
                  setActive(nextMode === 'clients' ? 'client-analytics' : 'employee-analytics')
                }
              />
            </Suspense>
          ) : active === 'clients' ? (
            <Suspense fallback={<AppLoader compact message="Loading Clients" />}>
              <ClientManagementPage isAdmin={isAdmin} />
            </Suspense>
          ) : active === 'employees' && isAdmin ? (
            <Suspense fallback={<AppLoader compact message="Loading Employees" />}>
              <EmployeeListPage
                onCreateEmployee={() => setActive('create-employee')}
              />
            </Suspense>
          ) : active === 'create-employee' && isAdmin ? (
            <Suspense fallback={<AppLoader compact message="Loading Add Employee" />}>
              <CreateEmployeePage
                onBack={() => setActive('employees')}
              />
            </Suspense>
          ) : active === 'masters' && isAdmin ? (
            <Suspense fallback={<AppLoader compact message="Loading Masters" />}>
              <MastersPage
                activeSubTab={mastersSubTab}
                onSelectSubTab={(sub) => setActive('masters', sub)}
              />
            </Suspense>
          ) : active === 'notification-settings' && isAdmin ? (
            <Suspense fallback={<AppLoader compact message="Loading Notifications" />}>
              <NotificationSettingsPage
                onOpenExtras={(sub) => setActive('extras', sub)}
              />
            </Suspense>
          ) : active === 'extras' && isAdmin ? (
            <Suspense fallback={<AppLoader compact message="Loading Extras" />}>
              <ExtrasPage
                activeSubTab={extrasSubTab}
                onSelectSubTab={(sub) => setActive('extras', sub)}
              />
            </Suspense>
          ) : active === 'profile' && isAdmin ? (
            <Suspense fallback={<AppLoader compact message="Loading Profile" />}>
              <AdminProfilePage
                user={user}
                onProfileUpdated={(updatedProfile) => onUserUpdate?.(updatedProfile)}
              />
            </Suspense>
          ) : (

            /* Dashboard / Assigned Tickets page */
            <>
              <h1 className="db-page-title">
                {isEmployee ? 'Employee Dashboard' : 'Dashboard'}
              </h1>

              {/* ── Statistics (Clickable for anyone to view as a list) ── */}

              <div className="db-stat-grid" role="region" aria-label="Dashboard statistics overview">
                {STAT_CARDS.map((stat) => {
                  const isSelected = selectedStat === stat.key;
                  return (
                    <div
                      key={stat.key}
                      role="button"
                      tabIndex={0}
                      aria-pressed={isSelected}
                      aria-label={`${stat.label}: ${stat.num}. Click to view list.`}
                      title={`Click to view ${stat.label} list (${stat.num} tickets)`}
                      className={`db-stat-card db-stat-card-clickable ${isSelected ? 'active' : ''}`}
                      style={{
                        '--accent': stat.accent,
                        '--accent-bg': stat.bg,
                        '--accent-border': stat.border,
                      }}
                      onClick={() => {
                        setSelectedStat((prev) => (prev === stat.key ? null : stat.key));
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedStat((prev) => (prev === stat.key ? null : stat.key));
                        }
                      }}
                    >
                      <div className="db-stat-label">{stat.label}</div>
                      <div className="db-stat-num">{stat.num}</div>
                    </div>
                  );
                })}
              </div>

              {/* ── Single Common View All in Tickets + Rows Bar ── */}
              <div
                className="db-tickets-rows-header"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 12,
                  marginTop: 4,
                  marginBottom: 12,
                }}
              >
                <button
                  type="button"
                  className="db-view-all-tickets-btn"
                  onClick={() => setActive('tickets')}
                >
                  <span className="db-view-all-peek-clip" aria-hidden="true">
                    <img
                      src={viewAllPeekCat}
                      alt=""
                      className="db-view-all-peek-img"
                      draggable={false}
                    />
                  </span>
                  <span>View All in Tickets →</span>
                </button>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <label className="ticket-pagesize-label">
                    <span>Show:</span>
                    <RoundedSelect
                      className="ticket-pagesize-select"
                      value={ticketPageSize}
                      onChange={(e) => setTicketPageSize(Number(e.target.value))}
                      aria-label="Dashboard tickets shown per page"
                    >
                      <option value={10}>10</option>
                      <option value={25}>25</option>
                      <option value={50}>50</option>
                      <option value={100}>100</option>
                    </RoundedSelect>
                  </label>

                  {selectedStat && (
                    <button
                      type="button"
                      className="db-clear-filters-btn"
                      onClick={() => setSelectedStat(null)}
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {/* If a stat card is selected, show that specific list */}
              {selectedStat ? (
                <div className="db-card" style={{ marginBottom: 16 }}>
                  <div
                    style={{
                      padding: '16px 20px',
                      borderBottom: '1px solid #e2e8f0',
                      background: 'linear-gradient(90deg, #f8fafc 0%, #ffffff 100%)',
                      borderLeft: `4px solid ${
                        selectedStat === 'open'
                          ? '#4f46e5'
                          : selectedStat === 'high'
                          ? '#e11d48'
                          : selectedStat === 'medium'
                          ? '#d97706'
                          : selectedStat === 'low'
                          ? '#059669'
                          : '#0891b2'
                      }`,
                      borderRadius: '12px 12px 0 0',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 10,
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span style={{ fontSize: 16, fontWeight: 700, color: '#0f172a' }}>
                          {selectedStat === 'open'
                            ? 'Open Tickets List'
                            : selectedStat === 'high'
                            ? 'High Priority Tickets List'
                            : selectedStat === 'medium'
                            ? 'Medium Priority Tickets List'
                            : selectedStat === 'low'
                            ? 'Low Priority Tickets List'
                            : 'Resolved Tickets List'}
                        </span>
                        <span
                          style={{
                            background: selectedStat === 'high' ? '#fee2e2' : '#e0e7ff',
                            color: selectedStat === 'high' ? '#b91c1c' : '#3730a3',
                            border: `1px solid ${selectedStat === 'high' ? '#fca5a5' : '#c7d2fe'}`,
                            fontSize: 12,
                            fontWeight: 700,
                            padding: '2px 9px',
                            borderRadius: 9999,
                          }}
                        >
                          {selectedStatTickets.length} {selectedStatTickets.length === 1 ? 'ticket' : 'tickets'}
                        </span>
                      </div>
                      <span style={{ display: 'block', marginTop: 2, fontSize: 12.5, color: '#64748b' }}>
                        {selectedStat === 'open'
                          ? ''
                          : selectedStat === 'high'
                          ? ''
                          : selectedStat === 'medium'
                          ? ''
                          : selectedStat === 'low'
                          ? ''
                          : ''}
                      </span>
                    </div>
                  </div>

                  {renderTicketTable(
                    selectedStatTickets,
                    'No tickets found matching this list.',
                    selectedStatPage,
                    setSelectedStatPage
                  )}
                </div>
              ) : (
                /* Default Dashboard view: Two Slabs (Unassigned on top, Open tickets below in descending order) */
                <>
                  {/* SLAB 1: Unassigned Tickets (On Top) */}
                  <div className="db-card" style={{ marginBottom: 16 }}>
                    <div
                      style={{
                        padding: '16px 20px',
                        borderBottom: '1px solid #f1f5f9',
                        background: '#fafafa',
                        borderRadius: '12px 12px 0 0',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 10,
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <span style={{ fontSize: 16, fontWeight: 700, color: '#0f172a' }}>
                            Unassigned Tickets
                          </span>
                          <span
                            style={{
                              background: '#f1f5f9',
                              color: '#334155',
                              border: '1px solid #e2e8f0',
                              fontSize: 12,
                              fontWeight: 700,
                              padding: '2px 8px',
                              borderRadius: 9999,
                            }}
                          >
                            {unassignedOpenTickets.length}{' '}
                            {unassignedOpenTickets.length === 1 ? 'ticket' : 'tickets'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {renderTicketTable(
                      unassignedOpenTickets,
                      '✓ No unassigned tickets.',
                      unassignedPage,
                      setUnassignedPage
                    )}
                  </div>

                  {/* SLAB 2: Open Tickets (In Descending Order) */}
                  <div className="db-card" style={{ marginBottom: 16 }}>
                    <div
                      style={{
                        padding: '16px 20px',
                        borderBottom: '1px solid #f1f5f9',
                        background: '#fafafa',
                        borderRadius: '12px 12px 0 0',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 10,
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <span style={{ fontSize: 16, fontWeight: 700, color: '#0f172a' }}>
                            Open Tickets
                          </span>
                          <span
                            style={{
                              background: '#f1f5f9',
                              color: '#334155',
                              border: '1px solid #e2e8f0',
                              fontSize: 12,
                              fontWeight: 700,
                              padding: '2px 8px',
                              borderRadius: 9999,
                            }}
                          >
                            {openTicketsDescending.length}{' '}
                            {openTicketsDescending.length === 1 ? 'ticket' : 'tickets'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {renderTicketTable(
                      openTicketsDescending,
                      '✓ No assigned open tickets.',
                      openPage,
                      setOpenPage
                    )}
                  </div>
                </>
              )}
            </>
          )}
          </div>
          </PageRenderBoundary>

        </div>

      </div>



      {/* ═══════════════════════════════════════
          MOBILE NOTIFICATION DETAIL MODAL
      ═══════════════════════════════════════ */}
      {activeMobileNotifModal && (
        <div
          className="ticket-dialog-overlay"
          onClick={() => setActiveMobileNotifModal(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="ticket-dialog"
            style={{ maxWidth: '480px', padding: '20px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ticket-dialog-header" style={{ marginBottom: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <div style={{
                  width: '34px',
                  height: '34px',
                  borderRadius: '8px',
                  background: '#ede9fe',
                  color: '#7c3aed',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="5" y="2" width="14" height="20" rx="2" ry="2" />
                    <line x1="12" y1="18" x2="12.01" y2="18" />
                  </svg>
                </div>
                <div>
                  <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#1e293b' }}>
                    {activeMobileNotifModal.title || 'Mobile Notification'}
                  </h2>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '2px' }}>
                    <span style={{ fontSize: '10.5px', background: '#ede9fe', color: '#6d28d9', padding: '1px 6px', borderRadius: '4px', fontWeight: 700 }}>
                      Target: {activeMobileNotifModal.targetName || activeMobileNotifModal.target || 'All Users'}
                    </span>
                    <span style={{ fontSize: '11.5px', color: '#64748b' }}>
                      By {activeMobileNotifModal.senderName || 'Admin'}
                    </span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="ticket-dialog-close"
                onClick={() => setActiveMobileNotifModal(null)}
                aria-label="Close"
              >
                ×
              </button>
            </div>

            <div style={{
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: '8px',
              padding: '14px',
              fontSize: '13.5px',
              color: '#334155',
              lineHeight: 1.5,
              whiteSpace: 'pre-wrap',
              marginBottom: '16px',
            }}>
              {activeMobileNotifModal.message}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '8px' }}>
              <span style={{ fontSize: '11.5px', color: '#94a3b8' }}>
                {formatNotifTime(activeMobileNotifModal.createdAt)}
              </span>

              <div style={{ display: 'flex', gap: '8px' }}>
                {activeMobileNotifModal.ticketId && (
                  <button
                    type="button"
                    className="ticket-form-btn submit"
                    style={{ padding: '6px 14px', fontSize: '12px' }}
                    onClick={() => {
                      const t = tickets.find((item) => String(item.id) === String(activeMobileNotifModal.ticketId));
                      setActiveMobileNotifModal(null);
                      if (t) setViewingLogsTicket(t);
                    }}
                  >
                    View Ticket #{activeMobileNotifModal.ticketNumber || activeMobileNotifModal.ticketId}
                  </button>
                )}
                <button
                  type="button"
                  className="ticket-form-btn cancel"
                  style={{ padding: '6px 14px', fontSize: '12px' }}
                  onClick={() => setActiveMobileNotifModal(null)}
                >
                  Dismiss
                </button>
              </div>
            </div>
          </div>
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
          currentUser={user}
          onClose={() => setTransferringTicket(null)}
        />
      )}

      {/* ═══════════════════════════════════════
          ASK ADMIN FOR HELP POP-UP DIALOG (EMPLOYEE)
      ═══════════════════════════════════════ */}
      {askAdminTicket && (
        <AskAdminDialog
          ticket={askAdminTicket}
          currentUser={user}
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
          currentUser={user}
          onClose={() => setAskEmployeeTicket(null)}
        />
      )}

      {/* ═══════════════════════════════════════
          VIEW TICKET DETAILS POP-UP DIALOG
      ═══════════════════════════════════════ */}
      {viewingTicket && (
        <div
          className="ticket-dialog-overlay"
          onClick={() => setViewingTicket(null)}
        >
          <section
            className="ticket-dialog ticket-desc-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="dashboard-view-desc-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="ticket-dialog-header">
              <div>
                <h2 id="dashboard-view-desc-title">Ticket Details</h2>
                <p>Ticket #{viewingTicket.id}</p>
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
                    <span>{viewingTicket.client || viewingTicket.customer}</span>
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
                  canManage={canManageTicket(viewingTicket, user)}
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
          EDIT TICKET POP-UP DIALOG
      ═══════════════════════════════════════ */}
      {editingTicket && (
        <div className="ticket-dialog-overlay" onClick={closeEditTicket}>
          <section
            className="ticket-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="dashboard-edit-ticket-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ticket-dialog-header">
              <div>
                <h2 id="dashboard-edit-ticket-title">Edit Ticket</h2>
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

            {editActionError && (
              <div className="ticket-dialog-error" role="alert">
                {editActionError}
              </div>
            )}

            <form onSubmit={handleUpdateTicket} onKeyDown={handleFormEnterKeyDown} noValidate>
              <TicketFormFields
                idPrefix="db-edit"
                values={editingTicket}
                onChange={updateEditingTicket}
                errors={editFieldErrors}
                fieldsOnly={!isAdmin && !canManageTicket(editingTicket, user)}
                isAdmin={isAdmin}
              />

              <div className="ticket-dialog-actions">
                <button
                  type="button"
                  className="ri-close-btn"
                  onClick={closeEditTicket}
                  disabled={savingTicket}
                >
                  Close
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

      {/* ═══════════════════════════════════════
          DELETE CONFIRMATION DIALOG
      ═══════════════════════════════════════ */}
      {ticketToDelete && (
        <DeleteConfirmDialog
          open
          titleId="dashboard-delete-ticket-title"
          title="Delete Ticket?"
          icon={<TicketIcon type="delete" />}
          error={deleteActionError}
          loading={deletingTicket}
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
      {/* ═══════════════════════════════════════
          CHANGE PASSWORD POP-UP DIALOG
      ═══════════════════════════════════════ */}
      {showPasswordModal && (
        <div
          className="pwd-dialog-overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !passwordLoading) {
              resetPasswordForm();
              setShowPasswordModal(false);
            }
          }}
        >
          <div
            className="pwd-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwd-dialog-title"
          >
            <div className="pwd-dialog-header">
              <div className="pwd-dialog-header-left">
                <div className="pwd-dialog-icon" aria-hidden="true">
                  <svg
                    width="22"
                    height="22"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                  </svg>
                </div>
                <div>
                  <h2 id="pwd-dialog-title">Change Password</h2>
                  <p>Update password for {user?.name || 'Admin User'}.</p>
                </div>
              </div>

              <button
                type="button"
                className="pwd-dialog-close"
                onClick={() => {
                  resetPasswordForm();
                  setShowPasswordModal(false);
                }}
                disabled={passwordLoading}
                aria-label="Close dialog"
              >
                ×
              </button>
            </div>

            <form onSubmit={handleChangePassword} onKeyDown={handleFormEnterKeyDown} className="pwd-dialog-form" noValidate>
              {passwordError && (
                <div className="pwd-dialog-notice error" role="alert">
                  {passwordError}
                </div>
              )}

              <div className="pwd-dialog-field">
                <label htmlFor="modal-current-password">Current Password *</label>
                <div className="pwd-dialog-input-wrap">
                  <input
                    id="modal-current-password"
                    type={showCurrentPassword ? 'text' : 'password'}
                    className={pwdFieldErrors.currentPassword ? 'ri-input-invalid' : ''}
                    aria-invalid={Boolean(pwdFieldErrors.currentPassword)}
                    value={currentPassword}
                    onChange={(e) => {
                      setCurrentPassword(e.target.value);
                      if (pwdFieldErrors.currentPassword) {
                        setPwdFieldErrors((prev) => ({ ...prev, currentPassword: '' }));
                      }
                      if (passwordError) setPasswordError('');
                    }}
                    placeholder="Enter current password"
                    autoComplete="current-password"
                    required
                  />
                  <button
                    type="button"
                    className="pwd-dialog-eye-btn"
                    onClick={() => setShowCurrentPassword((prev) => !prev)}
                    title={showCurrentPassword ? 'Hide password' : 'Show password'}
                    aria-label={showCurrentPassword ? 'Hide password' : 'Show password'}
                  >
                    <EyeIcon visible={showCurrentPassword} />
                  </button>
                </div>
                {pwdFieldErrors.currentPassword && (
                  <span className="ri-field-error">{pwdFieldErrors.currentPassword}</span>
                )}
              </div>

              <div className="pwd-dialog-field">
                <label htmlFor="modal-new-password">New Password *</label>
                <div className="pwd-dialog-input-wrap">
                  <input
                    id="modal-new-password"
                    type={showNewPassword ? 'text' : 'password'}
                    className={pwdFieldErrors.newPassword ? 'ri-input-invalid' : ''}
                    aria-invalid={Boolean(pwdFieldErrors.newPassword)}
                    value={newPassword}
                    maxLength={128}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      if (pwdFieldErrors.newPassword) {
                        setPwdFieldErrors((prev) => ({ ...prev, newPassword: '' }));
                      }
                      if (passwordError) setPasswordError('');
                    }}
                    placeholder="Minimum 8 characters"
                    autoComplete="new-password"
                    required
                  />
                  <button
                    type="button"
                    className="pwd-dialog-eye-btn"
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    title={showNewPassword ? 'Hide password' : 'Show password'}
                    aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                  >
                    <EyeIcon visible={showNewPassword} />
                  </button>
                </div>
                {pwdFieldErrors.newPassword && (
                  <span className="ri-field-error">{pwdFieldErrors.newPassword}</span>
                )}
              </div>

              <div className="pwd-dialog-field">
                <label htmlFor="modal-confirm-password">Confirm Password *</label>
                <div className="pwd-dialog-input-wrap">
                  <input
                    id="modal-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    className={pwdFieldErrors.confirmPassword ? 'ri-input-invalid' : ''}
                    aria-invalid={Boolean(pwdFieldErrors.confirmPassword)}
                    value={confirmPassword}
                    maxLength={128}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (pwdFieldErrors.confirmPassword) {
                        setPwdFieldErrors((prev) => ({ ...prev, confirmPassword: '' }));
                      }
                      if (passwordError) setPasswordError('');
                    }}
                    placeholder="Confirm new password"
                    autoComplete="new-password"
                    required
                  />
                  <button
                    type="button"
                    className="pwd-dialog-eye-btn"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    title={showConfirmPassword ? 'Hide password' : 'Show password'}
                    aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                  >
                    <EyeIcon visible={showConfirmPassword} />
                  </button>
                </div>
                {pwdFieldErrors.confirmPassword && (
                  <span className="ri-field-error">{pwdFieldErrors.confirmPassword}</span>
                )}
              </div>

              <div className="pwd-dialog-actions">
                <button
                  type="button"
                  className="ri-close-btn"
                  onClick={() => {
                    resetPasswordForm();
                    setShowPasswordModal(false);
                  }}
                  disabled={passwordLoading}
                >
                  Close
                </button>
                <button
                  type="submit"
                  className="pwd-dialog-submit-btn"
                  disabled={passwordLoading}
                >
                  {passwordLoading ? 'Updating...' : 'Update Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════
          CHANGE PIN POP-UP DIALOG
      ═══════════════════════════════════════ */}
      {showPinModal && (
        <div
          className="pwd-dialog-overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !pinLoading) {
              resetPinForm();
              setShowPinModal(false);
            }
          }}
        >
          <div
            className="pwd-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pin-dialog-title"
          >
            <div className="pwd-dialog-header">
              <div className="pwd-dialog-header-left">
                <div className="pwd-dialog-icon" aria-hidden="true">
                  <svg
                    width="22"
                    height="22"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <rect x="4" y="4" width="16" height="16" rx="2" />
                    <path d="M8 10h.01M12 10h.01M16 10h.01M8 14h.01M12 14h.01M16 14h.01" />
                  </svg>
                </div>
                <div>
                  <h2 id="pin-dialog-title">Change Security PIN</h2>
                  <p>Set a 4 to 6 digit security PIN for {user?.name || 'Admin User'}.</p>
                </div>
              </div>

              <button
                type="button"
                className="pwd-dialog-close"
                onClick={() => {
                  resetPinForm();
                  setShowPinModal(false);
                }}
                disabled={pinLoading}
                aria-label="Close dialog"
              >
                ×
              </button>
            </div>

            <form onSubmit={handleChangePin} onKeyDown={handleFormEnterKeyDown} className="pwd-dialog-form" noValidate>
              {pinError && (
                <div className="pwd-dialog-notice error" role="alert">
                  {pinError}
                </div>
              )}

              <div className="pwd-dialog-field">
                <label htmlFor="pin-current-password">Current Password *</label>
                <div className="pwd-dialog-input-wrap">
                  <input
                    id="pin-current-password"
                    type="password"
                    className={pinFieldErrors.currentPassword ? 'ri-input-invalid' : ''}
                    aria-invalid={Boolean(pinFieldErrors.currentPassword)}
                    value={pinCurrentPassword}
                    maxLength={128}
                    onChange={(e) => {
                      setPinCurrentPassword(e.target.value);
                      if (pinFieldErrors.currentPassword) {
                        setPinFieldErrors((prev) => ({ ...prev, currentPassword: '' }));
                      }
                      if (pinError) setPinError('');
                    }}
                    placeholder="Verify with current password"
                    autoComplete="current-password"
                    required
                  />
                </div>
                {pinFieldErrors.currentPassword && (
                  <span className="ri-field-error">{pinFieldErrors.currentPassword}</span>
                )}
              </div>

              <div className="pwd-dialog-field">
                <label htmlFor="pin-new-value">New Security PIN (4-6 digits) *</label>
                <div className="pwd-dialog-input-wrap">
                  <input
                    id="pin-new-value"
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    className={pinFieldErrors.newPin ? 'ri-input-invalid' : ''}
                    aria-invalid={Boolean(pinFieldErrors.newPin)}
                    value={newPinValue}
                    onChange={(e) => {
                      setNewPinValue(e.target.value.replace(/\D/g, '').slice(0, 6));
                      if (pinFieldErrors.newPin) {
                        setPinFieldErrors((prev) => ({ ...prev, newPin: '' }));
                      }
                      if (pinError) setPinError('');
                    }}
                    placeholder="Enter 4 to 6 digit PIN"
                    required
                  />
                </div>
                {pinFieldErrors.newPin && (
                  <span className="ri-field-error">{pinFieldErrors.newPin}</span>
                )}
              </div>

              <div className="pwd-dialog-field">
                <label htmlFor="pin-confirm-value">Confirm Security PIN *</label>
                <div className="pwd-dialog-input-wrap">
                  <input
                    id="pin-confirm-value"
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    className={pinFieldErrors.confirmPin ? 'ri-input-invalid' : ''}
                    aria-invalid={Boolean(pinFieldErrors.confirmPin)}
                    value={confirmPinValue}
                    onChange={(e) => {
                      setConfirmPinValue(e.target.value.replace(/\D/g, '').slice(0, 6));
                      if (pinFieldErrors.confirmPin) {
                        setPinFieldErrors((prev) => ({ ...prev, confirmPin: '' }));
                      }
                      if (pinError) setPinError('');
                    }}
                    placeholder="Confirm PIN"
                    required
                  />
                </div>
                {pinFieldErrors.confirmPin && (
                  <span className="ri-field-error">{pinFieldErrors.confirmPin}</span>
                )}
              </div>

              <div className="pwd-dialog-actions">
                <button
                  type="button"
                  className="ri-close-btn"
                  onClick={() => {
                    resetPinForm();
                    setShowPinModal(false);
                  }}
                  disabled={pinLoading}
                >
                  Close
                </button>
                <button
                  type="submit"
                  className="pwd-dialog-submit-btn"
                  disabled={pinLoading}
                >
                  {pinLoading ? 'Updating...' : 'Update PIN'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════
          LOGOUT CONFIRMATION DIALOG
      ═══════════════════════════════════════ */}
      {showLogoutDialog && (
        <div
          className="logout-dialog-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              handleCancelLogout();
            }
          }}
        >
          <section
            className="logout-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="logout-dialog-title"
            aria-describedby="logout-dialog-desc"
          >
            <div className="logout-dialog-icon" aria-hidden="true">
              <svg
                width="28"
                height="28"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
            </div>

            <h2 id="logout-dialog-title">Log Out?</h2>

            <p id="logout-dialog-desc">
              Are you sure you want to log out of <strong>RI-Desk</strong>?
            </p>

            <div className="logout-dialog-actions">
              <button
                type="button"
                className="ri-close-btn"
                onClick={handleCancelLogout}
                autoFocus
              >
                Close
              </button>

              <button
                type="button"
                className="logout-confirm-btn"
                onClick={handleConfirmLogout}
              >
                Yes, Log Out
              </button>
            </div>
          </section>
        </div>
      )}

      <CreateTicketDialog
        open={showCreateDialog}
        creating={creatingTicket}
        ticketForm={ticketForm}
        createFieldErrors={createFieldErrors}
        formError={createFormError}
        categories={masterCategoryNames}
        onClose={closeCreateDialog}
        onSubmit={handleCreateTicket}
        onChangeField={updateTicketForm}
      />

      {/* ═══════════════════════════════════════
          CONTACT CLIENT POP-UP DIALOG
      ═══════════════════════════════════════ */}
      <ContactClientDialog
        contact={contactDialog}
        onClose={() => setContactDialog(null)}
      />
    </div>
    {isLoggingOut && <div className="db-logout-veil" aria-hidden="true" />}
    </>
  );
}