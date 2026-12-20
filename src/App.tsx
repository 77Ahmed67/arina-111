/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LobbyScreen } from './components/LobbyScreen';
import { RealArBattleView } from './components/RealArBattleView';
import { ResultModal } from './components/ResultModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { useCamera } from './hooks/useCamera';
import { useGameSocket } from './hooks/useGameSocket';
import { useP2PRoom } from './hooks/useP2PRoom';

export type TransportMode = 'p2p' | 'online';

export default function App() {
  const [transport, setTransport] = useState<TransportMode>('online');
  const [autoJoining, setAutoJoining] = useState(false);
  const autoJoinedRef = useRef(false);
  const p2p = useP2PRoom();
  const ws = useGameSocket();
  const camera = useCamera('backdrop');

  const initialRoomCode = useMemo(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return (params.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
    } catch {
      return '';
    }
  }, []);

  // Automatically join friend's room the moment the QR code link opens (?room=CODE)
  useEffect(() => {
    if (autoJoinedRef.current || initialRoomCode.length < 4) return;
    autoJoinedRef.current = true;
    let savedName = 'مقاتل';
    try {
      const stored = localStorage.getItem('ar_arena_player_name');
      if (stored && stored.trim()) savedName = stored.trim();
    } catch {
      // Ignore
    }
    setTransport('online');
    setAutoJoining(true);
    ws.joinRoom(initialRoomCode, savedName);
  }, [initialRoomCode, ws.joinRoom]);

  // Clear auto-joining banner once joined or errored
  useEffect(() => {
    if (autoJoining && (ws.snapshot || ws.error)) {
      setAutoJoining(false);
    }
  }, [autoJoining, ws.snapshot, ws.error]);

  // Automatically pick whichever transport currently holds an active room
  const activeTransport: TransportMode = p2p.active ? 'p2p' : ws.snapshot ? 'online' : transport;
  const activeRoom = activeTransport === 'p2p' ? p2p : ws;

  const handleLeave = useCallback(() => {
    activeRoom.leaveRoom();
    setAutoJoining(false);
    try {
      if (window.location.search.includes('room=')) {
        window.history.replaceState({}, '', window.location.pathname);
      }
    } catch {
      // Ignore
    }
  }, [activeRoom]);

  const inActiveMatch = Boolean(
    activeRoom.snapshot &&
      activeRoom.playerId &&
      (activeRoom.snapshot.phase === 'countdown' ||
        activeRoom.snapshot.phase === 'playing' ||
        activeRoom.snapshot.phase === 'ended'),
  );

  const isHost = Boolean(
    activeRoom.snapshot && activeRoom.playerId && activeRoom.snapshot.hostId === activeRoom.playerId,
  );

  if (inActiveMatch && activeRoom.snapshot && activeRoom.playerId) {
    return (
      <>
        <RealArBattleView
          snapshot={activeRoom.snapshot}
          myPlayerId={activeRoom.playerId}
          camera={camera}
          lastShotEvent={activeRoom.lastShotEvent}
          lastDamageEvent={activeRoom.lastDamageEvent}
          pingMs={activeTransport === 'p2p' ? 2 : ws.pingMs}
          onFireShot={activeRoom.fireShot}
          onSelectWeapon={activeRoom.selectWeapon}
          onReload={activeRoom.reloadWeapon}
          onLeave={handleLeave}
        />
        {activeRoom.snapshot.phase === 'ended' && (
          <ResultModal
            snapshot={activeRoom.snapshot}
            myPlayerId={activeRoom.playerId}
            isHost={isHost}
            onRematch={activeRoom.rematch}
            onLeave={handleLeave}
          />
        )}
        <OfflineIndicator />
      </>
    );
  }

  return (
    <>
      <LobbyScreen
        transport={activeTransport}
        onChangeTransport={setTransport}
        serverConnected={ws.connected}
        autoJoining={autoJoining}
        p2p={p2p}
        snapshot={activeRoom.snapshot}
        myPlayerId={activeRoom.playerId}
        error={activeRoom.error}
        camera={camera}
        initialRoomCode={initialRoomCode}
        onClearError={activeRoom.clearError}
        onCreateOnlineRoom={ws.createRoom}
        onJoinOnlineRoom={ws.joinRoom}
        onLeaveRoom={handleLeave}
        onToggleReady={activeRoom.setReady}
        onSwitchTeam={activeRoom.switchTeam}
        onSetShirtColor={activeRoom.setShirtColor}
        onUpdateSettings={activeRoom.updateSettings}
        onStartMatch={activeRoom.startMatch}
      />
      <OfflineIndicator />
    </>
  );
}
