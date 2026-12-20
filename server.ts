import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import {
  MAX_PLAYERS_PER_ROOM,
  MAX_TEAM_SIZE,
  PLAYER_MAX_HP,
  TARGET_TEAM_KILLS,
  TEAMS,
  WEAPONS,
  createInitialAmmoMap,
  createInitialReserveMap,
} from './src/shared/types.ts';
import type {
  ClientMessage,
  DamageEvent,
  DetectionMode,
  GameMode,
  HsvColor,
  KillFeedItem,
  PlayerState,
  RoomSnapshot,
  ServerMessage,
  ShotVisualEvent,
  TeamId,
  WeaponId,
} from './src/shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

interface InternalRoom {
  id: string;
  mode: GameMode;
  detectionMode: DetectionMode;
  phase: 'lobby' | 'countdown' | 'playing' | 'ended';
  hostId: string;
  countdownEndsAt: number;
  matchStartedAt: number;
  matchEndsAt: number;
  winnerTeam: TeamId | null;
  winnerName: string | null;
  teamScores: Record<TeamId, number>;
  players: Map<string, PlayerState>;
  playerSessions: Map<string, string>;
  pendingEvents: Map<string, ServerMessage[]>; // for HTTP fallback polling clients
  killFeed: KillFeedItem[];
  lastBroadcastAt: number;
  dirty: boolean;
  createdAt: number;
}

interface ClientConn {
  ws: WebSocket;
  roomId: string | null;
  playerId: string | null;
  sessionId: string | null;
}

const rooms = new Map<string, InternalRoom>();
const clients = new Set<ClientConn>();

function randomRoomCode(): string {
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
  }
  return rooms.has(code) ? randomRoomCode() : code;
}

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-4)}`;
}

function sanitizeName(raw: string): string {
  const trimmed = String(raw || '').trim().slice(0, 18);
  return trimmed.length > 0 ? trimmed : 'مقاتل';
}

function sanitizeShirtColor(input: HsvColor | null): HsvColor | null {
  if (!input || typeof input !== 'object') return null;
  const h = Number(input.h);
  const s = Number(input.s);
  const v = Number(input.v);
  const hex = typeof input.hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(input.hex) ? input.hex : '#38bdf8';
  if (!Number.isFinite(h) || !Number.isFinite(s) || !Number.isFinite(v)) return null;
  return {
    h: Math.max(0, Math.min(360, h)),
    s: Math.max(0, Math.min(1, s)),
    v: Math.max(0, Math.min(1, v)),
    hex,
  };
}

function teamCount(room: InternalRoom, team: TeamId): number {
  let count = 0;
  for (const p of room.players.values()) {
    if (p.team === team) count += 1;
  }
  return count;
}

function pickTeamForJoin(room: InternalRoom, preferred?: TeamId): TeamId | null {
  const alphaCount = teamCount(room, 'alpha');
  const bravoCount = teamCount(room, 'bravo');
  if (preferred === 'alpha' && alphaCount < MAX_TEAM_SIZE) return 'alpha';
  if (preferred === 'bravo' && bravoCount < MAX_TEAM_SIZE) return 'bravo';
  if (alphaCount <= bravoCount && alphaCount < MAX_TEAM_SIZE) return 'alpha';
  if (bravoCount < MAX_TEAM_SIZE) return 'bravo';
  if (alphaCount < MAX_TEAM_SIZE) return 'alpha';
  return null;
}

function createInitialAmmo(): Record<WeaponId, number> {
  return createInitialAmmoMap();
}

function createInitialReserve(): Record<WeaponId, number> {
  return createInitialReserveMap();
}

function createPlayer(id: string, name: string, team: TeamId, isHost: boolean): PlayerState {
  return {
    id,
    name: sanitizeName(name),
    team,
    color: TEAMS[team].color,
    shirtColor: null,
    isHost,
    ready: isHost,
    connected: true,
    alive: true,
    hp: PLAYER_MAX_HP,
    maxHp: PLAYER_MAX_HP,
    kills: 0,
    deaths: 0,
    damageDealt: 0,
    weaponId: 'm416',
    ammo: createInitialAmmo(),
    reserve: createInitialReserve(),
    reloadingUntil: 0,
    lastShotAt: 0,
    hitFlashUntil: 0,
    respawnAt: 0,
  };
}

function addKillFeed(room: InternalRoom, item: Omit<KillFeedItem, 'id' | 'timestamp'>): void {
  room.killFeed.unshift({
    id: uid('kf'),
    timestamp: Date.now(),
    ...item,
  });
  if (room.killFeed.length > 5) room.killFeed.pop();
}

function buildSnapshot(room: InternalRoom): RoomSnapshot {
  return {
    id: room.id,
    mode: room.mode,
    detectionMode: room.detectionMode,
    phase: room.phase,
    hostId: room.hostId,
    countdownEndsAt: room.countdownEndsAt,
    matchStartedAt: room.matchStartedAt,
    matchEndsAt: room.matchEndsAt,
    winnerTeam: room.winnerTeam,
    winnerName: room.winnerName,
    teamScores: { ...room.teamScores },
    targetKills: TARGET_TEAM_KILLS,
    serverTime: Date.now(),
    players: Array.from(room.players.values()),
    killFeed: room.killFeed,
  };
}

function queueEvent(room: InternalRoom, playerId: string, msg: ServerMessage): void {
  const list = room.pendingEvents.get(playerId) ?? [];
  list.push(msg);
  if (list.length > 16) list.shift();
  room.pendingEvents.set(playerId, list);
}

function flushEvents(room: InternalRoom, playerId: string): ServerMessage[] {
  const list = room.pendingEvents.get(playerId) ?? [];
  room.pendingEvents.set(playerId, []);
  return list;
}

function sendJson(ws: WebSocket, payload: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastToRoom(room: InternalRoom, payload: ServerMessage, excludeConn?: ClientConn): void {
  const encoded = JSON.stringify(payload);
  for (const conn of clients) {
    if (conn.roomId === room.id && conn !== excludeConn && conn.ws.readyState === WebSocket.OPEN) {
      conn.ws.send(encoded);
    }
  }
  if (payload.type === 'shot:event') {
    for (const pid of room.players.keys()) {
      queueEvent(room, pid, payload);
    }
  }
}

function sendToPlayer(room: InternalRoom, playerId: string, payload: ServerMessage): void {
  let deliveredWs = false;
  for (const conn of clients) {
    if (conn.roomId === room.id && conn.playerId === playerId && conn.ws.readyState === WebSocket.OPEN) {
      conn.ws.send(JSON.stringify(payload));
      deliveredWs = true;
    }
  }
  if (!deliveredWs) {
    queueEvent(room, playerId, payload);
  }
}

function createNewRoom(name: string, mode: GameMode, detectionMode: DetectionMode, team: TeamId | undefined, sessionId: string) {
  const id = randomRoomCode();
  const playerId = uid('p');
  const chosenTeam: TeamId = team === 'bravo' ? 'bravo' : 'alpha';
  const host = createPlayer(playerId, name, chosenTeam, true);
  const room: InternalRoom = {
    id,
    mode: mode === 'respawn' ? 'respawn' : 'elimination',
    detectionMode: detectionMode === 'free' ? 'free' : 'color',
    phase: 'lobby',
    hostId: playerId,
    countdownEndsAt: 0,
    matchStartedAt: 0,
    matchEndsAt: 0,
    winnerTeam: null,
    winnerName: null,
    teamScores: { alpha: 0, bravo: 0 },
    players: new Map([[playerId, host]]),
    playerSessions: new Map([[sessionId, playerId]]),
    pendingEvents: new Map(),
    killFeed: [],
    lastBroadcastAt: 0,
    dirty: true,
    createdAt: Date.now(),
  };
  rooms.set(id, room);
  return { room, player: host };
}

function joinExistingRoom(roomIdRaw: string, name: string, teamPref: TeamId | undefined, sessionId: string) {
  const roomId = String(roomIdRaw || '').toUpperCase().trim();
  const room = rooms.get(roomId);
  if (!room) return { error: 'رمز الغرفة غير صحيح أو انتهت الغرفة' } as const;
  const existingPlayerId = room.playerSessions.get(sessionId);
  let player: PlayerState;

  if (existingPlayerId && room.players.has(existingPlayerId)) {
    player = room.players.get(existingPlayerId)!;
    player.connected = true;
    player.name = sanitizeName(name);
  } else {
    if (room.players.size >= MAX_PLAYERS_PER_ROOM) {
      return { error: 'الغرفة ممتلئة (4 ضد 4 الحد الأقصى)' } as const;
    }
    const team = pickTeamForJoin(room, teamPref);
    if (!team) {
      return { error: 'الفريقين ممتلئين (4 لاعبين لكل فريق)' } as const;
    }
    const playerId = uid('p');
    player = createPlayer(playerId, name, team, false);
    room.players.set(playerId, player);
    room.playerSessions.set(sessionId, playerId);
  }
  room.dirty = true;
  return { room, player } as const;
}

function startMatch(room: InternalRoom): void {
  const now = Date.now();
  room.phase = 'countdown';
  room.countdownEndsAt = now + 3000;
  room.matchStartedAt = now + 3000;
  room.matchEndsAt = room.mode === 'respawn' ? now + 3000 + 240000 : now + 3000 + 600000;
  room.winnerTeam = null;
  room.winnerName = null;
  room.teamScores = { alpha: 0, bravo: 0 };
  room.killFeed = [];

  for (const p of room.players.values()) {
    p.color = TEAMS[p.team].color;
    p.alive = true;
    p.hp = PLAYER_MAX_HP;
    p.maxHp = PLAYER_MAX_HP;
    p.kills = 0;
    p.deaths = 0;
    p.damageDealt = 0;
    p.weaponId = 'm416';
    p.ammo = createInitialAmmo();
    p.reserve = createInitialReserve();
    p.reloadingUntil = 0;
    p.lastShotAt = 0;
    p.hitFlashUntil = 0;
    p.respawnAt = 0;
  }
  room.dirty = true;
}

function checkMatchEnd(room: InternalRoom): void {
  if (room.phase !== 'playing') return;
  const players = Array.from(room.players.values());
  const now = Date.now();

  if (room.mode === 'elimination') {
    const hasAlpha = players.some((p) => p.team === 'alpha');
    const hasBravo = players.some((p) => p.team === 'bravo');
    const aliveAlpha = players.filter((p) => p.team === 'alpha' && p.alive);
    const aliveBravo = players.filter((p) => p.team === 'bravo' && p.alive);

    if (hasAlpha && hasBravo) {
      if (aliveAlpha.length === 0 && aliveBravo.length > 0) {
        room.phase = 'ended';
        room.winnerTeam = 'bravo';
        room.winnerName = TEAMS.bravo.name;
        room.dirty = true;
      } else if (aliveBravo.length === 0 && aliveAlpha.length > 0) {
        room.phase = 'ended';
        room.winnerTeam = 'alpha';
        room.winnerName = TEAMS.alpha.name;
        room.dirty = true;
      } else if (aliveAlpha.length === 0 && aliveBravo.length === 0) {
        room.phase = 'ended';
        room.winnerTeam = null;
        room.winnerName = 'تعادل';
        room.dirty = true;
      }
    }
  } else {
    const alphaWon = room.teamScores.alpha >= TARGET_TEAM_KILLS;
    const bravoWon = room.teamScores.bravo >= TARGET_TEAM_KILLS;
    if (alphaWon || bravoWon || now >= room.matchEndsAt) {
      let winTeam: TeamId | null = null;
      if (room.teamScores.alpha > room.teamScores.bravo) winTeam = 'alpha';
      else if (room.teamScores.bravo > room.teamScores.alpha) winTeam = 'bravo';
      room.phase = 'ended';
      room.winnerTeam = winTeam;
      room.winnerName = winTeam ? TEAMS[winTeam].name : 'تعادل';
      room.dirty = true;
    }
  }
}

function handleFire(
  room: InternalRoom,
  shooter: PlayerState,
  msg: { weaponId: WeaponId; targetId: string | null; headshot: boolean; confidence: number; proofDataUrl?: string | null },
): void {
  const now = Date.now();
  if (room.phase !== 'playing' || !shooter.alive) return;
  if (shooter.reloadingUntil > now) return;

  const weaponId: WeaponId = WEAPONS[msg.weaponId] ? msg.weaponId : shooter.weaponId;
  shooter.weaponId = weaponId;
  const weapon = WEAPONS[weaponId];

  if (now - shooter.lastShotAt < weapon.fireRateMs * 0.8) return;
  if ((shooter.ammo[weaponId] ?? 0) <= 0) return;

  shooter.ammo[weaponId] -= 1;
  shooter.lastShotAt = now;

  let hitTarget: PlayerState | null = null;
  let headshot = false;
  let damage = 0;

  if (msg.targetId) {
    const candidate = room.players.get(msg.targetId);
    const minConf = room.detectionMode === 'free' ? 0 : 0.12;
    if (candidate && candidate.id !== shooter.id && candidate.team !== shooter.team && candidate.alive && msg.confidence >= minConf) {
      hitTarget = candidate;
      headshot = Boolean(msg.headshot);
      damage = Math.round(weapon.damage * (headshot ? weapon.headshotMult : 1));
      candidate.hp = Math.max(0, candidate.hp - damage);
      candidate.hitFlashUntil = now + 260;
      shooter.damageDealt += damage;

      const safeProof =
        typeof msg.proofDataUrl === 'string' &&
        msg.proofDataUrl.startsWith('data:image/jpeg;base64,') &&
        msg.proofDataUrl.length <= 48000
          ? msg.proofDataUrl
          : null;

      const dmgEvt: DamageEvent = {
        attackerId: shooter.id,
        attackerName: shooter.name,
        weaponName: weapon.name,
        damage,
        headshot,
        proofDataUrl: safeProof,
        timestamp: now,
      };
      sendToPlayer(room, candidate.id, { type: 'damage:received', event: dmgEvt });

      if (candidate.hp <= 0) {
        candidate.alive = false;
        candidate.deaths += 1;
        shooter.kills += 1;
        room.teamScores[shooter.team] += 1;
        addKillFeed(room, {
          killerName: shooter.name,
          victimName: candidate.name,
          weaponName: weapon.name,
          headshot,
        });
        if (room.mode === 'respawn') candidate.respawnAt = now + 5000;
        checkMatchEnd(room);
      }
    }
  }

  const shotEvt: ShotVisualEvent = {
    shooterId: shooter.id,
    shooterName: shooter.name,
    weaponId,
    targetHit: Boolean(hitTarget),
    headshot,
    victimId: hitTarget ? hitTarget.id : null,
    victimName: hitTarget ? hitTarget.name : null,
    damage,
    timestamp: now,
  };
  broadcastToRoom(room, { type: 'shot:event', event: shotEvt });
  room.dirty = true;
}

function applyRoomAction(room: InternalRoom, player: PlayerState, msg: ClientMessage): string | null {
  switch (msg.type) {
    case 'room:ready':
      player.ready = Boolean(msg.ready);
      room.dirty = true;
      break;
    case 'room:team': {
      if (room.phase !== 'lobby') return null;
      const targetTeam: TeamId = msg.team === 'bravo' ? 'bravo' : 'alpha';
      if (player.team === targetTeam) return null;
      if (teamCount(room, targetTeam) >= MAX_TEAM_SIZE) {
        return `${TEAMS[targetTeam].name} مكتمل (4 لاعبين)`;
      }
      player.team = targetTeam;
      player.color = TEAMS[targetTeam].color;
      room.dirty = true;
      break;
    }
    case 'room:shirtColor':
      player.shirtColor = sanitizeShirtColor(msg.shirtColor);
      room.dirty = true;
      break;
    case 'room:settings':
      if (room.hostId !== player.id || room.phase !== 'lobby') return null;
      if (msg.mode === 'elimination' || msg.mode === 'respawn') room.mode = msg.mode;
      if (msg.detectionMode === 'color' || msg.detectionMode === 'free') room.detectionMode = msg.detectionMode;
      room.dirty = true;
      break;
    case 'room:start':
    case 'room:rematch':
      if (room.hostId !== player.id) return null;
      startMatch(room);
      broadcastToRoom(room, { type: 'room:state', snapshot: buildSnapshot(room) });
      break;
    case 'player:weapon':
      if (WEAPONS[msg.weaponId]) {
        player.weaponId = msg.weaponId;
        player.reloadingUntil = 0;
        room.dirty = true;
      }
      break;
    case 'player:reload': {
      const w = WEAPONS[player.weaponId];
      if (player.reloadingUntil === 0 && player.ammo[player.weaponId] < w.magSize && player.reserve[player.weaponId] > 0) {
        player.reloadingUntil = Date.now() + w.reloadMs;
        room.dirty = true;
      }
      break;
    }
    case 'player:fire':
      handleFire(room, player, msg);
      break;
  }
  return null;
}

function handleDisconnect(conn: ClientConn): void {
  clients.delete(conn);
  if (!conn.roomId || !conn.playerId) return;
  const room = rooms.get(conn.roomId);
  if (!room) return;
  const player = room.players.get(conn.playerId);
  if (player) {
    player.connected = false;
    room.dirty = true;
    if (room.phase === 'lobby' && room.hostId === player.id) {
      const nextHost = Array.from(room.players.values()).find((p) => p.connected && p.id !== player.id);
      if (nextHost) {
        player.isHost = false;
        nextHost.isHost = true;
        room.hostId = nextHost.id;
      }
    }
  }
}

function removePlayerFromRoom(roomId: string, playerId: string, sessionId: string | null): void {
  const room = rooms.get(roomId);
  if (!room) return;
  const leaving = room.players.get(playerId);
  if (!leaving) return;
  room.players.delete(playerId);
  if (sessionId) room.playerSessions.delete(sessionId);
  if (room.hostId === leaving.id) {
    const nextHost = Array.from(room.players.values())[0];
    if (nextHost) {
      nextHost.isHost = true;
      room.hostId = nextHost.id;
    }
  }
  if (room.players.size === 0) {
    rooms.delete(room.id);
  } else {
    checkMatchEnd(room);
    room.dirty = true;
  }
}

setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (room.players.size === 0 && now - room.createdAt > 600000) {
      rooms.delete(room.id);
      continue;
    }
    if (room.phase === 'countdown' && now >= room.countdownEndsAt) {
      room.phase = 'playing';
      room.matchStartedAt = now;
      room.dirty = true;
    }
    if (room.phase === 'playing') {
      for (const p of room.players.values()) {
        if (p.reloadingUntil > 0 && now >= p.reloadingUntil) {
          const w = WEAPONS[p.weaponId];
          const take = Math.min(w.magSize - p.ammo[p.weaponId], p.reserve[p.weaponId]);
          p.ammo[p.weaponId] += take;
          p.reserve[p.weaponId] -= take;
          p.reloadingUntil = 0;
          room.dirty = true;
        }
        if (!p.alive && p.respawnAt > 0 && now >= p.respawnAt) {
          p.alive = true;
          p.hp = PLAYER_MAX_HP;
          p.ammo = createInitialAmmo();
          p.respawnAt = 0;
          room.dirty = true;
        }
      }
      if (room.mode === 'respawn' && now >= room.matchEndsAt) {
        checkMatchEnd(room);
      }
    }
    if (room.dirty && now - room.lastBroadcastAt >= 60) {
      room.lastBroadcastAt = now;
      room.dirty = false;
      broadcastToRoom(room, { type: 'room:state', snapshot: buildSnapshot(room) });
    }
  }
}, 50);

async function bootstrap(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '160kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, activeRooms: rooms.size, connectedPlayers: clients.size });
  });

  // HTTP REST fallback routes (so rooms work reliably even if a mobile proxy blocks WebSockets!)
  app.post('/api/rooms', (req, res) => {
    const body = req.body ?? {};
    const sessionId = String(body.sessionId || uid('s'));
    const { room, player } = createNewRoom(
      String(body.name || 'مقاتل'),
      body.mode === 'respawn' ? 'respawn' : 'elimination',
      body.detectionMode === 'free' ? 'free' : 'color',
      body.team === 'bravo' ? 'bravo' : 'alpha',
      sessionId,
    );
    res.json({
      roomId: room.id,
      playerId: player.id,
      sessionId,
      snapshot: buildSnapshot(room),
    });
  });

  app.post('/api/rooms/:code/join', (req, res) => {
    const body = req.body ?? {};
    const sessionId = String(body.sessionId || uid('s'));
    const result = joinExistingRoom(
      String(req.params.code || ''),
      String(body.name || 'مقاتل'),
      body.team === 'bravo' ? 'bravo' : body.team === 'alpha' ? 'alpha' : undefined,
      sessionId,
    );
    if ('error' in result) {
      res.status(404).json({ error: result.error });
      return;
    }
    broadcastToRoom(result.room, { type: 'room:state', snapshot: buildSnapshot(result.room) });
    res.json({
      roomId: result.room.id,
      playerId: result.player.id,
      sessionId,
      snapshot: buildSnapshot(result.room),
    });
  });

  app.get('/api/rooms/:code/state', (req, res) => {
    const code = String(req.params.code || '').toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ error: 'انتهت الغرفة' });
      return;
    }
    const playerId = String(req.query.playerId || '');
    const events = playerId ? flushEvents(room, playerId) : [];
    res.json({ snapshot: buildSnapshot(room), events });
  });

  app.post('/api/rooms/:code/action', (req, res) => {
    const code = String(req.params.code || '').toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ error: 'الغرفة غير موجودة' });
      return;
    }
    const playerId = String(req.body?.playerId || '');
    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : null;
    const msg = req.body?.action as ClientMessage | undefined;
    if (!msg) {
      res.status(400).json({ error: 'طلب غير صالح' });
      return;
    }
    if (msg.type === 'room:leave') {
      removePlayerFromRoom(room.id, playerId, sessionId);
      res.json({ ok: true });
      return;
    }
    const player = room.players.get(playerId);
    if (!player) {
      res.status(403).json({ error: 'اللاعب غير موجود في الغرفة' });
      return;
    }
    const errMsg = applyRoomAction(room, player, msg);
    if (errMsg) {
      res.status(400).json({ error: errMsg });
      return;
    }
    res.json({ snapshot: buildSnapshot(room), events: flushEvents(room, playerId) });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 128 * 1024 });

  wss.on('connection', (ws) => {
    const conn: ClientConn = { ws, roomId: null, playerId: null, sessionId: null };
    clients.add(conn);

    ws.on('message', (rawData) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(String(rawData)) as ClientMessage;
      } catch {
        return;
      }

      if (msg.type === 'ping') {
        sendJson(ws, { type: 'pong', ts: msg.ts, serverTime: Date.now() });
        return;
      }

      if (msg.type === 'room:create') {
        if (conn.roomId && conn.playerId) removePlayerFromRoom(conn.roomId, conn.playerId, conn.sessionId);
        const sessionId = msg.sessionId || uid('s');
        const { room, player } = createNewRoom(msg.name, msg.mode, msg.detectionMode, msg.team, sessionId);
        conn.roomId = room.id;
        conn.playerId = player.id;
        conn.sessionId = sessionId;
        sendJson(ws, { type: 'room:joined', roomId: room.id, playerId: player.id, sessionId, snapshot: buildSnapshot(room) });
        return;
      }

      if (msg.type === 'room:join') {
        const sessionId = msg.sessionId || uid('s');
        const result = joinExistingRoom(msg.roomId, msg.name, msg.team, sessionId);
        if ('error' in result) {
          sendJson(ws, { type: 'room:error', message: result.error || 'تعذر الانضمام للغرفة' });
          return;
        }
        if (conn.roomId && conn.playerId && conn.roomId !== result.room.id) {
          removePlayerFromRoom(conn.roomId, conn.playerId, conn.sessionId);
        }
        conn.roomId = result.room.id;
        conn.playerId = result.player.id;
        conn.sessionId = sessionId;
        sendJson(ws, { type: 'room:joined', roomId: result.room.id, playerId: result.player.id, sessionId, snapshot: buildSnapshot(result.room) });
        broadcastToRoom(result.room, { type: 'room:state', snapshot: buildSnapshot(result.room) }, conn);
        return;
      }

      if (msg.type === 'room:leave') {
        if (conn.roomId && conn.playerId) removePlayerFromRoom(conn.roomId, conn.playerId, conn.sessionId);
        conn.roomId = null;
        conn.playerId = null;
        return;
      }

      if (!conn.roomId || !conn.playerId) return;
      const room = rooms.get(conn.roomId);
      if (!room) return;
      const player = room.players.get(conn.playerId);
      if (!player) return;

      const errMsg = applyRoomAction(room, player, msg);
      if (errMsg) sendJson(ws, { type: 'room:error', message: errMsg });
    });

    ws.on('close', () => handleDisconnect(conn));
    ws.on('error', () => handleDisconnect(conn));
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    // Vite 8's /@vite/client opens an HMR WebSocket unconditionally even when
    // hmr/ws are disabled, which fails inside reverse-proxied middlewareMode.
    // Strip only the unconditional transport.connect(...) call while keeping
    // style injection exports (updateStyle, removeStyle, createHotContext) intact.
    app.get('/@vite/client', async (req, res, next) => {
      try {
        const result = await vite.transformRequest(req.originalUrl || '/@vite/client');
        if (!result) return next();
        const patched = result.code
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR WebSocket disabled in middlewareMode */',
          )
          .replace(
            'else throw new SendBeforeConnectError("send was called before connect");',
            'else return;',
          )
          .replace(
            'else throw new SendBeforeConnectError("invoke was called before connect");',
            'else return;',
          );
        res.status(200).set({
          'Content-Type': 'application/javascript; charset=utf-8',
          'Cache-Control': 'no-cache',
        });
        res.end(patched);
      } catch {
        next();
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`AR Laser Tag server listening on http://localhost:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
