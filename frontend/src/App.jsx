import { useState, useEffect, useRef, lazy, Suspense } from 'react';
import {
  Routes,
  Route,
  Navigate,
  useNavigate,
  useLocation,
} from 'react-router-dom';
import LoginPage from './components/LoginPage.jsx';

const DashboardPage = lazy(() => import('./pages/DashboardPage.jsx'));
const RaiseTicketPage = lazy(() => import('./modules/raise-ticket/RaiseTicketPage.jsx'));

import {
  loginUser,
  verifyLoginOtp,
  setToken,
  clearToken,
  getToken,
} from './api/authApi.js';
import { API_BASE } from './config/api.js';
import { preloadLoginBackgrounds } from './config/loginAssets.js';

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

  async function handleOtpLogin({ mobileNumber, otp, remember }) {
    if (submittingRef.current) return;

    submittingRef.current = true;
    setLoading(true);
    setError('');

    try {
      const data = await verifyLoginOtp({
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
  const locationRequestedRef = useRef(false);

  useEffect(() => {
    if (locationRequestedRef.current) return;
    locationRequestedRef.current = true;

    if ('geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          try {
            sessionStorage.setItem(
              'ridesk_coords',
              JSON.stringify({
                latitude: position.coords.latitude,
                longitude: position.coords.longitude,
                accuracy: position.coords.accuracy,
                timestamp: position.timestamp || Date.now(),
              })
            );
          } catch {
            // Ignore storage errors
          }
        },
        () => {
          // Browser handles permission prompt and denials natively
        },
        {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 60000,
        }
      );
    }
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

  function handleLogout() {
    clearToken();
    setUser(null);
  }

  if (checkingSession) {
    return null;
  }

  return (
    <Suspense
      fallback={
        <div
          style={{
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontFamily: "'Inter', system-ui, sans-serif",
            color: '#64748b',
            fontSize: '14px',
            background: '#f8fafc',
          }}
        >
          Loading RI-Desk...
        </div>
      }
    >
      <Routes>
        {/* Standalone Public Raise Ticket Route */}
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