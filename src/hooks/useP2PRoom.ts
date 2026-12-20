import { useCallback, useEffect, useRef, useState } from 'react';
import {
  P2PHostEngine,
  decodeSignalCode,
  encodeSignalCode,
} from '../lib/p2pHostEngine';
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

interface HostPeerSlot {
  slotId: string;
  pc: RTCPeerConnection;
  dc: RTCDataChannel | null;
  playerId: string | null;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

function waitForIceComplete(pc: RTCPeerConnection, timeoutMs = 3000): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      pc.removeEventListener('icegatheringstatechange', onChange);
      pc.removeEventListener('icecandidate', onCand);
      resolve();
    };
    const timer = window.setTimeout(finish, timeoutMs);
    const onChange = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    const onCand = (ev: RTCPeerConnectionIceEvent) => {
      if (!ev.candidate) {
        finish();
      }
    };
    pc.addEventListener('icegatheringstatechange', onChange);
    pc.addEventListener('icecandidate', onCand);
  });
}

export interface P2PRoomState {
  active: boolean;
  isHost: boolean;
  connectedPeers: number;
  roomId: string | null;
  playerId: string | null;
  snapshot: RoomSnapshot | null;
  error: string | null;
  pendingOfferCode: string | null;
  pendingAnswerCode: string | null;
  pairingBusy: boolean;
  clearError: () => void;
  createHostRoom: (name: string, mode: GameMode, detectionMode: DetectionMode, team: TeamId) => void;
  generateInviteOffer: () => Promise<string | null>;
  acceptGuestAnswer: (answerCode: string) => Promise<boolean>;
  joinWithOfferCode: (offerCode: string, name: string, team: TeamId) => Promise<string | null>;
  clearPendingCodes: () => void;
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
  lastShotEvent: ShotVisualEvent | null;
  lastDamageEvent: DamageEvent | null;
}

export function useP2PRoom(): P2PRoomState {
  const engineRef = useRef<P2PHostEngine | null>(null);
  const hostPeersRef = useRef<Map<string, HostPeerSlot>>(new Map());
  const pendingSlotRef = useRef<HostPeerSlot | null>(null);
  const guestPcRef = useRef<RTCPeerConnection | null>(null);
  const guestDcRef = useRef<RTCDataChannel | null>(null);
  const playerIdRef = useRef<string | null>(null);
  const isHostRef = useRef(false);

  const [active, setActive] = useState(false);
  const [isHost, setIsHost] = useState(false);
  const [connectedPeers, setConnectedPeers] = useState(0);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingOfferCode, setPendingOfferCode] = useState<string | null>(null);
  const [pendingAnswerCode, setPendingAnswerCode] = useState<string | null>(null);
  const [pairingBusy, setPairingBusy] = useState(false);
  const [lastShotEvent, setLastShotEvent] = useState<ShotVisualEvent | null>(null);
  const [lastDamageEvent, setLastDamageEvent] = useState<DamageEvent | null>(null);

  const updatePeerCount = useCallback(() => {
    let count = 0;
    for (const slot of hostPeersRef.current.values()) {
      if (slot.dc?.readyState === 'open') count += 1;
    }
    setConnectedPeers(count);
  }, []);

  const handleServerMessage = useCallback((msg: ServerMessage) => {
    switch (msg.type) {
      case 'room:joined':
        playerIdRef.current = msg.playerId;
        setPlayerId(msg.playerId);
        setRoomId(msg.roomId);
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
    }
  }, []);

  const dispatchHostEmitAll = useCallback(
    (msg: ServerMessage) => {
      handleServerMessage(msg);
      const raw = JSON.stringify(msg);
      for (const slot of hostPeersRef.current.values()) {
        if (slot.dc?.readyState === 'open') {
          try {
            slot.dc.send(raw);
          } catch {
            // Ignore closed channel
          }
        }
      }
    },
    [handleServerMessage],
  );

  const dispatchHostEmitOne = useCallback(
    (targetPlayerId: string, msg: ServerMessage) => {
      if (targetPlayerId === playerIdRef.current) {
        handleServerMessage(msg);
        return;
      }
      const raw = JSON.stringify(msg);
      for (const slot of hostPeersRef.current.values()) {
        if (slot.playerId === targetPlayerId && slot.dc?.readyState === 'open') {
          try {
            slot.dc.send(raw);
          } catch {
            // Ignore
          }
          break;
        }
      }
    },
    [handleServerMessage],
  );

  // Tick local host engine (countdowns, reloads, respawns)
  useEffect(() => {
    const id = window.setInterval(() => {
      if (engineRef.current) engineRef.current.tick(Date.now());
    }, 80);
    return () => window.clearInterval(id);
  }, []);

  const sendAction = useCallback((msg: ClientMessage) => {
    if (isHostRef.current && engineRef.current && playerIdRef.current) {
      engineRef.current.handleMessage(playerIdRef.current, msg);
      return;
    }
    const dc = guestDcRef.current;
    if (dc && dc.readyState === 'open') {
      dc.send(JSON.stringify(msg));
    }
  }, []);

  const cleanupAll = useCallback(() => {
    for (const slot of hostPeersRef.current.values()) {
      slot.dc?.close();
      slot.pc.close();
    }
    hostPeersRef.current.clear();
    if (pendingSlotRef.current) {
      pendingSlotRef.current.dc?.close();
      pendingSlotRef.current.pc.close();
      pendingSlotRef.current = null;
    }
    guestDcRef.current?.close();
    guestDcRef.current = null;
    guestPcRef.current?.close();
    guestPcRef.current = null;
    engineRef.current = null;
    playerIdRef.current = null;
    isHostRef.current = false;
    setActive(false);
    setIsHost(false);
    setConnectedPeers(0);
    setRoomId(null);
    setPlayerId(null);
    setSnapshot(null);
    setPendingOfferCode(null);
    setPendingAnswerCode(null);
  }, []);

  useEffect(() => () => cleanupAll(), [cleanupAll]);

  const createHostRoom = useCallback(
    (name: string, mode: GameMode, detectionMode: DetectionMode, team: TeamId) => {
      cleanupAll();
      const engine = new P2PHostEngine(name, mode, detectionMode, team, dispatchHostEmitAll, dispatchHostEmitOne);
      engineRef.current = engine;
      playerIdRef.current = engine.hostId;
      isHostRef.current = true;
      setActive(true);
      setIsHost(true);
      setRoomId(engine.id);
      setPlayerId(engine.hostId);
      setSnapshot(engine.getSnapshot());
      setError(null);
    },
    [cleanupAll, dispatchHostEmitAll, dispatchHostEmitOne],
  );

  const generateInviteOffer = useCallback(async (): Promise<string | null> => {
    const engine = engineRef.current;
    if (!engine) return null;
    setPairingBusy(true);
    setError(null);
    try {
      if (pendingSlotRef.current) {
        pendingSlotRef.current.dc?.close();
        pendingSlotRef.current.pc.close();
        pendingSlotRef.current = null;
      }

      const slotId = `slot_${Math.random().toString(36).slice(2, 7)}`;
      const pc = new RTCPeerConnection(RTC_CONFIG);
      const dc = pc.createDataChannel('ar-game', { ordered: true });
      const slot: HostPeerSlot = { slotId, pc, dc, playerId: null };
      pendingSlotRef.current = slot;

      dc.onopen = () => {
        hostPeersRef.current.set(slotId, slot);
        if (pendingSlotRef.current?.slotId === slotId) pendingSlotRef.current = null;
        setPendingOfferCode(null);
        updatePeerCount();
      };

      dc.onmessage = (ev) => {
        let msg: ClientMessage;
        try {
          msg = JSON.parse(String(ev.data)) as ClientMessage;
        } catch {
          return;
        }
        if (msg.type === 'room:join' && !slot.playerId && engineRef.current) {
          const guest = engineRef.current.addGuest(msg.name, msg.team);
          if (!guest) {
            dc.send(JSON.stringify({ type: 'room:error', message: 'الغرفة ممتلئة (4 ضد 4 الحد الأقصى)' }));
            return;
          }
          slot.playerId = guest.id;
          dc.send(
            JSON.stringify({
              type: 'room:joined',
              roomId: engineRef.current.id,
              playerId: guest.id,
              sessionId: guest.id,
              snapshot: engineRef.current.getSnapshot(),
            }),
          );
          return;
        }
        if (slot.playerId && engineRef.current) {
          engineRef.current.handleMessage(slot.playerId, msg);
        }
      };

      dc.onclose = () => {
        hostPeersRef.current.delete(slotId);
        if (slot.playerId && engineRef.current) {
          engineRef.current.markDisconnected(slot.playerId);
        }
        updatePeerCount();
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await waitForIceComplete(pc, 3000);
      if (!pc.localDescription) return null;
      const code = await encodeSignalCode(pc.localDescription);
      setPendingOfferCode(code);
      return code;
    } catch {
      setError('تعذر إنشاء كود الاقتران المباشر على هذا المتصفح');
      return null;
    } finally {
      setPairingBusy(false);
    }
  }, [updatePeerCount]);

  const acceptGuestAnswer = useCallback(async (answerCode: string): Promise<boolean> => {
    const slot = pendingSlotRef.current;
    if (!slot) {
      setError('أنشئ كود دعوة أولاً قبل إدخال رد صاحبك');
      return false;
    }
    setPairingBusy(true);
    setError(null);
    try {
      const desc = await decodeSignalCode(answerCode);
      if (!desc || desc.type !== 'answer') {
        setError('كود الرد غير صحيح — تأكد من نسخه أو مسحه بالكامل');
        return false;
      }
      await slot.pc.setRemoteDescription(desc);
      setPendingOfferCode(null);
      return true;
    } catch {
      setError('فشل إتمام الاتصال المباشر — جرّب إنشاء كود جديد');
      return false;
    } finally {
      setPairingBusy(false);
    }
  }, []);

  const joinWithOfferCode = useCallback(
    async (offerCode: string, name: string, team: TeamId): Promise<string | null> => {
      cleanupAll();
      setPairingBusy(true);
      setError(null);
      try {
        const desc = await decodeSignalCode(offerCode);
        if (!desc || desc.type !== 'offer') {
          setError('كود الدعوة غير صحيح — تأكد من نسخه أو مسح QR من تليفون المضيف');
          return null;
        }
        const pc = new RTCPeerConnection(RTC_CONFIG);
        guestPcRef.current = pc;

        pc.ondatachannel = (ev) => {
          const dc = ev.channel;
          guestDcRef.current = dc;
          dc.onopen = () => {
            isHostRef.current = false;
            setActive(true);
            setIsHost(false);
            setConnectedPeers(1);
            setPendingAnswerCode(null);
            dc.send(JSON.stringify({ type: 'room:join', roomId: 'P2P', name, team, sessionId: `p2p_${Date.now()}` }));
          };
          dc.onmessage = (mEv) => {
            try {
              const msg = JSON.parse(String(mEv.data)) as ServerMessage;
              handleServerMessage(msg);
            } catch {
              // Ignore
            }
          };
          dc.onclose = () => {
            setConnectedPeers(0);
            setError('انقطع الاتصال المباشر مع هاتف المضيف');
          };
        };

        await pc.setRemoteDescription(desc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await waitForIceComplete(pc, 3000);
        if (!pc.localDescription) return null;
        const code = await encodeSignalCode(pc.localDescription);
        setPendingAnswerCode(code);
        return code;
      } catch {
        setError('تعذر إنشاء اتصال مباشر — تأكد إن التليفونين على نفس الواي فاي أو الهوت سبوت أو ربط البلوتوث');
        return null;
      } finally {
        setPairingBusy(false);
      }
    },
    [cleanupAll, handleServerMessage],
  );

  return {
    active,
    isHost,
    connectedPeers,
    roomId,
    playerId,
    snapshot,
    error,
    pendingOfferCode,
    pendingAnswerCode,
    pairingBusy,
    clearError: useCallback(() => setError(null), []),
    createHostRoom,
    generateInviteOffer,
    acceptGuestAnswer,
    joinWithOfferCode,
    clearPendingCodes: useCallback(() => {
      setPendingOfferCode(null);
      setPendingAnswerCode(null);
    }, []),
    leaveRoom: cleanupAll,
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
    lastShotEvent,
    lastDamageEvent,
  };
}
