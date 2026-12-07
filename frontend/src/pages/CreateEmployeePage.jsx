import { useState, useEffect, useRef } from 'react';
import { getToken } from '../api/authApi.js';
import { API_BASE } from '../config/api.js';
import {
  sanitizeDigits,
  validateEmployeeForm,
  firstErrorMessage,
} from '../utils/formValidation.js';
import { handleFormEnterKeyDown } from '../utils/formNavigation.js';
import { useMasterDesignations } from '../hooks/useMasterDesignations.js';
import { useMasterStatuses } from '../hooks/useMasterStatuses.js';
import './CreateEmployeePage.css';

function EyeIcon({ visible }) {
  if (visible) {
    return (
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
        <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    );
  }

  return (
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
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  );
}

export default function CreateEmployeePage({ onBack }) {
  const [form, setForm] = useState({
    name: '',
    email: '',
    mobileNumber: '',
    designation: '',
    status: 'active',
    password: '',
    confirmPassword: '',
  });

  const [designationDropdownOpen, setDesignationDropdownOpen] = useState(false);
  const { designationTitles: availableDesignations } = useMasterDesignations();
  const { employeeStatuses } = useMasterStatuses();
  const designationRef = useRef(null);

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(event) {
      if (
        designationRef.current &&
        !designationRef.current.contains(event.target)
      ) {
        setDesignationDropdownOpen(false);
      }
    }
    if (designationDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [designationDropdownOpen]);

  function handleChange(event) {
    const { name } = event.target;
    let { value } = event.target;
    if (name === 'mobileNumber') {
      value = sanitizeDigits(value, 10);
    }

    setForm((prev) => ({
      ...prev,
      [name]: value,
    }));

    if (fieldErrors[name]) {
      setFieldErrors((prev) => ({ ...prev, [name]: '' }));
    }
    if (error) setError('');
  }

  function handleSelectDesignation(title) {
    setForm((prev) => ({
      ...prev,
      designation: title,
    }));
    setDesignationDropdownOpen(false);
  }

  async function handleSubmit(event) {
    event.preventDefault();

    setMessage('');
    setError('');

    const errs = validateEmployeeForm(form, { requirePassword: true });
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      setError(firstErrorMessage(errs));
      return;
    }
    setFieldErrors({});

    try {
      setLoading(true);

      const res = await fetch(
        `${API_BASE}/users`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${getToken()}`,
          },
          body: JSON.stringify({
            name: form.name.trim(),
            email: form.email.trim(),
            mobileNumber: form.mobileNumber.trim(),
            designation: form.designation.trim(),
            status: form.status || 'active',
            password: form.password,
          }),
        }
      );

      const data = await res.json();

      if (!res.ok) {
        throw new Error(
          data.error || 'Failed to add employee.'
        );
      }

      setMessage('Employee created successfully.');
      setTimeout(() => {
        if (typeof onBack === 'function') {
          onBack();
        }
      }, 1000);

      setForm({
        name: '',
        email: '',
        mobileNumber: '',
        designation: '',
        status: employeeStatuses[0]?.value || 'active',
        password: '',
        confirmPassword: '',
      });
      setDesignationDropdownOpen(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="employee-page">
      <div className="employee-page-header">
        <div>
          <h1 className="db-page-title">Add Employee</h1>
          <p className="db-page-sub">
            Register a new team member and grant dashboard access.
          </p>
        </div>
      </div>

      <div className="employee-form-card">
        <form onSubmit={handleSubmit} onKeyDown={handleFormEnterKeyDown} noValidate>
          {/* Full Name */}
          <div className="form-group">
            <label>Full Name *</label>
            <input
              type="text"
              name="name"
              maxLength={100}
              className={fieldErrors.name ? 'ri-input-invalid' : ''}
              aria-invalid={Boolean(fieldErrors.name)}
              value={form.name}
              onChange={handleChange}
              placeholder="Enter employee name"
              required
            />
            {fieldErrors.name && <span className="ri-field-error">{fieldErrors.name}</span>}
          </div>

          {/* Designation Row (Designation Master Dropdown) */}
          <div className="form-group designation-form-group" ref={designationRef}>
            <div className="designation-header-row">
              <label>Designation</label>
            </div>

            <div className="designation-dropdown-wrap">
              {/* Button that toggles the Designation Master dropdown */}
              <button
                type="button"
                className={`designation-dropdown-trigger ${
                  designationDropdownOpen ? 'active' : ''
                }`}
                onClick={() => setDesignationDropdownOpen((prev) => !prev)}
                aria-haspopup="listbox"
                aria-expanded={designationDropdownOpen}
              >
                <span className="designation-trigger-label">
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="designation-icon"
                  >
                    <rect x="2" y="7" width="20" height="14" rx="2" ry="2" />
                    <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
                  </svg>
                  <span
                    className={`designation-text ${
                      form.designation
                        ? 'designation-value'
                        : 'designation-placeholder'
                    }`}
                  >
                    {form.designation || 'Select Designation...'}
                  </span>
                </span>

                <span className="designation-trigger-end">
                  {form.designation && (
                    <span
                      role="button"
                      tabIndex={0}
                      className="designation-reset-btn"
                      title="Clear designation"
                      onClick={(e) => {
                        e.stopPropagation();
                        setForm((prev) => ({ ...prev, designation: '' }));
                      }}
                    >
                      ✕
                    </span>
                  )}
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className={`designation-arrow ${
                      designationDropdownOpen ? 'open' : ''
                    }`}
                  >
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </span>
              </button>

              {/* Dropdown Menu */}
              {designationDropdownOpen && (
                <div className="designation-dropdown-panel" role="listbox">
                  <div className="designation-panel-header">
                    <span>Designations</span>
                    <span className="designation-counter">
                      {availableDesignations.length} available
                    </span>
                  </div>

                  <div className="designation-dropdown-list">
                    {availableDesignations.length === 0 ? (
                      <div
                        style={{
                          padding: '12px 14px',
                          fontSize: '13px',
                          color: '#64748b',
                          textAlign: 'center',
                        }}
                      >
                        No designations added in Masters yet.
                      </div>
                    ) : (
                      availableDesignations.map((title) => {
                        const isSelected = form.designation === title;
                        return (
                          <div
                            key={title}
                            role="option"
                            aria-selected={isSelected}
                            className={`designation-dropdown-option ${
                              isSelected ? 'selected' : ''
                            }`}
                            onClick={() => handleSelectDesignation(title)}
                          >
                            <span className="designation-option-title">
                              {title}
                            </span>
                            {isSelected && (
                              <svg
                                width="16"
                                height="16"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="#4f46e5"
                                strokeWidth="2.5"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* Quick Selection Pills */}
              {availableDesignations.length > 0 && (
                <div className="designation-pills-row">
                  <span className="designation-pills-title">Quick Select:</span>
                  <div className="designation-pills-list">
                    {availableDesignations.slice(0, 4).map((pill) => (
                      <button
                        key={pill}
                        type="button"
                        className={`designation-pill ${
                          form.designation === pill ? 'active' : ''
                        }`}
                        onClick={() => {
                          setForm((prev) => ({ ...prev, designation: pill }));
                        }}
                      >
                        {pill}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Mobile Number */}
          <div className="form-group">
            <label>Mobile Number *</label>
            <input
              type="tel"
              name="mobileNumber"
              inputMode="numeric"
              maxLength={10}
              className={fieldErrors.mobileNumber ? 'ri-input-invalid' : ''}
              aria-invalid={Boolean(fieldErrors.mobileNumber)}
              value={form.mobileNumber}
              onChange={handleChange}
              placeholder="Enter 10-digit mobile number"
              required
            />
            {fieldErrors.mobileNumber && <span className="ri-field-error">{fieldErrors.mobileNumber}</span>}
          </div>

          {/* Email */}
          <div className="form-group">
            <label>Email Address *</label>
            <input
              type="email"
              name="email"
              maxLength={150}
              className={fieldErrors.email ? 'ri-input-invalid' : ''}
              aria-invalid={Boolean(fieldErrors.email)}
              value={form.email}
              onChange={handleChange}
              placeholder="Enter employee email"
              required
            />
            {fieldErrors.email && <span className="ri-field-error">{fieldErrors.email}</span>}
          </div>

          {/* Password */}
          <div className="form-group">
            <label>Password *</label>
            <div className="employee-password-wrap">
              <input
                type={showPassword ? 'text' : 'password'}
                name="password"
                className={fieldErrors.password ? 'ri-input-invalid' : ''}
                aria-invalid={Boolean(fieldErrors.password)}
                value={form.password}
                onChange={handleChange}
                placeholder="Enter password (min 8 characters)"
                minLength={8}
                maxLength={128}
                required
              />
              <button
                type="button"
                className="employee-password-toggle"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                title={showPassword ? 'Hide password' : 'Show password'}
              >
                <EyeIcon visible={showPassword} />
              </button>
            </div>
            {fieldErrors.password && <span className="ri-field-error">{fieldErrors.password}</span>}
          </div>

          {/* Confirm Password */}
          <div className="form-group">
            <label>Confirm Password *</label>
            <div className="employee-password-wrap">
              <input
                type={showConfirmPassword ? 'text' : 'password'}
                name="confirmPassword"
                className={fieldErrors.confirmPassword ? 'ri-input-invalid' : ''}
                aria-invalid={Boolean(fieldErrors.confirmPassword)}
                value={form.confirmPassword}
                onChange={handleChange}
                placeholder="Confirm password"
                minLength={8}
                maxLength={128}
                required
              />
              <button
                type="button"
                className="employee-password-toggle"
                onClick={() => setShowConfirmPassword((prev) => !prev)}
                aria-label={
                  showConfirmPassword
                    ? 'Hide password'
                    : 'Show password'
                }
                title={
                  showConfirmPassword
                    ? 'Hide password'
                    : 'Show password'
                }
              >
                <EyeIcon visible={showConfirmPassword} />
              </button>
            </div>
            {fieldErrors.confirmPassword && <span className="ri-field-error">{fieldErrors.confirmPassword}</span>}
          </div>

          {error && (
            <div className="employee-error">
              {error}
            </div>
          )}

          {message && (
            <div className="employee-success">
              {message}
            </div>
          )}

          <button
            type="submit"
            className="create-employee-btn"
            disabled={loading}
          >
            {loading ? 'Adding...' : 'Add Employee'}
          </button>
        </form>

        <button
          type="button"
          onClick={onBack}
          className="back-btn"
        >
          ← Back
        </button>
      </div>
    </div>
  );
}
