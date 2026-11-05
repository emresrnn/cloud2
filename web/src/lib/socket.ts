import { io, type Socket } from 'socket.io-client';

// One socket for the whole app. The session cookie is sent with the
// handshake, so after login or logout we reconnect to pick up the change.
export const socket: Socket = io({ transports: ['websocket', 'polling'], withCredentials: true });

export function reconnectSocket() {
  socket.disconnect();
  socket.connect();
}
