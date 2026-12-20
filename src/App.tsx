/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useMemo } from 'react';
import { LobbyScreen } from './components/LobbyScreen';
import { RealArBattleView } from './components/RealArBattleView';
import { ResultModal } from './components/ResultModal';
import { useCamera } from './hooks/useCamera';
import { useGameSocket } from './hooks/useGameSocket';

export default function App() {
  const socket = useGameSocket();
  const camera = useCamera('backdrop');

  const initialRoomCode = useMemo(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return (params.get('room') || '').toUpperCase().slice(0, 5);
    } catch {
      return '';
    }
  }, []);

  const inActiveMatch = Boolean(
    socket.snapshot &&
      socket.playerId &&
      (socket.snapshot.phase === 'countdown' ||
        socket.snapshot.phase === 'playing' ||
        socket.snapshot.phase === 'ended'),
  );

  const isHost = Boolean(
    socket.snapshot && socket.playerId && socket.snapshot.hostId === socket.playerId,
  );

  if (inActiveMatch && socket.snapshot && socket.playerId) {
    return (
      <>
        <RealArBattleView
          snapshot={socket.snapshot}
          myPlayerId={socket.playerId}
          camera={camera}
          lastShotEvent={socket.lastShotEvent}
          lastDamageEvent={socket.lastDamageEvent}
          pingMs={socket.pingMs}
          onFireShot={socket.fireShot}
          onSelectWeapon={socket.selectWeapon}
          onReload={socket.reloadWeapon}
          onLeave={socket.leaveRoom}
        />
        {socket.snapshot.phase === 'ended' && (
          <ResultModal
            snapshot={socket.snapshot}
            myPlayerId={socket.playerId}
            isHost={isHost}
            onRematch={socket.rematch}
            onLeave={socket.leaveRoom}
          />
        )}
      </>
    );
  }

  return (
    <LobbyScreen
      connected={socket.connected}
      snapshot={socket.snapshot}
      myPlayerId={socket.playerId}
      error={socket.error}
      camera={camera}
      initialRoomCode={initialRoomCode}
      onClearError={socket.clearError}
      onCreateRoom={socket.createRoom}
      onJoinRoom={socket.joinRoom}
      onLeaveRoom={socket.leaveRoom}
      onToggleReady={socket.setReady}
      onSwitchTeam={socket.switchTeam}
      onSetShirtColor={socket.setShirtColor}
      onUpdateSettings={socket.updateSettings}
      onStartMatch={socket.startMatch}
    />
  );
}
