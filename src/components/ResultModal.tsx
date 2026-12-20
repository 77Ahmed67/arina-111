import { RotateCcw, Trophy, LogOut, Skull } from 'lucide-react';
import { TEAMS, type RoomSnapshot, type TeamId } from '../shared/types';

interface ResultModalProps {
  snapshot: RoomSnapshot;
  myPlayerId: string;
  isHost: boolean;
  onRematch: () => void;
  onLeave: () => void;
}

export function ResultModal({ snapshot, myPlayerId, isHost, onRematch, onLeave }: ResultModalProps) {
  const me = snapshot.players.find((p) => p.id === myPlayerId);
  const myTeamWon = Boolean(me && snapshot.winnerTeam && me.team === snapshot.winnerTeam);
  const isDraw = snapshot.winnerTeam === null;

  const renderTeamTable = (teamId: TeamId) => {
    const team = TEAMS[teamId];
    const members = snapshot.players
      .filter((p) => p.team === teamId)
      .sort((a, b) => b.kills - a.kills || b.damageDealt - a.damageDealt);
    if (members.length === 0) return null;

    return (
      <div className="overflow-hidden rounded-xl border border-white/10 bg-black/25">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-2 text-xs font-bold">
          <span className="flex items-center gap-2 text-white">
            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: team.color }} />
            <span>{team.name}</span>
          </span>
          <span className="font-mono-num text-slate-300">
            {snapshot.teamScores[teamId]} قتلة
          </span>
        </div>
        <div className="divide-y divide-white/5">
          {members.map((p) => (
            <div
              key={p.id}
              className={`grid grid-cols-12 items-center px-4 py-2.5 text-sm ${
                p.id === myPlayerId ? 'bg-amber-500/10 text-white' : 'text-slate-200'
              }`}
            >
              <div className="col-span-6 flex items-center gap-2 truncate">
                <span className="truncate font-semibold">{p.name}</span>
                {p.id === myPlayerId && <span className="text-[11px] text-amber-400">(أنت)</span>}
              </div>
              <span className="font-mono-num col-span-3 text-center font-bold text-amber-300">
                {p.kills}
              </span>
              <span className="font-mono-num col-span-3 text-center text-slate-300">
                {p.damageDealt}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md">
      <div className="w-full max-w-2xl rounded-2xl border border-white/10 bg-[#121820]/95 p-6 shadow-2xl">
        <div className="flex flex-col items-center text-center mb-5">
          <div
            className={`mb-3 flex h-14 w-14 items-center justify-center rounded-2xl ${
              myTeamWon ? 'bg-amber-500/20 text-amber-400' : 'bg-red-500/15 text-red-400'
            }`}
          >
            {myTeamWon ? <Trophy className="h-7 w-7" /> : <Skull className="h-7 w-7" />}
          </div>
          <h2 className="font-display text-3xl font-bold text-white">
            {isDraw ? 'تعادل بين الفريقين' : myTeamWon ? 'انتصر فريقك!' : 'خسر فريقك هذه الجولة'}
          </h2>
          <div className="mt-2 flex items-center gap-4 text-sm font-bold">
            <span className="text-sky-400">
              الأزرق: <span className="font-mono-num">{snapshot.teamScores.alpha}</span>
            </span>
            <span className="text-slate-500">ضد</span>
            <span className="text-red-400">
              الأحمر: <span className="font-mono-num">{snapshot.teamScores.bravo}</span>
            </span>
          </div>
        </div>

        <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 max-h-64 overflow-y-auto">
          {renderTeamTable('alpha')}
          {renderTeamTable('bravo')}
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          {isHost ? (
            <button
              onClick={onRematch}
              className="flex flex-1 min-h-[48px] items-center justify-center gap-2 rounded-xl bg-amber-500 px-5 py-3 text-sm font-bold text-slate-950 transition-colors hover:bg-amber-400 active:scale-[0.98]"
            >
              <RotateCcw className="h-4 w-4" />
              <span>جولة جديدة</span>
            </button>
          ) : (
            <div className="flex flex-1 min-h-[48px] items-center justify-center rounded-xl border border-white/10 bg-white/5 px-4 text-sm text-slate-300">
              بانتظار بدء المضيف جولة جديدة
            </div>
          )}
          <button
            onClick={onLeave}
            className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-white/10 active:scale-[0.98]"
          >
            <LogOut className="h-4 w-4" />
            <span>العودة للوبي</span>
          </button>
        </div>
      </div>
    </div>
  );
}
