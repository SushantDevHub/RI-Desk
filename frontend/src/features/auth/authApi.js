import { API_BASE as API_ROOT_BASE } from '../../config/api.js';
const API_BASE = `${API_ROOT_BASE}/auth`;
const TOKEN_KEY = 'auth_token';

async function request(path, body) {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(
      data.error ||
      data.message ||
      (res.status === 404 ? 'Service endpoint not found (404).' : `Request failed with status ${res.status}`)
    );
  }

  return data;
}

// Step 1: Mobile number + password
export const loginUser = ({ mobileNumber, password, remember = true }) =>
  request('/login', {
    mobileNumber,
    password,
    remember,
  });

// Step 2: Submit password reset request by registered Email ID
export const resetPassword = ({ email }) =>
  request('/forgot-password', {
    email,
  });

// Step 3: Change password for authenticated user
export const changePassword = async ({ currentPassword, newPassword }) => {
  const token = getToken();
  const res = await fetch(`${API_BASE}/change-password`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ currentPassword, newPassword }),
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(
      data.error ||
      data.message ||
      (res.status === 404 ? 'Service endpoint not found (404).' : `Request failed with status ${res.status}`)
    );
  }

  return data;
};

// Step 4: Change security PIN for authenticated user
export const changePin = async ({ currentPassword, newPin }) => {
  const token = getToken();
  const res = await fetch(`${API_BASE}/change-pin`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ currentPassword, newPin }),
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(
      data.error ||
      data.message ||
      (res.status === 404 ? 'Service endpoint not found (404).' : `Request failed with status ${res.status}`)
    );
  }

  return data;
};

// Admin Profile - fetch, verify PIN, and update profile
export const getAdminProfile = async () => {
  const token = getToken();
  const res = await fetch(`${API_BASE}/profile`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(
      data.error ||
      data.message ||
      (res.status === 404 ? 'Service endpoint not found (404).' : `Request failed with status ${res.status}`)
    );
  }

  return data;
};

export const verifyAdminPin = async ({ securityPin }) => {
  const token = getToken();
  const res = await fetch(`${API_BASE}/verify-pin`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ securityPin }),
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(
      data.error ||
      data.message ||
      (res.status === 404 ? 'Service endpoint not found (404).' : `Request failed with status ${res.status}`)
    );
  }

  return data;
};

export const updateAdminProfile = async ({ name, email, mobileNumber, securityPin }) => {
  const token = getToken();
  const res = await fetch(`${API_BASE}/profile`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ name, email, mobileNumber, securityPin }),
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(
      data.error ||
      data.message ||
      (res.status === 404 ? 'Service endpoint not found (404).' : `Request failed with status ${res.status}`)
    );
  }

  return data;
};

// Step 5: Login with OTP request & verify
export const requestLoginOtp = ({ identifier, mobileNumber }) =>
  request('/request-login-otp', {
    identifier: identifier ?? mobileNumber ?? '',
    mobileNumber,
  });

export const verifyLoginOtp = ({ identifier, mobileNumber, otp, remember = true }) =>
  request('/verify-login-otp', {
    identifier: identifier ?? mobileNumber ?? '',
    mobileNumber,
    otp,
    remember,
  });

// Token functions
export const getToken = () =>
  localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY);

export const setToken = (token, remember = true) => {
  if (remember) {
    localStorage.setItem(TOKEN_KEY, token);
    sessionStorage.removeItem(TOKEN_KEY);
  } else {
    sessionStorage.setItem(TOKEN_KEY, token);
    localStorage.removeItem(TOKEN_KEY);
  }
};

export const clearToken = () => {
  localStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
};