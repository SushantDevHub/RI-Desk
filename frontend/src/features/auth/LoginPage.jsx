import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { resetPassword, requestLoginOtp } from './authApi.js';
import {
  EMAIL_REGEX,
  MOBILE_10_REGEX,
  sanitizeDigits,
  validateLoginForm,
  validateForgotPasswordForm,
  firstErrorMessage,
} from '../../utils/formValidation.js';
import { handleFormEnterKeyDown } from '../../utils/formNavigation.js';
import { LOGIN_BG_LAYERS } from './loginAssets.js';
import '../../styles/base.css';
import '../../styles/login.css';

export default function LoginPage({ onLogin, onOtpLogin, error, loading }) {
  const [view, setView] = useState('login'); // 'login' | 'forgot' | 'otp'

  // Login form state
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(() => {
    const saved = localStorage.getItem('ri_remember_me');
    return saved !== null ? saved === 'true' : true;
  });
  const [mobileNumber, setMobileNumber] = useState(() => {
    return localStorage.getItem('ri_remembered_mobile') || '';
  });
  const [password, setPassword] = useState('');
  const [localError, setLocalError] = useState('');
  const [loginFieldErrors, setLoginFieldErrors] = useState({});

  // Wipe any legacy plaintext password stored by earlier builds
  useEffect(() => {
    try {
      localStorage.removeItem('ri_remembered_password');
    } catch {
      // Ignore storage restrictions
    }
  }, []);

  // Forgot password state
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotFieldErrors, setForgotFieldErrors] = useState({});
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotError, setForgotError] = useState('');
  const [forgotSuccess, setForgotSuccess] = useState('');

  // OTP login state
  const [otpIdentifier, setOtpIdentifier] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpSending, setOtpSending] = useState(false);
  const [otpStatusMsg, setOtpStatusMsg] = useState('');
  const [otpError, setOtpError] = useState('');

  function handleLoginSubmit(e) {
    e.preventDefault();
    const trimmedMobile = mobileNumber.trim();
    const errs = validateLoginForm({ mobileNumber: trimmedMobile, password });

    if (Object.keys(errs).length > 0) {
      setLoginFieldErrors(errs);
      setLocalError(firstErrorMessage(errs));
      return;
    }

    setLoginFieldErrors({});
    setLocalError('');

    // Persist only mobile number and remember flag (never plaintext password)
    if (remember) {
      localStorage.setItem('ri_remember_me', 'true');
      localStorage.setItem('ri_remembered_mobile', trimmedMobile);
    } else {
      localStorage.setItem('ri_remember_me', 'false');
      localStorage.removeItem('ri_remembered_mobile');
    }

    onLogin?.({ mobileNumber: trimmedMobile, password, remember });
  }

  async function handleForgotSubmit(e) {
    e.preventDefault();
    setForgotError('');
    setForgotSuccess('');

    const email = forgotEmail.trim();
    const errs = validateForgotPasswordForm({ email });
    if (Object.keys(errs).length > 0) {
      setForgotFieldErrors(errs);
      setForgotError(firstErrorMessage(errs));
      return;
    }

    setForgotFieldErrors({});
    setForgotLoading(true);
    try {
      const data = await resetPassword({ email });
      setForgotSuccess(
        data.message || 'If an account matches this email, a reset request has been sent to the administrator.'
      );

      setTimeout(() => {
        setView('login');
        setForgotSuccess('');
        setForgotError('');
      }, 2500);
    } catch (err) {
      setForgotError(
        err.message || 'Failed to submit reset request. Please try again.'
      );
    } finally {
      setForgotLoading(false);
    }
  }

  function switchToForgot() {
    setLocalError('');
    setLoginFieldErrors({});
    setForgotError('');
    setForgotFieldErrors({});
    setForgotSuccess('');
    setOtpError('');
    setOtpStatusMsg('');
    setView('forgot');
  }

  function switchToOtp() {
    setLocalError('');
    setLoginFieldErrors({});
    setOtpIdentifier(mobileNumber.trim());
    setOtpError('');
    setOtpStatusMsg('');
    setOtpCode('');
    setOtpSent(false);
    setView('otp');
  }

  function switchToLogin() {
    setLocalError('');
    setLoginFieldErrors({});
    setForgotError('');
    setForgotFieldErrors({});
    setForgotSuccess('');
    setOtpError('');
    setOtpStatusMsg('');
    setView('login');
  }

  function isValidOtpIdentifier(value) {
    const clean = String(value || '').trim();
    return (
      MOBILE_10_REGEX.test(clean) ||
      (clean.length > 0 && clean.length <= 150 && EMAIL_REGEX.test(clean))
    );
  }

  async function handleSendOtp() {
    setOtpError('');
    setOtpStatusMsg('');
    const trimmedIdentifier = otpIdentifier.trim();
    if (!isValidOtpIdentifier(trimmedIdentifier)) {
      setOtpError('Please enter a valid 10-digit mobile number or email address.');
      return;
    }

    setOtpSending(true);
    try {
      const data = await requestLoginOtp({ identifier: trimmedIdentifier });
      setOtpSent(true);
      setOtpStatusMsg(
        data.message || 'OTP sent to your registered mobile number or email.'
      );
    } catch (err) {
      setOtpError(err.message || 'Failed to dispatch OTP.');
    } finally {
      setOtpSending(false);
    }
  }

  function handleOtpVerifySubmit(e) {
    e.preventDefault();
    setOtpError('');
    const trimmedIdentifier = otpIdentifier.trim();
    const cleanOtp = otpCode.trim();
    if (!isValidOtpIdentifier(trimmedIdentifier)) {
      setOtpError('Please enter a valid 10-digit mobile number or email address.');
      return;
    }
    if (!/^\d{6}$/.test(cleanOtp)) {
      setOtpError('Please enter the 6-digit OTP code.');
      return;
    }
    onOtpLogin?.({ identifier: trimmedIdentifier, otp: cleanOtp, remember });
  }

  const displayError = error || localError;

  return (
    <div className="ri-login-page">
      <div className="ri-login-bg-layers" aria-hidden="true">
        {LOGIN_BG_LAYERS.map((layer) => (
          <img
            key={layer.key}
            src={layer.src}
            srcSet={layer.srcSet}
            alt=""
            className={layer.className}
            loading="eager"
            decoding="sync"
            fetchpriority="high"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
          />
        ))}
      </div>

      <div className="ri-login-center">
        <div className="ri-login-card">

          {/* ── Brand Logo ── */}
          <div className="ri-brand-wrap">
            <img
              src="/rambhiya-logo.png"
              alt="Rambhiya Infotech"
              className="ri-brand-logo"
              onError={(e) => {
                // fallback if png path differs
                e.currentTarget.src = 'rambhiya-logo.png';
              }}
            />
          </div>

          {view === 'login' ? (
            <>
              {/* ── Subtitle ── */}
              <h2 className="ri-login-heading">Login to your account</h2>

              {/* ── Alert Slot ── */}
              {displayError && (
                <div className="ri-login-alert ri-login-alert-error" role="alert">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" y1="8" x2="12" y2="12" />
                    <line x1="12" y1="16" x2="12.01" y2="16" />
                  </svg>
                  <span>{displayError}</span>
                </div>
              )}

              {/* ── Login Form ── */}
              <form onSubmit={handleLoginSubmit} onKeyDown={handleFormEnterKeyDown} className="ri-login-form" noValidate>
                {/* Mobile No Input */}
                <div className="ri-field-wrap">
                  <input
                    id="login-mobile"
                    name="username"
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    className={`ri-input ${loginFieldErrors.mobileNumber ? 'ri-input-invalid' : ''}`}
                    placeholder="Mobile No"
                    autoComplete="username tel"
                    aria-invalid={Boolean(loginFieldErrors.mobileNumber)}
                    value={mobileNumber}
                    onChange={(e) => {
                      const val = sanitizeDigits(e.target.value, 10);
                      setMobileNumber(val);
                      if (loginFieldErrors.mobileNumber) {
                        setLoginFieldErrors((prev) => ({ ...prev, mobileNumber: '' }));
                      }
                      if (localError) setLocalError('');
                      if (remember) {
                        if (val) {
                          localStorage.setItem('ri_remembered_mobile', val);
                        } else {
                          localStorage.removeItem('ri_remembered_mobile');
                        }
                      }
                    }}
                  />
                  {loginFieldErrors.mobileNumber && (
                    <span className="ri-field-error">{loginFieldErrors.mobileNumber}</span>
                  )}
                </div>

                {/* Password Input with Eye Icon */}
                <div className="ri-field-wrap">
                  <div className="ri-password-wrap">
                    <input
                      id="login-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      maxLength={128}
                      className={`ri-input ri-password-input ${loginFieldErrors.password ? 'ri-input-invalid' : ''}`}
                      placeholder="Password"
                      autoComplete="current-password"
                      aria-invalid={Boolean(loginFieldErrors.password)}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (loginFieldErrors.password) {
                          setLoginFieldErrors((prev) => ({ ...prev, password: '' }));
                        }
                        if (localError) setLocalError('');
                      }}
                    />
                    <button
                      type="button"
                      className="ri-eye-toggle"
                      onClick={() => setShowPassword((s) => !s)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? (
                        /* Eye slashed */
                        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1 2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                          <line x1="1" y1="1" x2="23" y2="23" />
                        </svg>
                      ) : (
                        /* Eye open */
                        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z" />
                          <circle cx="12" cy="12" r="3" />
                        </svg>
                      )}
                    </button>
                  </div>
                  {loginFieldErrors.password && (
                    <span className="ri-field-error">{loginFieldErrors.password}</span>
                  )}
                </div>

                {/* Remember Me & Reset Password row */}
                <div className="ri-options-row">
                  <label className="ri-remember-label">
                    <input
                      type="checkbox"
                      id="remember-me-checkbox"
                      className="ri-checkbox"
                      checked={remember}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setRemember(checked);
                        if (!checked) {
                          localStorage.setItem('ri_remember_me', 'false');
                          localStorage.removeItem('ri_remembered_mobile');
                        } else {
                          localStorage.setItem('ri_remember_me', 'true');
                          if (mobileNumber.trim()) {
                            localStorage.setItem('ri_remembered_mobile', mobileNumber.trim());
                          }
                        }
                      }}
                    />
                    <span>Remember Me</span>
                  </label>

                  <button
                    type="button"
                    className="ri-reset-link"
                    onClick={switchToForgot}
                  >
                    Reset Password
                  </button>
                </div>

                {/* Sign In button */}
                <button
                  type="submit"
                  className="ri-signin-btn"
                  disabled={loading}
                >
                  {loading ? 'Signing In...' : 'Sign In'}
                </button>

                <div style={{ marginTop: '10px', textAlign: 'center' }}>
                  <button
                    type="button"
                    className="ri-reset-link"
                    onClick={switchToOtp}
                  >
                    Sign in with Login OTP
                  </button>
                </div>

                {/* Public Raise Ticket Link */}
                <div style={{ marginTop: '14px', textAlign: 'center', fontSize: '13px', color: '#64748b' }}>
                  Facing an issue?{' '}
                  <Link
                    to="/raise-ticket"
                    style={{ color: '#4f46e5', fontWeight: 600, textDecoration: 'none' }}
                  >
                    Raise Support Ticket
                  </Link>
                </div>
              </form>
            </>
          ) : view === 'otp' ? (
            <>
              <h2 className="ri-login-heading">Login with OTP</h2>
              <p className="ri-login-subtext">Enter your registered mobile number or email to receive a 6-digit OTP.</p>

              {(otpError || displayError) && (
                <div className="ri-login-alert ri-login-alert-error" role="alert">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" y1="8" x2="12" y2="12" />
                    <line x1="12" y1="16" x2="12.01" y2="16" />
                  </svg>
                  <span>{otpError || displayError}</span>
                </div>
              )}

              {otpStatusMsg && (
                <div className="ri-login-alert ri-login-alert-success" role="status">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                    <polyline points="22 4 12 14.01 9 11.01" />
                  </svg>
                  <span>{otpStatusMsg}</span>
                </div>
              )}

              <form onSubmit={handleOtpVerifySubmit} className="ri-login-form" noValidate>
                <div className="ri-field-wrap">
                  <input
                    id="otp-identifier"
                    type="text"
                    inputMode="email"
                    maxLength={150}
                    className="ri-input"
                    placeholder="Mobile No or Email Address"
                    autoComplete="username"
                    value={otpIdentifier}
                    onChange={(e) => {
                      setOtpIdentifier(e.target.value);
                      if (otpSent) {
                        setOtpSent(false);
                        setOtpCode('');
                        setOtpStatusMsg('');
                      }
                      if (otpError) setOtpError('');
                    }}
                  />
                </div>

                {otpSent && (
                  <div className="ri-field-wrap">
                    <input
                      id="otp-code"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      className="ri-input"
                      placeholder="Enter 6-digit OTP"
                      value={otpCode}
                      onChange={(e) => {
                        setOtpCode(sanitizeDigits(e.target.value, 6));
                        if (otpError) setOtpError('');
                      }}
                    />
                  </div>
                )}

                {!otpSent ? (
                  <button
                    type="button"
                    className="ri-signin-btn"
                    onClick={handleSendOtp}
                    disabled={otpSending}
                  >
                    {otpSending ? 'Sending OTP...' : 'Send Login OTP'}
                  </button>
                ) : (
                  <>
                    <button
                      type="submit"
                      className="ri-signin-btn"
                      disabled={loading}
                    >
                      {loading ? 'Verifying OTP...' : 'Verify & Sign In'}
                    </button>
                    <button
                      type="button"
                      className="ri-back-btn"
                      onClick={handleSendOtp}
                      disabled={otpSending}
                      style={{ marginTop: 4 }}
                    >
                      {otpSending ? 'Resending...' : 'Resend OTP'}
                    </button>
                  </>
                )}

                <div className="ri-back-wrap">
                  <button
                    type="button"
                    className="ri-back-btn"
                    onClick={switchToLogin}
                  >
                    ← Back to Password Login
                  </button>
                </div>
              </form>
            </>
          ) : (
            <>
              {/* ── Forgot Password View ── */}
              <h2 className="ri-login-heading">Reset Password</h2>
              <p className="ri-login-subtext">Enter your registered Email ID to request a password reset from Admin.</p>

              {/* Alerts */}
              {forgotError && (
                <div className="ri-login-alert ri-login-alert-error" role="alert">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" y1="8" x2="12" y2="12" />
                    <line x1="12" y1="16" x2="12.01" y2="16" />
                  </svg>
                  <span>{forgotError}</span>
                </div>
              )}
              {forgotSuccess && (
                <div className="ri-login-alert ri-login-alert-success" role="alert">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                    <polyline points="22 4 12 14.01 9 11.01" />
                  </svg>
                  <span>{forgotSuccess}</span>
                </div>
              )}

              <form onSubmit={handleForgotSubmit} onKeyDown={handleFormEnterKeyDown} className="ri-login-form" noValidate>
                <div className="ri-field-wrap">
                  <input
                    id="forgot-email"
                    type="email"
                    maxLength={150}
                    className={`ri-input ${forgotFieldErrors.email ? 'ri-input-invalid' : ''}`}
                    placeholder="Registered Email ID"
                    autoComplete="email"
                    aria-invalid={Boolean(forgotFieldErrors.email)}
                    value={forgotEmail}
                    onChange={(e) => {
                      setForgotEmail(e.target.value);
                      if (forgotFieldErrors.email) setForgotFieldErrors({});
                      if (forgotError) setForgotError('');
                    }}
                    required
                  />
                  {forgotFieldErrors.email && (
                    <span className="ri-field-error">{forgotFieldErrors.email}</span>
                  )}
                </div>

                <button
                  type="submit"
                  className="ri-signin-btn"
                  disabled={forgotLoading}
                >
                  {forgotLoading ? 'Submitting Request...' : 'Request Password Reset'}
                </button>

                <div className="ri-back-wrap">
                  <button
                    type="button"
                    className="ri-back-btn"
                    onClick={switchToLogin}
                  >
                    ← Back to Login
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
