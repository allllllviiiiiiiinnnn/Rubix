import type { NoobAnimState } from './noobRig';
import type { AvatarConfig } from '../rubix/types';

export interface WirePlayer {
  id: number;
  username: string;
  avatar: AvatarConfig;
  x: number;
  y: number;
  z: number;
  facingYaw: number;
  animState: NoobAnimState;
}

export interface WireMove {
  id: number;
  x: number;
  y: number;
  z: number;
  facingYaw: number;
  animState: NoobAnimState;
}

export interface WireChatMessage {
  id: number;
  userId: number;
  sender: string;
  text: string;
  ts: number;
}

export interface MultiplayerCallbacks {
  onConnectedChange: (connected: boolean) => void;
  onInit: (selfId: number, players: WirePlayer[]) => void;
  onPlayerJoin: (player: WirePlayer) => void;
  onPlayerMove: (move: WireMove) => void;
  onPlayerLeave: (id: number) => void;
  onChatMessage: (msg: WireChatMessage) => void;
}

export interface MultiplayerClient {
  sendMove: (x: number, y: number, z: number, facingYaw: number, animState: NoobAnimState) => void;
  sendChat: (text: string) => boolean;
  isConnected: () => boolean;
  dispose: () => void;
}

/**
 * Real WebSocket client for Baseplate multiplayer (/ws/baseplate) with
 * automatic reconnect backoff and clean disposal.
 */
export function connectBaseplateMultiplayer(
  callbacks: MultiplayerCallbacks,
): MultiplayerClient {
  let ws: WebSocket | null = null;
  let disposed = false;
  let connected = false;
  let reconnectTimer = 0;
  let retryMs = 1000;

  let lastSentAt = 0;
  let lastX = NaN;
  let lastY = NaN;
  let lastZ = NaN;
  let lastYaw = NaN;
  let lastAnim: NoobAnimState | '' = '';

  const buildUrl = () => {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws/baseplate`;
  };

  const connect = () => {
    if (disposed) return;
    if (window.location.protocol === 'file:') return;

    let socket: WebSocket;
    try {
      socket = new WebSocket(buildUrl());
    } catch {
      scheduleReconnect();
      return;
    }
    ws = socket;

    socket.onopen = () => {
      if (disposed) {
        socket.close();
        return;
      }
      connected = true;
      retryMs = 1000;
      lastX = NaN;
      callbacks.onConnectedChange(true);
    };

    socket.onmessage = (event) => {
      if (disposed) return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(event.data)) as Record<string, unknown>;
      } catch {
        return;
      }
      switch (msg.type) {
        case 'init':
          if (typeof msg.selfId === 'number' && Array.isArray(msg.players)) {
            callbacks.onInit(msg.selfId, msg.players as WirePlayer[]);
          }
          break;
        case 'player:join':
          if (msg.player && typeof msg.player === 'object') {
            callbacks.onPlayerJoin(msg.player as WirePlayer);
          }
          break;
        case 'player:move':
          if (typeof msg.id === 'number') {
            callbacks.onPlayerMove(msg as unknown as WireMove);
          }
          break;
        case 'player:leave':
          if (typeof msg.id === 'number') {
            callbacks.onPlayerLeave(msg.id);
          }
          break;
        case 'chat:message':
          if (
            typeof msg.id === 'number' &&
            typeof msg.userId === 'number' &&
            typeof msg.sender === 'string' &&
            typeof msg.text === 'string'
          ) {
            callbacks.onChatMessage(msg as unknown as WireChatMessage);
          }
          break;
        default:
          break;
      }
    };

    socket.onclose = () => {
      if (ws === socket) ws = null;
      if (connected) {
        connected = false;
        callbacks.onConnectedChange(false);
      }
      if (!disposed) {
        scheduleReconnect();
      }
    };

    socket.onerror = () => {
      // onclose handles reconnect cleanly
    };
  };

  const scheduleReconnect = () => {
    if (disposed) return;
    window.clearTimeout(reconnectTimer);
    reconnectTimer = window.setTimeout(connect, retryMs);
    retryMs = Math.min(10000, Math.floor(retryMs * 1.6));
  };

  connect();

  return {
    sendMove: (x, y, z, facingYaw, animState) => {
      if (!connected || !ws || ws.readyState !== WebSocket.OPEN) return;
      const now = performance.now();
      if (now - lastSentAt < 50) return; // 20 Hz max
      const changed =
        Math.abs(x - lastX) > 0.015 ||
        Math.abs(y - lastY) > 0.015 ||
        Math.abs(z - lastZ) > 0.015 ||
        Math.abs(facingYaw - lastYaw) > 0.02 ||
        animState !== lastAnim ||
        Number.isNaN(lastX);
      if (!changed) return;

      lastSentAt = now;
      lastX = x;
      lastY = y;
      lastZ = z;
      lastYaw = facingYaw;
      lastAnim = animState;

      ws.send(
        JSON.stringify({
          type: 'move',
          x: Math.round(x * 100) / 100,
          y: Math.round(y * 100) / 100,
          z: Math.round(z * 100) / 100,
          facingYaw: Math.round(facingYaw * 1000) / 1000,
          animState,
        }),
      );
    },
    sendChat: (text) => {
      if (!connected || !ws || ws.readyState !== WebSocket.OPEN) return false;
      ws.send(JSON.stringify({ type: 'chat', text }));
      return true;
    },
    isConnected: () => connected,
    dispose: () => {
      disposed = true;
      connected = false;
      window.clearTimeout(reconnectTimer);
      if (ws) {
        try {
          ws.close(1000, 'Left game');
        } catch {
          // ignore
        }
        ws = null;
      }
    },
  };
}
