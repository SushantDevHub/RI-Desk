import { io } from 'socket.io-client';
import { API_ROOT } from '../config/api.js';

/**
 * Opens an authenticated Socket.IO client connection to RI-Desk.
 * Supports both staff JWTs and client Support Center JWTs cleanly.
 */
export function createRealtimeSocket(token) {
  if (!token) return null;
  return io(API_ROOT, {
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 8000,
  });
}
