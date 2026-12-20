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
} from './src/shared/types.ts';
import type {
  ClientMessage,
  DetectionMode,
  GameMode,
  HsvColor,
  KillFeedItem,
  PlayerState,
  RoomSnapshot,
  ServerMessage,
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
  return {
    m416: WEAPONS.m416.magSize,
    akm: WEAPONS.akm.magSize,
    ump45: WEAPONS.ump45.magSize,
    awm: WEAPONS.awm.magSize,
  };
}

function createInitialReserve(): Record<WeaponId, number> {
  return {
    m416: 120,
    akm: 90,
    ump45: 100,
    awm: 15,
  };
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

function sendJson(ws: WebSocket, payload: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastToRoom(roomId: string, payload: ServerMessage, excludeConn?: ClientConn): void {
  const encoded = JSON.stringify(payload);
  for (const conn of clients) {
    if (conn.roomId === roomId && conn !== excludeConn && conn.ws.readyState === WebSocket.OPEN) {
      conn.ws.send(encoded);
    }
  }
}

function sendToPlayer(roomId: string, playerId: string, payload: ServerMessage): void {
  for (const conn of clients) {
    if (conn.roomId === roomId && conn.playerId === playerId && conn.ws.readyState === WebSocket.OPEN) {
      conn.ws.send(JSON.stringify(payload));
    }
  }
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
    // Strict server-side validation: must be alive, on the OPPOSING team (no friendly fire!)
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

      sendToPlayer(room.id, candidate.id, {
        type: 'damage:received',
        event: {
          attackerId: shooter.id,
          attackerName: shooter.name,
          weaponName: weapon.name,
          damage,
          headshot,
          proofDataUrl: safeProof,
          timestamp: now,
        },
      });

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

        if (room.mode === 'respawn') {
          candidate.respawnAt = now + 5000;
        }
        checkMatchEnd(room);
      }
    }
  }

  broadcastToRoom(room.id, {
    type: 'shot:event',
    event: {
      shooterId: shooter.id,
      shooterName: shooter.name,
      weaponId,
      targetHit: Boolean(hitTarget),
      headshot,
      victimId: hitTarget ? hitTarget.id : null,
      victimName: hitTarget ? hitTarget.name : null,
      damage,
      timestamp: now,
    },
  });
  room.dirty = true;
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

function leaveCurrentRoom(conn: ClientConn): void {
  if (!conn.roomId || !conn.playerId) return;
  const room = rooms.get(conn.roomId);
  if (room) {
    const leaving = room.players.get(conn.playerId);
    if (leaving) {
      room.players.delete(conn.playerId);
      if (conn.sessionId) room.playerSessions.delete(conn.sessionId);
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
  }
  conn.roomId = null;
  conn.playerId = null;
}

// Fast lightweight server loop for countdown, reloads, respawns, and state broadcast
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
          const need = w.magSize - p.ammo[p.weaponId];
          const take = Math.min(need, p.reserve[p.weaponId]);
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
      broadcastToRoom(room.id, { type: 'room:state', snapshot: buildSnapshot(room) });
    }
  }
}, 50);

async function bootstrap(): Promise<void> {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, activeRooms: rooms.size, connectedPlayers: clients.size });
  });

  app.get('/api/room/:code', (req, res) => {
    const code = String(req.params.code || '').toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ exists: false, message: 'الغرفة غير موجودة' });
      return;
    }
    res.json({
      exists: true,
      id: room.id,
      mode: room.mode,
      phase: room.phase,
      alphaCount: teamCount(room, 'alpha'),
      bravoCount: teamCount(room, 'bravo'),
      maxTeamSize: MAX_TEAM_SIZE,
      maxPlayers: MAX_PLAYERS_PER_ROOM,
    });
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
        leaveCurrentRoom(conn);
        const id = randomRoomCode();
        const playerId = uid('p');
        const sessionId = msg.sessionId || uid('s');
        const team: TeamId = msg.team === 'bravo' ? 'bravo' : 'alpha';
        const host = createPlayer(playerId, msg.name, team, true);
        const room: InternalRoom = {
          id,
          mode: msg.mode === 'respawn' ? 'respawn' : 'elimination',
          detectionMode: msg.detectionMode === 'free' ? 'free' : 'color',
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
          killFeed: [],
          lastBroadcastAt: 0,
          dirty: true,
          createdAt: Date.now(),
        };
        rooms.set(id, room);
        conn.roomId = id;
        conn.playerId = playerId;
        conn.sessionId = sessionId;

        sendJson(ws, { type: 'room:joined', roomId: id, playerId, sessionId, snapshot: buildSnapshot(room) });
        return;
      }

      if (msg.type === 'room:join') {
        const roomId = String(msg.roomId || '').toUpperCase().trim();
        const room = rooms.get(roomId);
        if (!room) {
          sendJson(ws, { type: 'room:error', message: 'رمز الغرفة غير صحيح أو انتهت الغرفة' });
          return;
        }
        if (room.players.size >= MAX_PLAYERS_PER_ROOM) {
          sendJson(ws, { type: 'room:error', message: 'الغرفة ممتلئة (4 ضد 4 الحد الأقصى)' });
          return;
        }

        leaveCurrentRoom(conn);
        const sessionId = msg.sessionId || uid('s');
        const existingPlayerId = room.playerSessions.get(sessionId);
        let player: PlayerState;

        if (existingPlayerId && room.players.has(existingPlayerId)) {
          player = room.players.get(existingPlayerId)!;
          player.connected = true;
          player.name = sanitizeName(msg.name);
        } else {
          const team = pickTeamForJoin(room, msg.team);
          if (!team) {
            sendJson(ws, { type: 'room:error', message: 'الفريقين ممتلئين (4 لاعبين لكل فريق)' });
            return;
          }
          const playerId = uid('p');
          player = createPlayer(playerId, msg.name, team, false);
          room.players.set(playerId, player);
          room.playerSessions.set(sessionId, playerId);
        }

        conn.roomId = room.id;
        conn.playerId = player.id;
        conn.sessionId = sessionId;
        room.dirty = true;

        sendJson(ws, { type: 'room:joined', roomId: room.id, playerId: player.id, sessionId, snapshot: buildSnapshot(room) });
        broadcastToRoom(room.id, { type: 'room:state', snapshot: buildSnapshot(room) }, conn);
        return;
      }

      if (msg.type === 'room:leave') {
        leaveCurrentRoom(conn);
        return;
      }

      if (!conn.roomId || !conn.playerId) return;
      const room = rooms.get(conn.roomId);
      if (!room) return;
      const player = room.players.get(conn.playerId);
      if (!player) return;

      switch (msg.type) {
        case 'room:ready': {
          player.ready = Boolean(msg.ready);
          room.dirty = true;
          break;
        }
        case 'room:team': {
          if (room.phase !== 'lobby') return;
          const targetTeam: TeamId = msg.team === 'bravo' ? 'bravo' : 'alpha';
          if (player.team === targetTeam) return;
          if (teamCount(room, targetTeam) >= MAX_TEAM_SIZE) {
            sendJson(ws, { type: 'room:error', message: `${TEAMS[targetTeam].name} مكتمل (4 لاعبين)` });
            return;
          }
          player.team = targetTeam;
          player.color = TEAMS[targetTeam].color;
          room.dirty = true;
          break;
        }
        case 'room:shirtColor': {
          player.shirtColor = sanitizeShirtColor(msg.shirtColor);
          room.dirty = true;
          break;
        }
        case 'room:settings': {
          if (room.hostId !== player.id || room.phase !== 'lobby') return;
          if (msg.mode === 'elimination' || msg.mode === 'respawn') room.mode = msg.mode;
          if (msg.detectionMode === 'color' || msg.detectionMode === 'free') room.detectionMode = msg.detectionMode;
          room.dirty = true;
          break;
        }
        case 'room:start':
        case 'room:rematch': {
          if (room.hostId !== player.id) return;
          startMatch(room);
          broadcastToRoom(room.id, { type: 'room:state', snapshot: buildSnapshot(room) });
          break;
        }
        case 'player:weapon': {
          if (WEAPONS[msg.weaponId]) {
            player.weaponId = msg.weaponId;
            player.reloadingUntil = 0;
            room.dirty = true;
          }
          break;
        }
        case 'player:reload': {
          const w = WEAPONS[player.weaponId];
          if (player.reloadingUntil === 0 && player.ammo[player.weaponId] < w.magSize && player.reserve[player.weaponId] > 0) {
            player.reloadingUntil = Date.now() + w.reloadMs;
            room.dirty = true;
          }
          break;
        }
        case 'player:fire': {
          handleFire(room, player, msg);
          break;
        }
      }
    });

    ws.on('close', () => handleDisconnect(conn));
    ws.on('error', () => handleDisconnect(conn));
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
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
