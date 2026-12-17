import { useState, useEffect, useRef, lazy, Suspense } from 'react';
import {
  Routes,
  Route,
  Navigate,
  useNavigate,
  useLocation,
} from 'react-router-dom';
import LoginPage from './features/auth/LoginPage.jsx';
import AppLoader from './components/AppLoader.jsx';

const loadDashboardPage = () => import('./features/dashboard/DashboardPage.jsx');
const loadRaiseTicketPage = () => import('./features/raise-ticket/RaiseTicketPage.jsx');
const loadSupportCenterPage = () => import('./features/support-center/SupportCenterPage.jsx');

const DashboardPage = lazy(loadDashboardPage);
const RaiseTicketPage = lazy(loadRaiseTicketPage);
const SupportCenterPage = lazy(loadSupportCenterPage);

import {
  loginUser,
  verifyLoginOtp,
  setToken,
  clearToken,
  getToken,
} from './features/auth/authApi.js';
import { API_BASE } from './config/api.js';
import { preloadLoginBackgrounds } from './features/auth/loginAssets.js';

function getSafeRedirectTarget(from) {
  const pathname = typeof from?.pathname === 'string' ? from.pathname : '';
  if (!pathname.startsWith('/') || pathname.startsWith('//') || pathname.startsWith('/login')) {
    return '/dashboard';
  }
  return `${pathname}${from.search || ''}${from.hash || ''}`;
}

// Login route wrapper
function LoginRoute({ onSuccess, redirectTo = '/dashboard' }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const navigate = useNavigate();
  const submittingRef = useRef(false);

  async function handleLogin({ mobileNumber, password, remember }) {
    if (submittingRef.current) return;

    submittingRef.current = true;
    setLoading(true);
    setError('');

    try {
      const data = await loginUser({
        mobileNumber,
        password,
        remember,
      });

      // Save JWT token
      setToken(data.token, remember);

      // Save logged-in user including role
      onSuccess(data.user);

      // Go to intended destination (or dashboard by default)
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
      submittingRef.current = false;
    }
  }

  async function handleOtpLogin({ identifier, mobileNumber, otp, remember }) {
    if (submittingRef.current) return;

    submittingRef.current = true;
    setLoading(true);
    setError('');

    try {
      const data = await verifyLoginOtp({
        identifier: identifier ?? mobileNumber,
        mobileNumber,
        otp,
        remember,
      });

      setToken(data.token, remember);
      onSuccess(data.user);
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
      submittingRef.current = false;
    }
  }

  return (
    <LoginPage
      loading={loading}
      error={error}
      onLogin={handleLogin}
      onOtpLogin={handleOtpLogin}
    />
  );
}

// Root app
export default function App() {
  const location = useLocation();
  const postLoginRedirect = getSafeRedirectTarget(location.state?.from);
  const [user, setUser] = useState(null);
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    function handleAuthExpired() {
      clearToken();
      setUser(null);
    }
    window.addEventListener('ri-auth-expired', handleAuthExpired);
    return () => window.removeEventListener('ri-auth-expired', handleAuthExpired);
  }, []);

  useEffect(() => {
    preloadLoginBackgrounds();
    async function restoreSession() {
      const token = getToken();

      if (!token) {
        setCheckingSession(false);
        return;
      }

      try {
        const res = await fetch(
          `${API_BASE}/auth/me`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );

        const data = await res.json();

        if (res.ok) {
          setUser(data.user);
        } else {
          clearToken();
        }
      } catch (err) {
        console.error('Session restore failed:', err);
        clearToken();
      } finally {
        setCheckingSession(false);
      }
    }

    restoreSession();
  }, []);

  useEffect(() => {
    if (checkingSession || user) return undefined;
    if (navigator?.connection?.saveData) return undefined;
    const warmDashboard = () => {
      loadDashboardPage().catch(() => {});
    };
    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      const idleId = window.requestIdleCallback(warmDashboard, { timeout: 1500 });
      return () => window.cancelIdleCallback(idleId);
    }
    const timer = window.setTimeout(warmDashboard, 350);
    return () => window.clearTimeout(timer);
  }, [checkingSession, user]);

  function handleLogout() {
    clearToken();
    setUser(null);
  }

  if (checkingSession) {
    return <AppLoader message="Loading RI-Desk" />;
  }

  return (
    <Suspense fallback={<AppLoader message="Loading RI-Desk" />}>
      <Routes>
        {/* Standalone Public Support Center & Raise Ticket Routes */}
        <Route path="/support" element={<SupportCenterPage />} />
        <Route path="/raise-ticket" element={<RaiseTicketPage />} />

        {/* Login */}
        <Route
          path="/login"
          element={
            user ? (
              <Navigate to={postLoginRedirect} replace />
            ) : (
              <LoginRoute
                onSuccess={setUser}
                redirectTo={postLoginRedirect}
              />
            )
          }
        />

        {/* Main Authenticated Pages inside DashboardPage shell */}
        <Route
          path="/*"
          element={
            user ? (
              <DashboardPage
                user={user}
                onLogout={handleLogout}
                onUserUpdate={(updated) => setUser((prev) => (prev ? { ...prev, ...updated } : updated))}
              />
            ) : (
              <Navigate to="/login" replace state={{ from: location }} />
            )
          }
        />
      </Routes>
    </Suspense>
  );
}