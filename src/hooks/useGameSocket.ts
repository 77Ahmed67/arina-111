import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ClientMessage,
  DamageEvent,
  DetectionMode,
  GameMode,
  HsvColor,
  RoomSnapshot,
  ServerMessage,
  ShotVisualEvent,
  TeamId,
  WeaponId,
} from '../shared/types';

function getOrCreateSessionId(): string {
  try {
    const key = 'ar_room_session_id';
    const existing = localStorage.getItem(key);
    if (existing) return existing;
    const created = `ses_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
    localStorage.setItem(key, created);
    return created;
  } catch {
    return `ses_${Math.random().toString(36).slice(2, 10)}`;
  }
}

export interface GameSocketState {
  connected: boolean;
  roomId: string | null;
  playerId: string | null;
  snapshot: RoomSnapshot | null;
  error: string | null;
  pingMs: number;
  lastShotEvent: ShotVisualEvent | null;
  lastDamageEvent: DamageEvent | null;
  clearError: () => void;
  createRoom: (name: string, mode: GameMode, detectionMode: DetectionMode, team?: TeamId) => void;
  joinRoom: (roomId: string, name: string, team?: TeamId) => void;
  leaveRoom: () => void;
  setReady: (ready: boolean) => void;
  switchTeam: (team: TeamId) => void;
  setShirtColor: (color: HsvColor | null) => void;
  updateSettings: (settings: { mode?: GameMode; detectionMode?: DetectionMode }) => void;
  startMatch: () => void;
  rematch: () => void;
  selectWeapon: (weaponId: WeaponId) => void;
  reloadWeapon: () => void;
  fireShot: (payload: {
    weaponId: WeaponId;
    targetId: string | null;
    headshot: boolean;
    confidence: number;
    proofDataUrl?: string | null;
  }) => void;
}

export function useGameSocket(): GameSocketState {
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const sessionIdRef = useRef<string>(getOrCreateSessionId());
  const pendingRef = useRef<ClientMessage[]>([]);
  const mountedRef = useRef(true);

  const [connected, setConnected] = useState(false);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pingMs, setPingMs] = useState(0);
  const [lastShotEvent, setLastShotEvent] = useState<ShotVisualEvent | null>(null);
  const [lastDamageEvent, setLastDamageEvent] = useState<DamageEvent | null>(null);

  const sendRaw = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    } else if (msg.type === 'room:create' || msg.type === 'room:join') {
      pendingRef.current.push(msg);
    }
  }, []);

  const connect = useCallback(() => {
    if (!mountedRef.current) return;
    if (wsRef.current && (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
    wsRef.current = ws;

    ws.onopen = () => {
      if (!mountedRef.current) return;
      setConnected(true);
      setError(null);
      while (pendingRef.current.length > 0) {
        const queued = pendingRef.current.shift();
        if (queued) ws.send(JSON.stringify(queued));
      }
      ws.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
    };

    ws.onmessage = (event) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(event.data)) as ServerMessage;
      } catch {
        return;
      }
      switch (msg.type) {
        case 'room:joined':
          setRoomId(msg.roomId);
          setPlayerId(msg.playerId);
          setSnapshot(msg.snapshot);
          setError(null);
          break;
        case 'room:state':
          setSnapshot(msg.snapshot);
          break;
        case 'room:error':
          setError(msg.message);
          break;
        case 'shot:event':
          setLastShotEvent(msg.event);
          break;
        case 'damage:received':
          setLastDamageEvent(msg.event);
          break;
        case 'pong':
          setPingMs(Math.max(1, Date.now() - msg.ts));
          break;
      }
    };

    ws.onclose = () => {
      if (!mountedRef.current) return;
      setConnected(false);
      wsRef.current = null;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = window.setTimeout(connect, 1800);
    };

    ws.onerror = () => {
      ws.close();
    };
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    connect();
    const pingTimer = window.setInterval(() => {
      sendRaw({ type: 'ping', ts: Date.now() });
    }, 6000);
    return () => {
      mountedRef.current = false;
      window.clearInterval(pingTimer);
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, [connect, sendRaw]);

  return {
    connected,
    roomId,
    playerId,
    snapshot,
    error,
    pingMs,
    lastShotEvent,
    lastDamageEvent,
    clearError: useCallback(() => setError(null), []),
    createRoom: useCallback(
      (name: string, mode: GameMode, detectionMode: DetectionMode, team?: TeamId) => {
        sendRaw({ type: 'room:create', name, mode, detectionMode, team, sessionId: sessionIdRef.current });
      },
      [sendRaw],
    ),
    joinRoom: useCallback(
      (targetRoomId: string, name: string, team?: TeamId) => {
        sendRaw({ type: 'room:join', roomId: targetRoomId, name, team, sessionId: sessionIdRef.current });
      },
      [sendRaw],
    ),
    leaveRoom: useCallback(() => {
      sendRaw({ type: 'room:leave' });
      setRoomId(null);
      setPlayerId(null);
      setSnapshot(null);
    }, [sendRaw]),
    setReady: useCallback((ready: boolean) => sendRaw({ type: 'room:ready', ready }), [sendRaw]),
    switchTeam: useCallback((team: TeamId) => sendRaw({ type: 'room:team', team }), [sendRaw]),
    setShirtColor: useCallback((shirtColor: HsvColor | null) => sendRaw({ type: 'room:shirtColor', shirtColor }), [sendRaw]),
    updateSettings: useCallback(
      (settings: { mode?: GameMode; detectionMode?: DetectionMode }) =>
        sendRaw({ type: 'room:settings', ...settings }),
      [sendRaw],
    ),
    startMatch: useCallback(() => sendRaw({ type: 'room:start' }), [sendRaw]),
    rematch: useCallback(() => sendRaw({ type: 'room:rematch' }), [sendRaw]),
    selectWeapon: useCallback((weaponId: WeaponId) => sendRaw({ type: 'player:weapon', weaponId }), [sendRaw]),
    reloadWeapon: useCallback(() => sendRaw({ type: 'player:reload' }), [sendRaw]),
    fireShot: useCallback((payload) => sendRaw({ type: 'player:fire', ...payload }), [sendRaw]),
  };
}
