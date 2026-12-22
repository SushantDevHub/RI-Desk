import './env.js';
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import mysql from 'mysql2/promise';
import { envConfig } from './env.js';
import { migrateFromJSON } from '../utils/migrate.js';
import { migrateAndEnforceUniqueClientCode } from '../modules/clients/clientCodeService.js';

let pool = null;
let dbConnected = false;
let reconnectTimer = null;
let autoStartAttempted = false;

export function getDbConfigInfo() {
  return {
    host: envConfig.DB_HOST,
    port: envConfig.DB_PORT,
    user: envConfig.DB_USER,
    database: envConfig.DB_NAME,
  };
}

export function isDatabaseConnected() {
  return Boolean(pool && dbConnected);
}

export function getPool() {
  return dbConnected ? pool : null;
}

function isLocalHost(host = '') {
  const norm = String(host || '').trim().toLowerCase();
  return norm === '127.0.0.1' || norm === 'localhost' || norm === '::1';
}

function findXamppMysqlInstallation() {
  const candidates = [
    process.env.XAMPP_HOME,
    'C:\\xampp',
    'D:\\xampp',
    'E:\\xampp',
  ].filter(Boolean);

  for (const root of candidates) {
    const exe = path.join(root, 'mysql', 'bin', 'mysqld.exe');
    const ini = path.join(root, 'mysql', 'bin', 'my.ini');
    if (fs.existsSync(exe)) {
      return { root, exe, ini: fs.existsSync(ini) ? ini : null };
    }
  }
  return null;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function tryAutoStartXamppMysql({ host, port, user, password }) {
  if (process.platform !== 'win32') return false;
  if (String(process.env.DB_AUTO_START || 'true').toLowerCase() === 'false') return false;
  if (!isLocalHost(host) || Number(port) !== 3306) return false;

  const xampp = findXamppMysqlInstallation();
  if (!xampp) return false;

  if (!autoStartAttempted) {
    autoStartAttempted = true;
    console.log('[MySQL] Local XAMPP MySQL is stopped. Starting MySQL automatically...');
    const args = xampp.ini
      ? [`--defaults-file=${xampp.ini}`, '--standalone']
      : ['--standalone'];

    try {
      const child = spawn(xampp.exe, args, {
        cwd: xampp.root,
        detached: true,
        windowsHide: true,
        stdio: 'ignore',
      });
      child.unref();
    } catch (spawnErr) {
      console.warn(`[MySQL] Auto-start failed: ${spawnErr.message}`);
      return false;
    }
  }

  // Wait up to ~12 seconds for InnoDB/MariaDB to accept TCP connections
  const maxAttempts = 24;
  for (let i = 0; i < maxAttempts; i++) {
    await sleep(500);
    try {
      const probe = await mysql.createConnection({
        host,
        port,
        user,
        password,
        charset: 'utf8mb4',
        connectTimeout: 2000,
      });
      await probe.query('SELECT 1');
      await probe.end();
      return true;
    } catch {
      // Continue waiting until port 3306 accepts connections
    }
  }

  return false;
}

function scheduleReconnect(options) {
  if (reconnectTimer) return;
  reconnectTimer = setInterval(async () => {
    if (dbConnected) {
      clearInterval(reconnectTimer);
      reconnectTimer = null;
      return;
    }
    const connected = await connectDB({
      ...options,
      throwOnError: false,
      autoReconnect: false,
      quietOnError: true,
    });
    if (connected) {
      clearInterval(reconnectTimer);
      reconnectTimer = null;
    }
  }, 10000);

  if (typeof reconnectTimer.unref === 'function') {
    reconnectTimer.unref();
  }
}

/**
 * Executes a parameterized SQL query against the active MySQL pool.
 */
export async function query(sql, params = []) {
  const activePool = getPool();
  if (!activePool) {
    throw new Error('MySQL connection pool is not initialized.');
  }
  const [rows] = await activePool.execute(sql, params);
  return rows;
}

/**
 * Creates required MySQL tables for RI-Desk if they do not exist.
 */
export async function ensureTables(activePool = pool) {
  if (!activePool) return;

  await activePool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id BIGINT PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      email VARCHAR(255) NOT NULL DEFAULT '',
      mobileNumber VARCHAR(32) NOT NULL UNIQUE,
      password VARCHAR(255) NOT NULL,
      role ENUM('admin', 'employee', 'client') NOT NULL DEFAULT 'employee',
      designation VARCHAR(255) NOT NULL DEFAULT '',
      status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
      createdAt VARCHAR(64) DEFAULT NULL,
      updatedAt VARCHAR(64) DEFAULT NULL,
      INDEX idx_users_email (email),
      INDEX idx_users_role (role),
      INDEX idx_users_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  const [userPinCols] = await activePool.query(
    "SHOW COLUMNS FROM users LIKE 'pin'"
  );
  if (userPinCols.length === 0) {
    await activePool.query(
      "ALTER TABLE users ADD COLUMN pin VARCHAR(255) NOT NULL DEFAULT '' AFTER password"
    );
  }

  await activePool.query(`
    CREATE TABLE IF NOT EXISTS tickets (
      id VARCHAR(64) PRIMARY KEY,
      subject VARCHAR(500) NOT NULL DEFAULT '',
      category VARCHAR(120) NOT NULL DEFAULT '',
      description LONGTEXT,
      priority ENUM('low', 'medium', 'high') NOT NULL DEFAULT 'medium',
      status ENUM('open', 'in-progress', 'resolved') NOT NULL DEFAULT 'open',
      userType VARCHAR(64) NOT NULL DEFAULT 'client',
      companyName VARCHAR(255) NOT NULL DEFAULT '',
      clientCode VARCHAR(64) DEFAULT NULL,
      clientId VARCHAR(64) DEFAULT NULL,
      client VARCHAR(255) NOT NULL DEFAULT '',
      customer VARCHAR(255) NOT NULL DEFAULT '',
      clientMobile VARCHAR(64) NOT NULL DEFAULT '',
      customerMobile VARCHAR(64) NOT NULL DEFAULT '',
      clientEmail VARCHAR(255) NOT NULL DEFAULT '',
      customerEmail VARCHAR(255) NOT NULL DEFAULT '',
      email VARCHAR(255) NOT NULL DEFAULT '',
      createdBy VARCHAR(255) NOT NULL DEFAULT 'Client',
      createdById BIGINT DEFAULT NULL,
      assignedTo VARCHAR(255) DEFAULT NULL,
      assignedToId BIGINT DEFAULT NULL,
      assignedEmployeeId BIGINT DEFAULT NULL,
      operator VARCHAR(255) DEFAULT NULL,
      providerName VARCHAR(255) DEFAULT NULL,
      transactionId VARCHAR(255) DEFAULT NULL,
      amount DECIMAL(14, 2) DEFAULT NULL,
      screenshot LONGTEXT DEFAULT NULL,
      source VARCHAR(120) NOT NULL DEFAULT 'self_service_portal',
      isUnassigned TINYINT(1) NOT NULL DEFAULT 1,
      createdAt VARCHAR(64) NOT NULL,
      updatedAt VARCHAR(64) NOT NULL,
      resolvedAt VARCHAR(64) DEFAULT NULL,
      resolution LONGTEXT DEFAULT NULL,
      resolutionTime LONGTEXT DEFAULT NULL,
      resolvedBy VARCHAR(255) DEFAULT NULL,
      resolvedById BIGINT DEFAULT NULL,
      lastTransferredAt VARCHAR(64) DEFAULT NULL,
      lastTransferredBy VARCHAR(255) DEFAULT NULL,
      transferNotes LONGTEXT DEFAULT NULL,
      logs JSON DEFAULT NULL,
      activityLog JSON DEFAULT NULL,
      INDEX idx_tickets_status (status),
      INDEX idx_tickets_priority (priority),
      INDEX idx_tickets_category (category),
      INDEX idx_tickets_assignedToId (assignedToId),
      INDEX idx_tickets_isUnassigned (isUnassigned),
      INDEX idx_tickets_createdAt (createdAt)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await activePool.query(`
    CREATE TABLE IF NOT EXISTS clients (
      id VARCHAR(64) PRIMARY KEY,
      clientCode VARCHAR(64) NOT NULL,
      name VARCHAR(255) NOT NULL,
      companyName VARCHAR(255) NOT NULL,
      address TEXT,
      website VARCHAR(500) NOT NULL DEFAULT '',
      mobileNumber VARCHAR(64) NOT NULL DEFAULT '',
      email VARCHAR(255) NOT NULL DEFAULT '',
      whatsappNumber VARCHAR(64) NOT NULL DEFAULT '',
      state VARCHAR(120) NOT NULL DEFAULT '',
      cityState VARCHAR(255) NOT NULL DEFAULT '',
      monthlyRental DECIMAL(14, 2) NOT NULL DEFAULT 0,
      registrationDate VARCHAR(64) NOT NULL DEFAULT '',
      aadhaarNumber VARCHAR(32) NOT NULL DEFAULT '',
      panNumber VARCHAR(32) NOT NULL DEFAULT '',
      gstNumber VARCHAR(32) NOT NULL DEFAULT '',
      services JSON DEFAULT NULL,
      features JSON DEFAULT NULL,
      servicesFeatures JSON DEFAULT NULL,
      status ENUM('active', 'inactive', 'suspended', 'terminated') NOT NULL DEFAULT 'active',
      createdBy VARCHAR(255) NOT NULL DEFAULT 'Admin User',
      ticketCount INT NOT NULL DEFAULT 0,
      tickets JSON DEFAULT NULL,
      createdAt VARCHAR(64) NOT NULL,
      updatedAt VARCHAR(64) NOT NULL,
      UNIQUE KEY unique_client_code (clientCode),
      INDEX idx_clients_mobile (mobileNumber),
      INDEX idx_clients_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  const clientExtraCols = [
    { name: 'clientCode', def: "VARCHAR(64) NOT NULL DEFAULT '' AFTER id" },
    { name: 'email', def: 'VARCHAR(255) NULL' },
    { name: 'address', def: 'TEXT NULL' },
    { name: 'provider', def: 'VARCHAR(100) NULL' },
    { name: 'website', def: "VARCHAR(500) NOT NULL DEFAULT ''" },
    { name: 'whatsappNumber', def: "VARCHAR(64) NOT NULL DEFAULT ''" },
    { name: 'state', def: "VARCHAR(120) NOT NULL DEFAULT '' AFTER whatsappNumber" },
    { name: 'cityState', def: "VARCHAR(255) NOT NULL DEFAULT ''" },
    { name: 'monthlyRental', def: 'DECIMAL(14, 2) NOT NULL DEFAULT 0' },
    { name: 'registrationDate', def: "VARCHAR(64) NOT NULL DEFAULT '' AFTER monthlyRental" },
    { name: 'aadhaarNumber', def: "VARCHAR(32) NOT NULL DEFAULT '' AFTER registrationDate" },
    { name: 'panNumber', def: "VARCHAR(32) NOT NULL DEFAULT '' AFTER aadhaarNumber" },
    { name: 'gstNumber', def: "VARCHAR(32) NOT NULL DEFAULT '' AFTER panNumber" },
  ];
 const allowedClientColumns = new Map(
  clientExtraCols.map(col => [col.name, col.def])
);

for (const col of clientExtraCols) {
  if (
    !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(col.name) ||
    allowedClientColumns.get(col.name) !== col.def
  ) {
    throw new Error('Invalid client column migration definition');
  }

  const [existingCols] = await activePool.query(
    'SHOW COLUMNS FROM clients LIKE ?',
    [col.name]
  );

  if (existingCols.length === 0) {
    await activePool.query(
      `ALTER TABLE clients ADD COLUMN \`${col.name}\` ${col.def}`
    );
  }
}

  await migrateAndEnforceUniqueClientCode(activePool);

  await activePool.query(`
    UPDATE clients
    SET state = CASE
      WHEN LOCATE(',', cityState) > 0 THEN TRIM(SUBSTRING_INDEX(cityState, ',', -1))
      ELSE TRIM(cityState)
    END
    WHERE (state = '' OR state IS NULL) AND cityState IS NOT NULL AND TRIM(cityState) <> ''
  `);

  const statusColMigrations = [
    { table: 'clients', defaultVal: 'active' },
    { table: 'tickets', defaultVal: 'open' },
    { table: 'users', defaultVal: 'active' },
  ];
  const allowedMigrationTables = new Set(['clients', 'tickets', 'users']);
  const allowedMigrationDefaults = new Set(['active', 'open']);
  for (const { table, defaultVal } of statusColMigrations) {
    if (!allowedMigrationTables.has(table) || !allowedMigrationDefaults.has(defaultVal)) {
      throw new Error('Invalid status migration definition');
    }
    const [statusCols] = await activePool.query(`SHOW COLUMNS FROM \`${table}\` LIKE 'status'`);
    const colType = String(statusCols?.[0]?.Type || '').toLowerCase();
    if (colType.startsWith('enum(')) {
      await activePool.query(
        `ALTER TABLE \`${table}\` MODIFY COLUMN status VARCHAR(60) NOT NULL DEFAULT '${defaultVal}'`
      );
    }
  }

  await activePool.query(`
    CREATE TABLE IF NOT EXISTS master_categories (
      id BIGINT PRIMARY KEY,
      name VARCHAR(75) NOT NULL,
      slug VARCHAR(120) NOT NULL UNIQUE,
      description VARCHAR(255) NOT NULL DEFAULT '',
      isTransaction TINYINT(1) NOT NULL DEFAULT 0,
      providerType VARCHAR(32) NOT NULL DEFAULT '',
      status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
      sortOrder INT NOT NULL DEFAULT 0,
      createdBy VARCHAR(255) NOT NULL DEFAULT 'System',
      createdAt VARCHAR(64) NOT NULL,
      updatedAt VARCHAR(64) NOT NULL,
      INDEX idx_master_categories_status (status),
      INDEX idx_master_categories_sort (sortOrder)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await activePool.query(`
    CREATE TABLE IF NOT EXISTS master_statuses (
      id BIGINT PRIMARY KEY,
      entityType ENUM('ticket', 'client', 'employee') NOT NULL DEFAULT 'ticket',
      label VARCHAR(50) NOT NULL,
      value VARCHAR(60) NOT NULL,
      color VARCHAR(20) NOT NULL DEFAULT '#2563eb',
      description VARCHAR(255) NOT NULL DEFAULT '',
      isSystem TINYINT(1) NOT NULL DEFAULT 0,
      status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
      sortOrder INT NOT NULL DEFAULT 0,
      createdBy VARCHAR(255) NOT NULL DEFAULT 'System',
      createdAt VARCHAR(64) NOT NULL,
      updatedAt VARCHAR(64) NOT NULL,
      UNIQUE KEY uniq_master_status_entity_value (entityType, value),
      INDEX idx_master_statuses_entity (entityType),
      INDEX idx_master_statuses_status (status),
      INDEX idx_master_statuses_sort (sortOrder)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await activePool.query(
    "UPDATE master_statuses SET status = 'active' WHERE status NOT IN ('active', 'inactive')"
  );

  const [masterStatusCols] = await activePool.query(
    "SHOW COLUMNS FROM master_statuses LIKE 'status'"
  );
  const masterStatusColType = String(masterStatusCols?.[0]?.Type || '').toLowerCase();
  if (!masterStatusColType.startsWith('enum(')) {
    await activePool.query(
      "ALTER TABLE master_statuses MODIFY COLUMN status ENUM('active', 'inactive') NOT NULL DEFAULT 'active'"
    );
  }

  const [empStatusCountRows] = await activePool.query(
    "SELECT COUNT(*) AS cnt FROM master_statuses WHERE entityType = 'employee'"
  );
  if (Number(empStatusCountRows?.[0]?.cnt || 0) === 0) {
    const [maxStatusIdRows] = await activePool.query(
      'SELECT COALESCE(MAX(id), 0) AS maxId FROM master_statuses'
    );
    const nextStatusId = Number(maxStatusIdRows?.[0]?.maxId || 0) + 1;
    const nowIso = new Date().toISOString();
    await activePool.execute(
      `INSERT IGNORE INTO master_statuses
        (id, entityType, label, value, color, description, isSystem, status, sortOrder, createdBy, createdAt, updatedAt)
       VALUES
        (?, 'employee', 'Active', 'active', '#059669', 'Employee can sign in and handle tickets', 0, 'active', 1, 'System', ?, ?),
        (?, 'employee', 'Inactive', 'inactive', '#64748b', 'Employee account is deactivated', 0, 'active', 2, 'System', ?, ?)`,
      [nextStatusId, nowIso, nowIso, nextStatusId + 1, nowIso, nowIso]
    );
  }

  await activePool.query(`
    CREATE TABLE IF NOT EXISTS master_designations (
      id BIGINT PRIMARY KEY,
      title VARCHAR(100) NOT NULL,
      slug VARCHAR(120) NOT NULL UNIQUE,
      code VARCHAR(20) NOT NULL DEFAULT '',
      department VARCHAR(60) NOT NULL DEFAULT 'Support',
      description VARCHAR(255) NOT NULL DEFAULT '',
      status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
      sortOrder INT NOT NULL DEFAULT 0,
      createdBy VARCHAR(255) NOT NULL DEFAULT 'System',
      createdAt VARCHAR(64) NOT NULL,
      updatedAt VARCHAR(64) NOT NULL,
      INDEX idx_master_designations_status (status),
      INDEX idx_master_designations_dept (department),
      INDEX idx_master_designations_sort (sortOrder)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  const allowedCatalogTables = new Set(['master_services', 'master_features']);
  for (const catalogTable of ['master_services', 'master_features']) {
    if (!allowedCatalogTables.has(catalogTable)) {
      throw new Error('Invalid catalog table definition');
    }
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS \`${catalogTable}\` (
        id BIGINT PRIMARY KEY,
        name VARCHAR(75) NOT NULL,
        slug VARCHAR(120) NOT NULL UNIQUE,
        description VARCHAR(255) NOT NULL DEFAULT '',
        status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
        sortOrder INT NOT NULL DEFAULT 0,
        createdBy VARCHAR(255) NOT NULL DEFAULT 'System',
        createdAt VARCHAR(64) NOT NULL,
        updatedAt VARCHAR(64) NOT NULL,
        INDEX idx_${catalogTable}_status (status),
        INDEX idx_${catalogTable}_sort (sortOrder)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  }

  await activePool.query(`
    CREATE TABLE IF NOT EXISTS whatsapp_settings (
      id INT PRIMARY KEY,
      enabled TINYINT(1) NOT NULL DEFAULT 0,
      requestType ENUM('GET', 'POST') NOT NULL DEFAULT 'GET',
      apiUrl VARCHAR(1000) NOT NULL DEFAULT '',
      notificationFormat TEXT NULL,
      updatedBy VARCHAR(255) NOT NULL DEFAULT 'System',
      createdAt VARCHAR(64) NOT NULL,
      updatedAt VARCHAR(64) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  const [waFormatCols] = await activePool.query(
    "SHOW COLUMNS FROM whatsapp_settings LIKE 'notificationFormat'"
  );
  if (waFormatCols.length === 0) {
    await activePool.query(
      'ALTER TABLE whatsapp_settings ADD COLUMN notificationFormat TEXT NULL AFTER apiUrl'
    );
  }

  const [waModeCols] = await activePool.query(
    "SHOW COLUMNS FROM whatsapp_settings LIKE 'providerMode'"
  );
  if (waModeCols.length === 0) {
    await activePool.query(
      "ALTER TABLE whatsapp_settings ADD COLUMN providerMode VARCHAR(32) NOT NULL DEFAULT 'gateway' AFTER enabled"
    );
  }

  const [waPhoneIdCols] = await activePool.query(
    "SHOW COLUMNS FROM whatsapp_settings LIKE 'cloudPhoneNumberId'"
  );
  if (waPhoneIdCols.length === 0) {
    await activePool.query(
      "ALTER TABLE whatsapp_settings ADD COLUMN cloudPhoneNumberId VARCHAR(128) NOT NULL DEFAULT '' AFTER apiUrl"
    );
  }

  const [waCloudTokenCols] = await activePool.query(
    "SHOW COLUMNS FROM whatsapp_settings LIKE 'cloudAccessToken'"
  );
  if (waCloudTokenCols.length === 0) {
    await activePool.query(
      "ALTER TABLE whatsapp_settings ADD COLUMN cloudAccessToken VARCHAR(1000) NOT NULL DEFAULT '' AFTER cloudPhoneNumberId"
    );
  }

  await activePool.query(`
    CREATE TABLE IF NOT EXISTS email_settings (
      id INT PRIMARY KEY,
      enabled TINYINT(1) NOT NULL DEFAULT 0,
      provider VARCHAR(50) NOT NULL DEFAULT 'SMTP',
      host VARCHAR(255) NOT NULL DEFAULT '',
      port INT NULL,
      username VARCHAR(255) NOT NULL DEFAULT '',
      password VARCHAR(500) NOT NULL DEFAULT '',
      encryption ENUM('SSL', 'TLS') NOT NULL DEFAULT 'SSL',
      notificationSubject VARCHAR(255) NOT NULL DEFAULT '',
      notificationFormat TEXT NULL,
      updatedBy VARCHAR(255) NOT NULL DEFAULT 'System',
      createdAt VARCHAR(64) NOT NULL,
      updatedAt VARCHAR(64) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await activePool.query(
    "UPDATE email_settings SET encryption = 'SSL' WHERE encryption NOT IN ('SSL', 'TLS')"
  );
  const [encCols] = await activePool.query(
    "SHOW COLUMNS FROM email_settings LIKE 'encryption'"
  );
  const encColType = String(encCols?.[0]?.Type || '').toLowerCase();
  if (encColType && (encColType.includes('starttls') || encColType.includes('none'))) {
    await activePool.query(
      "ALTER TABLE email_settings MODIFY COLUMN encryption ENUM('SSL', 'TLS') NOT NULL DEFAULT 'SSL'"
    );
  }

  await activePool.query(`
    CREATE TABLE IF NOT EXISTS notification_event_settings (
      eventKey VARCHAR(64) PRIMARY KEY,
      label VARCHAR(120) NOT NULL,
      description VARCHAR(500) NOT NULL DEFAULT '',
      emailEnabled TINYINT(1) NOT NULL DEFAULT 1,
      whatsappEnabled TINYINT(1) NOT NULL DEFAULT 1,
      emailSubject VARCHAR(500) NOT NULL DEFAULT '',
      emailHtmlBody LONGTEXT NOT NULL,
      whatsappBody LONGTEXT NOT NULL,
      updatedAt VARCHAR(64) DEFAULT NULL,
      updatedBy VARCHAR(255) DEFAULT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await activePool.query(`
    CREATE TABLE IF NOT EXISTS notification_delivery_history (
      id VARCHAR(64) PRIMARY KEY,
      eventKey VARCHAR(64) NOT NULL,
      eventLabel VARCHAR(120) NOT NULL DEFAULT '',
      channel ENUM('email', 'whatsapp') NOT NULL,
      recipient VARCHAR(255) NOT NULL DEFAULT '',
      recipientName VARCHAR(255) NOT NULL DEFAULT '',
      status ENUM('sent', 'failed', 'skipped') NOT NULL DEFAULT 'sent',
      isTest TINYINT(1) NOT NULL DEFAULT 0,
      subject VARCHAR(500) NOT NULL DEFAULT '',
      messagePreview TEXT,
      errorMessage VARCHAR(500) NOT NULL DEFAULT '',
      triggeredBy VARCHAR(255) NOT NULL DEFAULT 'System',
      createdAt VARCHAR(64) NOT NULL,
      INDEX idx_ndh_event (eventKey),
      INDEX idx_ndh_channel (channel),
      INDEX idx_ndh_status (status),
      INDEX idx_ndh_createdAt (createdAt)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await activePool.query(`
    CREATE TABLE IF NOT EXISTS ticket_comments (
      id VARCHAR(64) PRIMARY KEY,
      ticketId VARCHAR(64) NOT NULL,
      authorName VARCHAR(150) NOT NULL DEFAULT 'Client',
      authorRole ENUM('client', 'admin', 'employee') NOT NULL DEFAULT 'client',
      authorId BIGINT DEFAULT NULL,
      body LONGTEXT NOT NULL,
      isInternal TINYINT(1) NOT NULL DEFAULT 0,
      source VARCHAR(64) NOT NULL DEFAULT 'support_center',
      createdAt VARCHAR(64) NOT NULL,
      INDEX idx_tc_ticket_created (ticketId, createdAt)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  const [commentInternalCols] = await activePool.query(
    "SHOW COLUMNS FROM ticket_comments LIKE 'isInternal'"
  );
  if (commentInternalCols.length === 0) {
    await activePool.query(
      'ALTER TABLE ticket_comments ADD COLUMN isInternal TINYINT(1) NOT NULL DEFAULT 0 AFTER body'
    );
  }

  const ticketInactivityCols = [
    { name: 'companyName', def: "VARCHAR(255) NOT NULL DEFAULT '' AFTER userType" },
    { name: 'clientCode', def: 'VARCHAR(64) DEFAULT NULL AFTER companyName' },
    { name: 'clientId', def: 'VARCHAR(64) DEFAULT NULL AFTER clientCode' },
    { name: 'assignedAt', def: 'VARCHAR(64) DEFAULT NULL AFTER isUnassigned' },
    { name: 'last_employee_action_at', def: 'VARCHAR(64) DEFAULT NULL AFTER updatedAt' },
    { name: 'last_employee_action_type', def: 'VARCHAR(64) DEFAULT NULL AFTER last_employee_action_at' },
    { name: 'inactivity_alert_count', def: 'INT NOT NULL DEFAULT 0 AFTER last_employee_action_type' },
    { name: 'last_inactivity_alert_at', def: 'VARCHAR(64) DEFAULT NULL AFTER inactivity_alert_count' },
  ];
  const allowedTicketInactivityCols = new Map(
    ticketInactivityCols.map((col) => [col.name, col.def])
  );
  for (const col of ticketInactivityCols) {
    if (
      !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(col.name) ||
      allowedTicketInactivityCols.get(col.name) !== col.def
    ) {
      throw new Error('Invalid ticket inactivity column migration definition');
    }
    const [existingCols] = await activePool.query(
      'SHOW COLUMNS FROM tickets LIKE ?',
      [col.name]
    );
    if (existingCols.length === 0) {
      await activePool.query(
        `ALTER TABLE tickets ADD COLUMN \`${col.name}\` ${col.def}`
      );
    }
  }

  const [inactivityIdx] = await activePool.query(
    "SHOW INDEX FROM tickets WHERE Key_name = 'idx_tickets_last_employee_action'"
  );
  if (inactivityIdx.length === 0) {
    await activePool.query(
      'ALTER TABLE tickets ADD INDEX idx_tickets_last_employee_action (last_employee_action_at)'
    );
  }

  const [ticketClientCodeIdx] = await activePool.query(
    "SHOW INDEX FROM tickets WHERE Key_name = 'idx_tickets_clientCode'"
  );
  if (ticketClientCodeIdx.length === 0) {
    await activePool.query(
      'ALTER TABLE tickets ADD INDEX idx_tickets_clientCode (clientCode)'
    );
  }

  const ticketPerfIndexes = [
    { name: 'idx_tickets_resolvedAt', column: 'resolvedAt' },
    { name: 'idx_tickets_assignedEmployeeId', column: 'assignedEmployeeId' },
  ];
  for (const idx of ticketPerfIndexes) {
    const [existingIdx] = await activePool.query(
      'SHOW INDEX FROM tickets WHERE Key_name = ?',
      [idx.name]
    );
    if (existingIdx.length === 0) {
      await activePool.query(
        `ALTER TABLE tickets ADD INDEX \`${idx.name}\` (\`${idx.column}\`)`
      );
    }
  }

  await activePool.query(`
    CREATE TABLE IF NOT EXISTS ticket_inactivity_alerts (
      id VARCHAR(64) PRIMARY KEY,
      ticketId VARCHAR(64) NOT NULL,
      employeeId BIGINT NOT NULL,
      cycleStartAt VARCHAR(64) NOT NULL,
      cycleNumber INT NOT NULL,
      notificationId VARCHAR(64) NOT NULL DEFAULT '',
      inactivityHours INT NOT NULL DEFAULT 24,
      sentAt VARCHAR(64) NOT NULL,
      UNIQUE KEY uniq_tia_cycle (ticketId, employeeId, cycleStartAt, cycleNumber),
      INDEX idx_tia_ticket (ticketId),
      INDEX idx_tia_sent (sentAt)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await activePool.query(`
    CREATE TABLE IF NOT EXISTS notifications (
      id VARCHAR(96) PRIMARY KEY,
      type VARCHAR(64) NOT NULL DEFAULT 'general',
      channel VARCHAR(32) NOT NULL DEFAULT 'app',
      recipientRole VARCHAR(32) NOT NULL DEFAULT '',
      recipientId VARCHAR(64) DEFAULT NULL,
      recipientName VARCHAR(255) NOT NULL DEFAULT '',
      senderId VARCHAR(64) DEFAULT NULL,
      senderName VARCHAR(255) NOT NULL DEFAULT '',
      senderRole VARCHAR(32) NOT NULL DEFAULT '',
      ticketId VARCHAR(64) DEFAULT NULL,
      ticketNumber VARCHAR(64) DEFAULT NULL,
      ticketSubject VARCHAR(500) NOT NULL DEFAULT '',
      title VARCHAR(500) NOT NULL DEFAULT '',
      message TEXT,
      workLeft TEXT,
      clientName VARCHAR(255) NOT NULL DEFAULT '',
      contactInfo VARCHAR(255) NOT NULL DEFAULT '',
      metadata JSON DEFAULT NULL,
      readFlag TINYINT(1) NOT NULL DEFAULT 0,
      readBy JSON DEFAULT NULL,
      readAt VARCHAR(64) DEFAULT NULL,
      createdAt VARCHAR(64) NOT NULL,
      INDEX idx_notifications_type (type),
      INDEX idx_notifications_recipient (recipientRole, recipientId),
      INDEX idx_notifications_ticket (ticketId),
      INDEX idx_notifications_createdAt (createdAt)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
}

function getDbSslConfig() {
  const raw = String(process.env.DB_SSL || '').trim().toLowerCase();
  if (!raw || raw === 'false' || raw === '0' || raw === 'off' || raw === 'disable') {
    return undefined;
  }
  if (raw === 'no-verify' || raw === 'insecure') {
    return { rejectUnauthorized: false };
  }
  return { rejectUnauthorized: true };
}

async function createBootstrapConnection({ host, port, user, password, ssl }) {
  try {
    return await mysql.createConnection({
      host,
      port,
      user,
      password,
      ...(ssl ? { ssl } : {}),
      charset: 'utf8mb4',
      connectTimeout: 5000,
    });
  } catch (err) {
    if (err && (err.code === 'ECONNREFUSED' || err.code === 'ETIMEDOUT')) {
      const started = await tryAutoStartXamppMysql({ host, port, user, password });
      if (started) {
        return await mysql.createConnection({
          host,
          port,
          user,
          password,
          ...(ssl ? { ssl } : {}),
          charset: 'utf8mb4',
          connectTimeout: 5000,
        });
      }
    }
    throw err;
  }
}

/**
 * Connects to MySQL (auto-starting local XAMPP MySQL if stopped), creates database & tables
 * if needed, and triggers non-duplicate JSON backfill.
 */
export async function connectDB(options = {}) {
  const {
    throwOnError = false,
    skipMigrate = false,
    autoReconnect = false,
    quietOnError = false,
  } = options;

  if (dbConnected && pool) {
    try {
      await pool.query('SELECT 1');
      return pool;
    } catch {
      dbConnected = false;
    }
  }

  const { host, port, user, database } = getDbConfigInfo();
  const password = envConfig.DB_PASSWORD;
  const ssl = getDbSslConfig();

  try {
    if (!quietOnError) {
      console.log(
        `[MySQL] Connecting to ${host}:${port} (DB: ${database}, SSL: ${ssl ? (ssl.rejectUnauthorized ? 'verify' : 'no-verify') : 'off'})...`
      );
    }

    if (isLocalHost(host)) {
      const bootstrapConn = await createBootstrapConnection({ host, port, user, password, ssl });
      await bootstrapConn.query(
        `CREATE DATABASE IF NOT EXISTS \`${database.replace(/`/g, '')}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
      );
      await bootstrapConn.end();
    }

    pool = mysql.createPool({
      host,
      port,
      user,
      password,
      database,
      ...(ssl ? { ssl } : {}),
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      enableKeepAlive: true,
      keepAliveInitialDelay: 10000,
      charset: 'utf8mb4',
      connectTimeout: 10000,
    });

    await pool.query('SELECT 1');
    dbConnected = true;

    await ensureTables(pool);

    console.log(`\x1b[32m[MySQL Connected]\x1b[0m Host: ${host}:${port} | DB: ${database}`);

    if (!skipMigrate) {
      await migrateFromJSON();
    }

    return pool;
  } catch (error) {
    dbConnected = false;
    if (!quietOnError) {
      console.error(
        `\x1b[31m[MySQL Connection Error]\x1b[0m Code: ${error.code || 'UNKNOWN'} | ${error.message}`
      );
      console.log('[Database] Falling back to local JSON data store until MySQL becomes available.');
    }
    if (autoReconnect) {
      scheduleReconnect(options);
    }
    if (throwOnError) {
      throw error;
    }
    return null;
  }
}

export async function closeDB() {
  if (reconnectTimer) {
    clearInterval(reconnectTimer);
    reconnectTimer = null;
  }
  if (pool) {
    try {
      await pool.end();
    } catch {
      // Ignore close errors during shutdown
    }
    pool = null;
    dbConnected = false;
  }
}

export default connectDB;
