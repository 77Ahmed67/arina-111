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

async function safeReadJson<T>(res: Response): Promise<{ ok: boolean; status: number; data: T | null; isJson: boolean }> {
  const text = await res.text();
  if (!text) {
    return { ok: res.ok, status: res.status, data: null, isJson: false };
  }
  try {
    return { ok: res.ok, status: res.status, data: JSON.parse(text) as T, isJson: true };
  } catch {
    return { ok: res.ok, status: res.status, data: null, isJson: false };
  }
}

async function fetchWithRetry(url: string, init?: RequestInit, retries = 1): Promise<Response> {
  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      return await fetch(url, { credentials: 'same-origin', ...init });
    } catch (err) {
      lastErr = err;
      if (i < retries) {
        await new Promise((r) => window.setTimeout(r, 350));
      }
    }
  }
  throw lastErr;
}

function formatServerStatusError(status: number, isJson: boolean, fallback: string): string {
  if (!isJson && (status === 404 || status === 405)) {
    return 'الرابط ده مش متوصل بسيرفر الغرف (404) — تأكد إنك نشرت التطبيق أو افتح الرابط المباشر أو جرّب وضع بدون سيرفر';
  }
  if (status === 401 || status === 403) {
    return 'الرابط يحتاج تسجيل دخول أو صلاحية فتح (جرب فتح رابط المشاركة العام)';
  }
  if (status >= 500) {
    return `السيرفر بيسخّن أو عليه ضغط (${status}) — جرّب كمان ثانية`;
  }
  return fallback;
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
  const mountedRef = useRef(true);
  const roomIdRef = useRef<string | null>(null);
  const playerIdRef = useRef<string | null>(null);
  const playerNameRef = useRef<string>('مقاتل');
  const wsJoinedRef = useRef<boolean>(false);

  const [connected, setConnected] = useState(false);
  const [wsJoined, setWsJoined] = useState(false);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pingMs, setPingMs] = useState(0);
  const [lastShotEvent, setLastShotEvent] = useState<ShotVisualEvent | null>(null);
  const [lastDamageEvent, setLastDamageEvent] = useState<DamageEvent | null>(null);

  roomIdRef.current = roomId;
  playerIdRef.current = playerId;
  wsJoinedRef.current = wsJoined;

  const handleServerMessage = useCallback((msg: ServerMessage) => {
    switch (msg.type) {
      case 'room:joined':
        setRoomId(msg.roomId);
        setPlayerId(msg.playerId);
        setSnapshot(msg.snapshot);
        setWsJoined(true);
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
  }, []);

  const connectWs = useCallback(() => {
    if (!mountedRef.current) return;
    if (wsRef.current && (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)) {
      return;
    }
    try {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!mountedRef.current) return;
        setConnected(true);
        setWsJoined(false);
        ws.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
        if (roomIdRef.current) {
          ws.send(
            JSON.stringify({
              type: 'room:join',
              roomId: roomIdRef.current,
              name: playerNameRef.current,
              sessionId: sessionIdRef.current,
            }),
          );
        }
      };

      ws.onmessage = (event) => {
        try {
          handleServerMessage(JSON.parse(String(event.data)) as ServerMessage);
        } catch {
          // Ignore malformed message
        }
      };

      ws.onclose = () => {
        if (!mountedRef.current) return;
        setConnected(false);
        setWsJoined(false);
        wsRef.current = null;
        if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = window.setTimeout(connectWs, 2500);
      };

      ws.onerror = () => ws.close();
    } catch {
      setConnected(false);
    }
  }, [handleServerMessage]);

  useEffect(() => {
    mountedRef.current = true;
    connectWs();
    return () => {
      mountedRef.current = false;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, [connectWs]);

  // Automatic HTTP polling fallback whenever inside a room & WebSocket is not attached to the room!
  useEffect(() => {
    if (!roomId || !playerId || (connected && wsJoined)) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/state?playerId=${encodeURIComponent(playerId)}`);
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { snapshot?: RoomSnapshot; events?: ServerMessage[] };
        if (data.snapshot) setSnapshot(data.snapshot);
        if (Array.isArray(data.events)) {
          data.events.forEach(handleServerMessage);
        }
      } catch {
        // Retry next tick
      }
    };
    void poll();
    const id = window.setInterval(() => void poll(), 450);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [roomId, playerId, connected, wsJoined, handleServerMessage]);

  const sendAction = useCallback(
    (msg: ClientMessage) => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN && wsJoinedRef.current) {
        ws.send(JSON.stringify(msg));
        return;
      }
      const rid = roomIdRef.current;
      const pid = playerIdRef.current;
      if (!rid || !pid) return;
      void fetchWithRetry(`/api/rooms/${encodeURIComponent(rid)}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: pid, sessionId: sessionIdRef.current, action: msg }),
      })
        .then(async (res) => {
          const parsed = await safeReadJson<{ snapshot?: RoomSnapshot; events?: ServerMessage[]; error?: string }>(res);
          const data = parsed.data ?? {};
          if (!parsed.ok) {
            setError(data.error || formatServerStatusError(parsed.status, parsed.isJson, 'تعذر تنفيذ الأمر داخل الغرفة'));
            return;
          }
          if (data.snapshot) setSnapshot(data.snapshot);
          if (Array.isArray(data.events)) data.events.forEach(handleServerMessage);
        })
        .catch(() => {
          setError('تعذر الاتصال بالغرفة — تأكد من الإنترنت أو الهوت سبوت');
        });
    },
    [handleServerMessage],
  );

  // Instant HTTP Create Room — NEVER blocked by WebSocket state!
  const createRoom = useCallback(
    (name: string, mode: GameMode, detectionMode: DetectionMode, team?: TeamId) => {
      setError(null);
      playerNameRef.current = name;
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'room:create', name, mode, detectionMode, team, sessionId: sessionIdRef.current }));
        return;
      }
      void fetchWithRetry('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, mode, detectionMode, team, sessionId: sessionIdRef.current }),
      })
        .then(async (res) => {
          const parsed = await safeReadJson<{ roomId?: string; playerId?: string; snapshot?: RoomSnapshot; error?: string }>(res);
          const data = parsed.data ?? {};
          if (!parsed.ok || !data.roomId || !data.playerId || !data.snapshot) {
            setError(data.error || formatServerStatusError(parsed.status, parsed.isJson, 'تعذر إنشاء الغرفة — جرّب مرة أخرى'));
            return;
          }
          setWsJoined(false);
          setRoomId(data.roomId);
          setPlayerId(data.playerId);
          setSnapshot(data.snapshot);
        })
        .catch(() => {
          setError('تعذر الاتصال بالسيرفر — تأكد من الإنترنت أو جرّب وضع بدون سيرفر');
        });
    },
    [],
  );

  // Instant HTTP Join Room — NEVER blocked by WebSocket state!
  const joinRoom = useCallback((targetRoomId: string, name: string, team?: TeamId) => {
    setError(null);
    playerNameRef.current = name;
    const cleanCode = targetRoomId.trim().toUpperCase();
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'room:join', roomId: cleanCode, name, team, sessionId: sessionIdRef.current }));
      return;
    }
    void fetchWithRetry(`/api/rooms/${encodeURIComponent(cleanCode)}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, team, sessionId: sessionIdRef.current }),
    })
      .then(async (res) => {
        const parsed = await safeReadJson<{ roomId?: string; playerId?: string; snapshot?: RoomSnapshot; error?: string }>(res);
        const data = parsed.data ?? {};
        if (!parsed.ok || !data.roomId || !data.playerId || !data.snapshot) {
          setError(data.error || formatServerStatusError(parsed.status, parsed.isJson, 'رمز الغرفة غير صحيح'));
          return;
        }
        setWsJoined(false);
        setRoomId(data.roomId);
        setPlayerId(data.playerId);
        setSnapshot(data.snapshot);
      })
      .catch(() => {
        setError('تعذر الانضمام — تأكد من الرمز والإنترنت');
      });
  }, []);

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
    createRoom,
    joinRoom,
    leaveRoom: useCallback(() => {
      sendAction({ type: 'room:leave' });
      setWsJoined(false);
      setRoomId(null);
      setPlayerId(null);
      setSnapshot(null);
    }, [sendAction]),
    setReady: useCallback((ready: boolean) => sendAction({ type: 'room:ready', ready }), [sendAction]),
    switchTeam: useCallback((team: TeamId) => sendAction({ type: 'room:team', team }), [sendAction]),
    setShirtColor: useCallback((shirtColor: HsvColor | null) => sendAction({ type: 'room:shirtColor', shirtColor }), [sendAction]),
    updateSettings: useCallback(
      (settings: { mode?: GameMode; detectionMode?: DetectionMode }) => sendAction({ type: 'room:settings', ...settings }),
      [sendAction],
    ),
    startMatch: useCallback(() => sendAction({ type: 'room:start' }), [sendAction]),
    rematch: useCallback(() => sendAction({ type: 'room:rematch' }), [sendAction]),
    selectWeapon: useCallback((weaponId: WeaponId) => sendAction({ type: 'player:weapon', weaponId }), [sendAction]),
    reloadWeapon: useCallback(() => sendAction({ type: 'player:reload' }), [sendAction]),
    fireShot: useCallback((payload) => sendAction({ type: 'player:fire', ...payload }), [sendAction]),
  };
}
