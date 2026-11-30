import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Explicitly resolve .env path relative to backend directory
const backendEnvPath = path.resolve(__dirname, '..', '.env');
const rootEnvPath = path.resolve(__dirname, '..', '..', '.env');

let loadedPath = null;

if (fs.existsSync(backendEnvPath)) {
  dotenv.config({ path: backendEnvPath });
  loadedPath = backendEnvPath;
} else if (fs.existsSync(rootEnvPath)) {
  dotenv.config({ path: rootEnvPath });
  loadedPath = rootEnvPath;
} else {
  dotenv.config();
  loadedPath = 'process.cwd()/.env';
}

const cleanEnvStr = (val, fallback = '') =>
  typeof val === 'string' ? val.trim().replace(/^["']|["']$/g, '') : fallback;

if (typeof process.env.JWT_SECRET === 'string') {
  process.env.JWT_SECRET = cleanEnvStr(process.env.JWT_SECRET, '');
}

const jwtSecret = cleanEnvStr(process.env.JWT_SECRET, '');
if (!jwtSecret || jwtSecret.includes('replace_with') || jwtSecret.length < 16) {
  console.warn(
    '\x1b[33m[Security Warning]\x1b[0m JWT_SECRET in backend/.env is missing, placeholder, or shorter than 16 characters.'
  );
}

const dbHost = cleanEnvStr(process.env.DB_HOST, '127.0.0.1') || '127.0.0.1';
const dbPort = Number(cleanEnvStr(process.env.DB_PORT, '3306')) || 3306;
const dbUser = cleanEnvStr(process.env.DB_USER, 'root') || 'root';
const dbPassword = cleanEnvStr(process.env.DB_PASSWORD, '');
const dbName = cleanEnvStr(process.env.DB_NAME, 'ri_desk') || 'ri_desk';

export const envConfig = {
  PORT: Number(process.env.PORT) || 4000,
  JWT_SECRET: jwtSecret,
  DB_HOST: dbHost,
  DB_PORT: dbPort,
  DB_USER: dbUser,
  DB_PASSWORD: dbPassword,
  DB_NAME: dbName,
  ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173',
  loadedPath,
};

export default envConfig;
