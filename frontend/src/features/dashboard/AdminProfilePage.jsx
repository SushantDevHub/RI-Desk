import { useState, useEffect, useRef } from 'react';
import {
  getAdminProfile,
  verifyAdminPin,
  updateAdminProfile,
} from '../auth/authApi.js';
import {
  validateAdminProfileForm,
  validateSecurityPinInput,
  sanitizeDigits,
} from '../../utils/formValidation.js';
import { handleFormEnterKeyDown } from '../../utils/formNavigation.js';
import AppLoader from '../../components/AppLoader.jsx';
import '../../styles/AdminProfilePage.css';

function getInitials(name = '') {
  return String(name)
    .split(' ')
    .filter(Boolean)
    .map((word) => word[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

export default function AdminProfilePage({ user, onProfileUpdated }) {
  const [profile, setProfile] = useState(() => ({
    id: user?.id ?? '',
    name: user?.name || '',
    mobileNumber: user?.mobileNumber || '',
    email: user?.email || '',
    role: user?.role || 'admin',
    hasSecurityPin: true,
  }));
  const [formValues, setFormValues] = useState(() => ({
    name: user?.name || '',
    mobileNumber: user?.mobileNumber || '',
    email: user?.email || '',
  }));
  const [isEditing, setIsEditing] = useState(false);
  const [verifiedPin, setVerifiedPin] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [feedback, setFeedback] = useState({ type: '', message: '' });

  // Security PIN verification modal (shown whenever Edit Profile is clicked)
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [securityPin, setSecurityPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [verifyingPin, setVerifyingPin] = useState(false);
  const [pinError, setPinError] = useState('');

  const pinInputRef = useRef(null);
  const onProfileUpdatedRef = useRef(onProfileUpdated);
  onProfileUpdatedRef.current = onProfileUpdated;

  useEffect(() => {
    let cancelled = false;
    async function fetchProfile() {
      setLoading(true);
      setFeedback({ type: '', message: '' });
      try {
        const data = await getAdminProfile();
        if (!cancelled && data?.profile) {
          setProfile(data.profile);
          setFormValues({
            name: data.profile.name || '',
            mobileNumber: data.profile.mobileNumber || '',
            email: data.profile.email || '',
          });
          onProfileUpdatedRef.current?.(data.profile);
        }
      } catch (err) {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            message: err?.message || 'Unable to load profile details.',
          });
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    fetchProfile();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (pinModalOpen) {
      const timer = setTimeout(() => {
        pinInputRef.current?.focus();
      }, 40);
      return () => clearTimeout(timer);
    }
  }, [pinModalOpen]);

  function handleRequestEditProfile() {
    setFeedback({ type: '', message: '' });
    if (profile.hasSecurityPin === false) {
      setFeedback({
        type: 'error',
        message: 'Security PIN is not set yet. Please set your Security PIN via Change PIN first.',
      });
      return;
    }
    setSecurityPin('');
    setShowPin(false);
    setPinError('');
    setPinModalOpen(true);
  }

  function handleClosePinModal() {
    if (verifyingPin) return;
    setPinModalOpen(false);
    setSecurityPin('');
    setShowPin(false);
    setPinError('');
  }

  function handlePinInputChange(e) {
    const digitsOnly = sanitizeDigits(e.target.value, 6);
    setSecurityPin(digitsOnly);
    if (pinError) {
      setPinError(validateSecurityPinInput(digitsOnly));
    }
  }

  async function handleVerifyPinSubmit(e) {
    e.preventDefault();
    const validationErr = validateSecurityPinInput(securityPin);
    if (validationErr) {
      setPinError(validationErr);
      return;
    }

    const cleanPin = securityPin.trim();
    setVerifyingPin(true);
    setPinError('');
    try {
      await verifyAdminPin({ securityPin: cleanPin });
      setVerifiedPin(cleanPin);
      setFormValues({
        name: profile.name || '',
        mobileNumber: profile.mobileNumber || '',
        email: profile.email || '',
      });
      setFieldErrors({});
      setFeedback({ type: '', message: '' });
      setPinModalOpen(false);
      setSecurityPin('');
      setShowPin(false);
      setIsEditing(true);
    } catch (err) {
      setPinError(err?.message || 'Incorrect Security PIN.');
    } finally {
      setVerifyingPin(false);
    }
  }

  function handleCancelEdit() {
    setFormValues({
      name: profile.name || '',
      mobileNumber: profile.mobileNumber || '',
      email: profile.email || '',
    });
    setFieldErrors({});
    setFeedback({ type: '', message: '' });
    setVerifiedPin('');
    setIsEditing(false);
  }

  function handleFieldChange(field, rawValue) {
    const value = field === 'mobileNumber' ? sanitizeDigits(rawValue, 10) : rawValue;
    const nextValues = { ...formValues, [field]: value };
    setFormValues(nextValues);

    if (fieldErrors[field]) {
      const nextErrs = validateAdminProfileForm(nextValues);
      setFieldErrors((prev) => ({ ...prev, [field]: nextErrs[field] || '' }));
    }
    if (feedback.type === 'error') {
      setFeedback({ type: '', message: '' });
    }
  }

  async function handleSaveProfile(e) {
    e.preventDefault();
    const errs = validateAdminProfileForm(formValues);
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }

    const nextName = formValues.name.trim();
    const nextMobile = formValues.mobileNumber.trim();
    const nextEmail = formValues.email.trim().toLowerCase();

    const unchanged =
      nextName === String(profile.name || '').trim() &&
      nextMobile === String(profile.mobileNumber || '').trim() &&
      nextEmail === String(profile.email || '').trim().toLowerCase();

    if (unchanged) {
      setIsEditing(false);
      setVerifiedPin('');
      setFieldErrors({});
      setFeedback({ type: '', message: '' });
      return;
    }

    if (!verifiedPin) {
      setIsEditing(false);
      setPinModalOpen(true);
      return;
    }

    setSaving(true);
    setFieldErrors({});
    setFeedback({ type: '', message: '' });

    try {
      const res = await updateAdminProfile({
        name: nextName,
        mobileNumber: nextMobile,
        email: nextEmail,
        securityPin: verifiedPin,
      });
      const updatedProfile = res?.profile || {
        ...profile,
        name: nextName,
        mobileNumber: nextMobile,
        email: nextEmail,
      };
      setProfile(updatedProfile);
      setFormValues({
        name: updatedProfile.name || '',
        mobileNumber: updatedProfile.mobileNumber || '',
        email: updatedProfile.email || '',
      });
      setIsEditing(false);
      setVerifiedPin('');
      setFeedback({ type: '', message: '' });
      onProfileUpdatedRef.current?.(updatedProfile);
    } catch (err) {
      const errMsg = err?.message || 'Unable to update profile.';
      const lowerMsg = errMsg.toLowerCase();

      if (lowerMsg.includes('pin')) {
        setVerifiedPin('');
        setIsEditing(false);
        setPinError(errMsg);
        setPinModalOpen(true);
      } else {
        if (lowerMsg.includes('email')) {
          setFieldErrors((prev) => ({ ...prev, email: errMsg }));
        } else if (lowerMsg.includes('mobile')) {
          setFieldErrors((prev) => ({ ...prev, mobileNumber: errMsg }));
        } else if (lowerMsg.includes('name')) {
          setFieldErrors((prev) => ({ ...prev, name: errMsg }));
        }
        setFeedback({ type: 'error', message: errMsg });
      }
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <AppLoader compact message="Loading Profile" />;
  }

  return (
    <div className="admin-profile-page">
      <div className="admin-profile-header">
        <h1 className="admin-profile-title">Profile</h1>
        {!isEditing && (
          <button
            type="button"
            className="admin-profile-btn-secondary"
            onClick={handleRequestEditProfile}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 20h9" />
              <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
            </svg>
            <span>Edit Profile</span>
          </button>
        )}
      </div>

      <section className="admin-profile-card" aria-label="Admin profile details">
        <div className="admin-profile-banner">
          <div className="admin-profile-avatar" aria-hidden="true">
            {getInitials(profile.name || 'Admin')}
          </div>
          <div className="admin-profile-identity">
            <div className="admin-profile-identity-top">
              <h2 className="admin-profile-display-name">
                {profile.name || 'Admin User'}
              </h2>
              <span className="admin-profile-role-badge">
                {profile.role ? profile.role.toUpperCase() : 'ADMIN'}
              </span>
            </div>
            <span className="admin-profile-display-mobile">
              {profile.mobileNumber || '—'}
            </span>
          </div>
        </div>

        <form
          className="admin-profile-body"
          onSubmit={handleSaveProfile}
          onKeyDown={handleFormEnterKeyDown}
          noValidate
        >
          {feedback.message && (
            <div
              className={`admin-profile-alert ${feedback.type}`}
              role={feedback.type === 'error' ? 'alert' : 'status'}
            >
              <span>{feedback.message}</span>
            </div>
          )}

          <div className="admin-profile-fields">
            <div className="admin-profile-field">
              <label className="admin-profile-label" htmlFor="admin-profile-name">
                Full Name
              </label>
              <input
                id="admin-profile-name"
                type="text"
                className={`admin-profile-input ${fieldErrors.name ? 'ri-input-invalid' : ''}`}
                value={isEditing ? formValues.name : (profile.name || '')}
                disabled={!isEditing}
                readOnly={!isEditing}
                onChange={(e) => handleFieldChange('name', e.target.value)}
                maxLength={100}
                aria-invalid={Boolean(fieldErrors.name)}
              />
              {fieldErrors.name && (
                <span className="ri-field-error" role="alert">
                  {fieldErrors.name}
                </span>
              )}
            </div>

            <div className="admin-profile-field">
              <label className="admin-profile-label" htmlFor="admin-profile-mobile">
                Mobile Number
              </label>
              <input
                id="admin-profile-mobile"
                type="tel"
                inputMode="numeric"
                className={`admin-profile-input ${fieldErrors.mobileNumber ? 'ri-input-invalid' : ''}`}
                value={isEditing ? formValues.mobileNumber : (profile.mobileNumber || '')}
                disabled={!isEditing}
                readOnly={!isEditing}
                onChange={(e) => handleFieldChange('mobileNumber', e.target.value)}
                maxLength={10}
                aria-invalid={Boolean(fieldErrors.mobileNumber)}
              />
              {fieldErrors.mobileNumber && (
                <span className="ri-field-error" role="alert">
                  {fieldErrors.mobileNumber}
                </span>
              )}
            </div>

            <div className="admin-profile-field admin-profile-field-full">
              <label className="admin-profile-label" htmlFor="admin-profile-email">
                Email Address
              </label>
              <input
                id="admin-profile-email"
                type="email"
                className={`admin-profile-input ${fieldErrors.email ? 'ri-input-invalid' : ''}`}
                value={isEditing ? formValues.email : (profile.email || '')}
                disabled={!isEditing}
                readOnly={!isEditing}
                onChange={(e) => handleFieldChange('email', e.target.value)}
                maxLength={150}
                aria-invalid={Boolean(fieldErrors.email)}
              />
              {fieldErrors.email && (
                <span className="ri-field-error" role="alert">
                  {fieldErrors.email}
                </span>
              )}
            </div>
          </div>

          {isEditing && (
            <div className="admin-profile-actions">
              <button
                type="submit"
                className="admin-profile-btn-primary"
                disabled={saving}
              >
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
              <button
                type="button"
                className="admin-profile-btn-secondary"
                onClick={handleCancelEdit}
                disabled={saving}
              >
                Cancel
              </button>
            </div>
          )}
        </form>
      </section>

      {pinModalOpen && (
        <div
          className="admin-profile-modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleClosePinModal();
          }}
        >
          <div
            className="admin-profile-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="admin-profile-pin-modal-title"
          >
            <div className="admin-profile-modal-header">
              <div className="admin-profile-modal-title-wrap">
                <div className="admin-profile-modal-icon" aria-hidden="true">
                  <svg
                    width="18"
                    height="18"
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
                  <h2 id="admin-profile-pin-modal-title" className="admin-profile-modal-title">
                    Verify Security PIN
                  </h2>
                  <p className="admin-profile-modal-subtitle">
                    Enter your Security PIN to unlock profile editing.
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="admin-profile-modal-close"
                onClick={handleClosePinModal}
                disabled={verifyingPin}
                aria-label="Close Security PIN dialog"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <form
              className="admin-profile-modal-body"
              onSubmit={handleVerifyPinSubmit}
              noValidate
            >
              <div className="admin-profile-field">
                <label className="admin-profile-label" htmlFor="admin-profile-security-pin">
                  Security PIN
                </label>
                <div className="admin-profile-pin-input-wrap">
                  <input
                    ref={pinInputRef}
                    id="admin-profile-security-pin"
                    type={showPin ? 'text' : 'password'}
                    inputMode="numeric"
                    autoComplete="off"
                    className={`admin-profile-input ${pinError ? 'ri-input-invalid' : ''}`}
                    value={securityPin}
                    onChange={handlePinInputChange}
                    maxLength={6}
                    aria-invalid={Boolean(pinError)}
                    disabled={verifyingPin}
                  />
                  <button
                    type="button"
                    className="admin-profile-pin-toggle"
                    onClick={() => setShowPin((prev) => !prev)}
                    aria-label={showPin ? 'Hide Security PIN' : 'Show Security PIN'}
                    tabIndex={-1}
                  >
                    {showPin ? (
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                        <line x1="1" y1="1" x2="23" y2="23" />
                      </svg>
                    ) : (
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                    )}
                  </button>
                </div>
                {pinError && (
                  <span className="ri-field-error" role="alert">
                    {pinError}
                  </span>
                )}
              </div>

              <div className="admin-profile-modal-footer">
                <button
                  type="button"
                  className="admin-profile-btn-secondary"
                  onClick={handleClosePinModal}
                  disabled={verifyingPin}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="admin-profile-btn-primary"
                  disabled={verifyingPin}
                >
                  {verifyingPin ? 'Verifying...' : 'Verify & Unlock'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
