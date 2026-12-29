import { io, type Socket } from 'socket.io-client';
export function createSocket(): Socket {
  return io(process.env.NEXT_PUBLIC_SOCKET_URL || 'http://localhost:3001', { withCredentials: true, autoConnect: true, transports: ['websocket', 'polling'] });
}
