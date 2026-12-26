# RI-Desk

A full-stack **Support, Client & Ticket Management System** built with React, Vite, Node.js, Express, MySQL (with local JSON fallback), Socket.IO, and JWT authentication.

It includes role-based **Admin** and **Employee** dashboards, a standalone **Public Support Center** for clients (ticket submission and OTP-verified live tracking), real-time updates, analytics, master catalog management, and configurable **Email (SMTP)** and **WhatsApp** notifications.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 18, Vite 7, React Router 7, Recharts 3, SheetJS (`xlsx`), Socket.IO Client |
| **Backend** | Node.js (ES Modules), Express 4, `mysql2`, JWT (`jsonwebtoken`), `bcryptjs`, Nodemailer, Socket.IO |
| **Database** | MySQL (`ri_desk`, e.g., via XAMPP) with automatic local JSON fallback (`backend/data/`) |
| **Real-Time & Alerts** | Socket.IO rooms, SMTP Email, Personal WhatsApp GET/POST HTTP gateway, background ticket inactivity monitor |

---

## Key Features

### Public Support Center (No Login Required)
- Accessible from the Login page's top-right **Support** dropdown menu (`/support`, `/raise-ticket`).
- Modular `SupportCenter` component (`frontend/src/features/support-center/`) designed independently from staff authentication so it can be embedded in other portals.
- **Raise Support Ticket**: Simplified client form backed by server-side `Client Code` validation, Category/Provider lookup, automatic client association, default status/priority handling, and generated ticket IDs.
- **Track Live Ticket**: Client verification via **Client Code + registered mobile OTP** (1-hour client session) with ticket summary cards and live detail view.
- **Five-Stage Ticket Timeline**: `Ticket Raised → Assigned to Employee → Under Investigation → Resolution → Ticket Closed`.
- **Real-Time Updates**: Live Socket.IO sync for status changes, assignments, and public comments (internal staff notes remain hidden from clients).

### Admin Panel
- **Dashboard**: Interactive overview stat cards, recent tickets table, quick actions, and announcements.
- **Ticket Management**: Create, edit, assign, transfer, filter, search (including ticket ID, client, company, and client code), paginate, inspect change logs, post public comments or private internal notes, contact clients (`tel:` / dialog), and delete tickets.
- **Employee Management**: Create, update, and remove employee accounts with role-based permissions.
- **Client Management**: Manage client profiles with unique client codes, required WhatsApp number, synced ticket references, search/filtering, and CSV/Excel bulk import (SheetJS).
- **Masters**: Configurable catalogs for **Category**, **Status**, **Designation**, **Services**, and **Features**.
- **Analytics**: Real-data **Employee Analytics** and **Client Analytics** with Recharts visualizations, period/date filters, and drill-down ticket views.
- **Notifications**: Event-based Email & WhatsApp notification templates using `[placeholder]` tokens, per-event enable/disable toggles, delivery history logs, and test sends.
- **Extras**: **Personal WhatsApp** GET/POST API URL gateway settings and **Email (SMTP)** configuration with test dialogs.
- **Admin Profile & Announcements**: PIN-verified profile updates, password/PIN management, and announcement management.

### Employee Panel
- **Employee Dashboard**: Assigned ticket overview and quick access to tickets and clients.
- **Ticket Workflow**: View and update assigned tickets, add public replies or private internal notes, transfer tickets, and message Admin.
- **Clients**: Read access to client records relevant to support operations.
- **My Performance**: Personal performance metrics, priority breakdown, history modal, and recent ticket activity with smooth mouse/touch hover highlighting.

### Security & Reliability
- **Authentication**: Password login and Login OTP (`request-login-otp` / `verify-login-otp`), JWT session restoration (`/api/auth/me`), forgot-password requests, `bcryptjs` hashing, and PIN verification for sensitive Admin profile actions.
- **Rate Limiting**: Dedicated limiters for login/OTP, forgot password, sensitive account actions, public ticket raising, support OTP verification, and support comments.
- **HTTP Hardening**: Explicit `ALLOWED_ORIGINS` CORS allowlist (wildcards ignored), security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Cache-Control: no-store` on `/api/*`), `x-powered-by` disabled, `trust proxy`, centralized JSON error handling, and scoped JSON body limits (`8mb` tickets, `5mb` bulk client import, `256kb` default).
- **Socket.IO Security**: JWT handshake authentication and origin checks across `client:*`, `ticket:client:*`, and `ticket:staff:*` rooms.
- **Inactivity Scheduler**: Background monitor checks open/active tickets against inactivity thresholds (default `24h`, checked every `10m`) and dispatches alert notifications.

### UI & UX
- Shared reusable components: `RoundedSelect` (connected rounded dropdowns), `TablePagination` (symmetric numbered pagination), `ModalPortal`, `DeleteConfirmDialog`, `DateFilterInput`, `MultiSelectDropdown`, and `AppLoader` (`1.5s` minimum splash sweep on initial load).
- Smooth login/logout transitions, login entrance animations, and smooth mobile menu switching with a sliding active bottom-nav indicator and animated **More** bottom sheet (all respecting `prefers-reduced-motion`).
- Responsive desktop sidebar and mobile bottom navigation (5 tabs for Admin, 4 tabs for Employee) with Enter-key form field navigation and client/server validation.

---

## Project Structure

```text
RI-Desk/
├── backend/
│   ├── config/
│   │   ├── db.js                  # MySQL pool & connection lifecycle
│   │   └── env.js                 # Environment variable loading
│   ├── data/                      # Local JSON fallback stores (users, tickets, clients, settings, etc.)
│   ├── middleware/
│   │   └── verifyToken.js         # JWT verification & Admin role guards
│   ├── modules/
│   │   ├── analytics/             # Employee, Client & My Performance services and tests
│   │   ├── clients/               # Client & client-code services and tests
│   │   ├── support/               # Public Support Center OTP, tickets & comments API
│   │   └── tickets/               # Ticket raise API, access control, timeline, rate limiter & inactivity monitor
│   ├── routes/                    # Express routers (auth, tickets, users, clients, masters, analytics, extras, notifications, etc.)
│   ├── tests/                     # Integration & security tests (CORS, sync, placeholders, security fixes)
│   ├── utils/                     # Stores, validation, CORS policy, email/WhatsApp services, Socket.IO, migrate.js
│   ├── .env.example               # Template for backend environment variables
│   ├── package.json
│   └── server.js                  # Express + HTTP + Socket.IO entry point
│
├── frontend/
│   ├── public/                    # Static assets (logo, backgrounds)
│   ├── src/
│   │   ├── assets/                # Bundled UI assets
│   │   ├── components/            # Shared UI (RoundedSelect, TablePagination, ModalPortal, AppLoader, etc.)
│   │   ├── config/
│   │   │   └── api.js             # API_ROOT / API_BASE configuration (VITE_API_BASE_URL)
│   │   ├── features/
│   │   │   ├── auth/              # LoginPage, authApi, background preloaders
│   │   │   ├── clients/           # ClientManagementPage & CSV/Excel import parser
│   │   │   ├── dashboard/         # DashboardPage, AnalyticsPage, ClientAnalyticsPage, EmployeeAnalyticsPage, MyPerformancePage, AdminProfilePage
│   │   │   ├── employees/         # EmployeeListPage & CreateEmployeePage
│   │   │   ├── extras/            # EmailSettingsPanel, WhatsAppSettingsPanel, format settings
│   │   │   ├── masters/           # MastersPage & catalog hooks/APIs
│   │   │   ├── notifications/     # NotificationSettingsPage
│   │   │   ├── raise-ticket/      # Public RaiseTicketForm, RaiseTicketPage, provider selector
│   │   │   ├── support-center/    # Reusable SupportCenter, SupportMenuDropdown, LiveTicketTracker, TicketTimeline
│   │   │   └── tickets/           # TicketManagementPage, logs, comments, transfer, contact & ask dialogs
│   │   ├── styles/                # Global & page-level stylesheets
│   │   ├── utils/                 # formValidation, formNavigation, socketClient
│   │   ├── App.jsx                # Root router, session check & smooth login transition
│   │   └── main.jsx               # React DOM entry point
│   ├── .env.production.example    # Template for production VITE_API_BASE_URL
│   ├── index.html
│   ├── package.json
│   └── vite.config.js
│
├── .gitignore
└── README.md
```

---

## Quick Start (Local Development)

### Prerequisites
- **Node.js** (18+ recommended, for native `node --watch` and `node --test`) and **npm**
- **MySQL** (e.g., XAMPP MySQL running on `127.0.0.1:3306` with database `ri_desk`). If MySQL is not reachable during development, the backend automatically starts in local JSON fallback mode.

### 1. Configure Environment Variables

**Backend** — copy `backend/.env.example` to `backend/.env` and fill in your values (never commit `.env`):

```env
JWT_SECRET=replace_with_a_strong_random_secret_before_deploying
JWT_EXPIRES_IN=1h
PORT=4000

DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=root
DB_PASSWORD=
DB_NAME=ri_desk

ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
# Optional (used for links in outgoing emails / notifications):
# PUBLIC_APP_URL=http://localhost:5173
```

Generate a strong `JWT_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

**Frontend** — optionally create `frontend/.env` for local development (defaults to `http://localhost:4000` when unset):

```env
VITE_API_BASE_URL=http://localhost:4000
```

For production builds, copy `frontend/.env.production.example` to `frontend/.env.production` (or configure `VITE_API_BASE_URL` in your hosting platform) before running `npm run build`.

### 2. Start the Backend

```bash
cd backend
npm install
npm run dev      # Watches files and runs at http://localhost:4000
# or: npm start
```

Verify the server and database status:

```bash
curl http://localhost:4000/api/health
```

### 3. Start the Frontend

```bash
cd frontend
npm install
npm run dev      # Runs at http://localhost:5173
```

Build for production:

```bash
cd frontend
npm run build
npm run preview  # Optional local preview of production build
```

---

## Frontend Routes

| Route | Access | Purpose |
| --- | --- | --- |
| `/login` | Public | Password & OTP login, reset password request, Support dropdown menu |
| `/support` | Public | Standalone Support Center (Raise Support Ticket / Track Live Ticket) |
| `/raise-ticket` | Public | Direct public ticket submission page |
| `/dashboard` | Admin, Employee | Overview dashboard |
| `/tickets` | Admin, Employee | Ticket management, assignment, logs, comments |
| `/clients` | Admin, Employee | Client directory & bulk import (Admin) |
| `/employees` | Admin | Employee directory |
| `/employees/create` | Admin | Create new employee |
| `/employee-analytics` | Admin | Employee performance analytics |
| `/client-analytics` | Admin | Client ticket analytics |
| `/my-performance` | Employee | Personal performance analytics & recent activity |
| `/masters/category` (`status`, `designation`, `services`, `features`) | Admin | Master catalog management |
| `/notification-settings` | Admin | Event notification templates, toggles & delivery logs |
| `/extras/whatsapp`, `/extras/email` | Admin | WhatsApp gateway & SMTP Email settings |
| `/profile` | Admin | Admin profile, password & PIN management |

---

## Backend API Overview

All protected APIs expect `Authorization: Bearer <token>`.

| Base Path | Access | Summary |
| --- | --- | --- |
| `GET /api/health` | Public | Health check (`database`, `storageMode`, `supportCenterEnabled`) |
| `/api/auth` | Public / Auth / Admin | `POST /login`, `POST /request-login-otp`, `POST /verify-login-otp`, `POST /forgot-password`, `GET /me`, `POST /change-password`, `POST /change-pin`, Admin `GET|PUT /profile`, `POST /verify-pin` |
| `/api/tickets` | Public (`/raise`) / Auth / Admin | `POST /raise` (public), CRUD, `PATCH /:id/assign` (Admin), `POST /:id/transfer`, `GET /:id/logs`, `GET|POST /:id/comments`, `GET /employees`, `GET /admin-contact` |
| `/api/support` | Public / Client OTP | `POST /auth/request-otp`, `POST /auth/verify-otp`, `GET /me`, `GET /tickets`, `GET /tickets/:id`, `POST /tickets/:id/comments` |
| `/api/users` | Auth (`GET`) / Admin | Employee list, create, update, delete |
| `/api/clients` | Auth (`GET`) / Admin | Client CRUD, `GET /code-availability`, `POST /bulk` |
| `/api/categories`, `/api/statuses` | Public (`GET`) / Admin | Ticket categories & status catalogs (`GET /admin`, CRUD, status toggle) |
| `/api/designations`, `/api/services`, `/api/features` | Auth (`GET`) / Admin | Master catalogs (`GET /admin`, CRUD, status toggle) |
| `/api/employee-analytics` | Admin | Employee analytics summary & drill-down tickets |
| `/api/client-analytics` | Auth | Client analytics summary & drill-down tickets |
| `/api/my-performance` | Auth | Logged-in employee performance summary & ticket history |
| `/api/announcements` | Auth (`GET`) / Admin | Announcements CRUD & status toggle |
| `/api/notifications` | Auth / Admin | In-app notifications, mark read, channel preferences, mobile notifications |
| `/api/notification-settings` | Admin | Event templates, enable/disable toggles, delivery history, test dispatch |
| `/api/extras` | Admin | WhatsApp & Email settings, message formats, and test endpoints |

---

## Testing

The repository uses Node's built-in test runner (`node --test`) across backend and frontend utility modules.

**Backend tests** (from `backend/`):

```bash
node --test tests/*.test.js routes/*.test.js modules/**/*.test.js
```

**Frontend unit tests** (from `frontend/`):

```bash
node --test src/components/paginationUtils.test.js src/features/clients/clientImportParser.test.js src/features/tickets/askMessage.test.js
```

---

## Production Notes

- Set a strong, non-placeholder `JWT_SECRET` (at least 16 characters; 48+ random bytes recommended) — production startup aborts if missing or weak.
- Set `ALLOWED_ORIGINS` explicitly to your live frontend origin(s) (comma-separated, no wildcards).
- Set `PUBLIC_APP_URL` to your deployed frontend origin so notification/tracking links point to the right domain.
- Never commit `.env` files, API credentials, SMTP passwords, or database dumps.
