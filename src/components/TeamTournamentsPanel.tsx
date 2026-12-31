import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { Award, Plus, Trophy } from 'lucide-react';
import {
  db,
  generateSafeId,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import type {
  Team,
  TeamTournament,
  TeamTournamentEntry,
  TeamTournamentFormat,
  TeamTournamentMatch,
} from '../types/beylab';

const FORMAT_LABELS: Record<TeamTournamentFormat, string> = {
  '2v2': '2 contra 2',
  '4v4': '4 contra 4',
  '5v5': '5 contra 5',
  eliminacion_directa: 'Eliminación directa',
  fase_grupos: 'Fase de grupos',
  liga_temporada: 'Liga por temporada',
};

interface TeamTournamentsPanelProps {
  uid: string;
  isAdmin: boolean;
  myTeam: Team | null;
  allPublicTeams: Team[];
  tournaments: TeamTournament[];
  onRefresh: () => Promise<void>;
}

export function TeamTournamentsPanel({
  uid,
  isAdmin,
  myTeam,
  allPublicTeams,
  tournaments,
  onRefresh,
}: TeamTournamentsPanelProps) {
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [organizerType, setOrganizerType] = useState<'oficial' | 'comunitario'>('comunitario');
  const [format, setFormat] = useState<TeamTournamentFormat>('4v4');
  const [requiredStarters, setRequiredStarters] = useState<2 | 4 | 5>(4);
  const [maxSubstitutes, setMaxSubstitutes] = useState(2);
  const [seasonLabel, setSeasonLabel] = useState('Temporada 2027-A');
  const [startDateLabel, setStartDateLabel] = useState('Febrero 2027');
  const [rulesSummary, setRulesSummary] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const [selectedTournamentId, setSelectedTournamentId] = useState<string | null>(null);
  const [entries, setEntries] = useState<TeamTournamentEntry[]>([]);
  const [matches, setMatches] = useState<TeamTournamentMatch[]>([]);

  // Match recording state (organizer/admin)
  const [roundLabel, setRoundLabel] = useState('Ronda 1');
  const [teamAId, setTeamAId] = useState('');
  const [teamBId, setTeamBId] = useState('');
  const [scoreA, setScoreA] = useState(0);
  const [scoreB, setScoreB] = useState(0);

  const selectedTournament =
    tournaments.find((t) => t.id === selectedTournamentId) || tournaments[0] || null;

  const loadTournamentDetails = async (tournamentId: string) => {
    const [eSnap, mSnap] = await Promise.all([
      getDocs(query(collection(db, `teamTournaments/${tournamentId}/entries`), limit(40))).catch(
        () => null
      ),
      getDocs(query(collection(db, `teamTournaments/${tournamentId}/matches`), limit(40))).catch(
        () => null
      ),
    ]);
    setEntries(
      eSnap
        ? eSnap.docs.map((d) => d.data() as TeamTournamentEntry).sort((a, b) => b.points - a.points)
        : []
    );
    setMatches(
      mSnap
        ? mSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TeamTournamentMatch, 'id'>) }))
        : []
    );
  };

  useEffect(() => {
    if (!selectedTournament) {
      setEntries([]);
      setMatches([]);
      return;
    }
    let cancelled = false;
    (async () => {
      const [eSnap, mSnap] = await Promise.all([
        getDocs(
          query(collection(db, `teamTournaments/${selectedTournament.id}/entries`), limit(40))
        ).catch(() => null),
        getDocs(
          query(collection(db, `teamTournaments/${selectedTournament.id}/matches`), limit(40))
        ).catch(() => null),
      ]);
      if (cancelled) return;
      setEntries(
        eSnap
          ? eSnap.docs.map((d) => d.data() as TeamTournamentEntry).sort((a, b) => b.points - a.points)
          : []
      );
      setMatches(
        mSnap
          ? mSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TeamTournamentMatch, 'id'>) }))
          : []
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedTournament?.id]);

  async function handleCreateTournament(e: React.FormEvent) {
    e.preventDefault();
    if (title.trim().length < 4 || rulesSummary.trim().length < 8) {
      setFeedback('Completa el nombre y el resumen de reglas del torneo.');
      return;
    }
    const id = generateSafeId('tt');
    try {
      await setDoc(doc(db, 'teamTournaments', id), {
        title: title.trim().slice(0, 80),
        organizerType: isAdmin ? organizerType : 'comunitario',
        format,
        requiredStarters,
        maxSubstitutes,
        rulesSummary: rulesSummary.trim().slice(0, 400),
        seasonLabel: seasonLabel.trim().slice(0, 32),
        startDateLabel: startDateLabel.trim().slice(0, 48),
        status: 'abierto',
        createdByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setTitle('');
      setRulesSummary('');
      setShowCreate(false);
      setSelectedTournamentId(id);
      setFeedback('Torneo por equipos creado correctamente.');
      await onRefresh();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `teamTournaments/${id}`);
    }
  }

  async function handleEnrollTeam(t: TeamTournament) {
    if (!myTeam) {
      setFeedback('Primero crea o únete a un equipo.');
      return;
    }
    if (myTeam.adminUid !== uid) {
      setFeedback('Solo el administrador del equipo puede inscribir la plantilla.');
      return;
    }
    if (myTeam.starterCount < t.requiredStarters) {
      setFeedback(
        `Tu equipo tiene ${myTeam.starterCount} titular(es), pero este torneo exige al menos ${t.requiredStarters}.`
      );
      return;
    }
    if (myTeam.subCount > t.maxSubstitutes) {
      setFeedback(
        `Este torneo admite máximo ${t.maxSubstitutes} suplentes y tu equipo registra ${myTeam.subCount}.`
      );
      return;
    }
    try {
      await setDoc(doc(db, `teamTournaments/${t.id}/entries`, myTeam.id), {
        teamId: myTeam.id,
        teamName: myTeam.name,
        registeredByUid: uid,
        wins: 0,
        losses: 0,
        points: 0,
        registeredAt: serverTimestamp(),
      });
      setFeedback(`${myTeam.name} fue inscrito en "${t.title}".`);
      setSelectedTournamentId(t.id);
      await loadTournamentDetails(t.id);
      await onRefresh();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `teamTournaments/${t.id}/entries/${myTeam.id}`);
    }
  }

  async function handleRecordMatch(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTournament) return;
    const teamA = entries.find((en) => en.teamId === teamAId);
    const teamB = entries.find((en) => en.teamId === teamBId);
    if (!teamA || !teamB || teamA.teamId === teamB.teamId) {
      setFeedback('Selecciona dos equipos inscritos diferentes.');
      return;
    }
    const winnerId = scoreA > scoreB ? teamA.teamId : scoreB > scoreA ? teamB.teamId : '';
    const matchId = generateSafeId('match');
    try {
      await setDoc(doc(db, `teamTournaments/${selectedTournament.id}/matches`, matchId), {
        roundLabel: roundLabel.trim().slice(0, 40) || 'Ronda',
        teamAId: teamA.teamId,
        teamAName: teamA.teamName,
        teamBId: teamB.teamId,
        teamBName: teamB.teamName,
        scoreA: Number(scoreA),
        scoreB: Number(scoreB),
        winnerTeamId: winnerId,
        sourceType: selectedTournament.organizerType === 'oficial' ? 'oficial' : 'comunitario',
        status: 'finalizado',
        createdAt: serverTimestamp(),
      });
      if (winnerId) {
        const winEntry = winnerId === teamA.teamId ? teamA : teamB;
        const loseEntry = winnerId === teamA.teamId ? teamB : teamA;
        await updateDoc(doc(db, `teamTournaments/${selectedTournament.id}/entries`, winEntry.teamId), {
          wins: winEntry.wins + 1,
          points: winEntry.points + 3,
        });
        await updateDoc(doc(db, `teamTournaments/${selectedTournament.id}/entries`, loseEntry.teamId), {
          losses: loseEntry.losses + 1,
        });
      }
      setFeedback('Resultado registrado en la tabla oficial del torneo.');
      await loadTournamentDetails(selectedTournament.id);
      await onRefresh();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `teamTournaments/${selectedTournament.id}/matches`);
    }
  }

  // Verified rankings computed ONLY from real teams with recorded matches
  const rankedTeams = [...allPublicTeams]
    .filter((t) => t.privacyMode === 'publico_stats' && t.totalMatches > 0)
    .sort((a, b) => {
      const rateA = a.wins / Math.max(1, a.totalMatches);
      const rateB = b.wins / Math.max(1, b.totalMatches);
      return rateB - rateA || b.wins - a.wins;
    });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Torneos por equipos y clasificaciones verificables
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Cada competición muestra sus reglas y requisitos de titulares y suplentes antes de la inscripción.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          {showCreate ? 'Cerrar formulario' : 'Organizar torneo'}
        </button>
      </div>

      {feedback && (
        <p className="text-xs p-3 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-200">
          {feedback}
        </p>
      )}

      {showCreate && (
        <form
          onSubmit={handleCreateTournament}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="text-xs font-medium space-y-1">
              Nombre del torneo
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ej. Copa Abierta X 4v4"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
            <label className="text-xs font-medium space-y-1">
              Formato
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value as TeamTournamentFormat)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {Object.entries(FORMAT_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium space-y-1">
              Tipo de torneo
              <select
                value={organizerType}
                onChange={(e) => setOrganizerType(e.target.value as 'oficial' | 'comunitario')}
                disabled={!isAdmin}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60"
              >
                <option value="comunitario">Comunitario</option>
                {isAdmin && <option value="oficial">Oficial BEYLAB X</option>}
              </select>
            </label>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <label className="text-xs font-medium space-y-1">
              Titulares exigidos
              <select
                value={requiredStarters}
                onChange={(e) => setRequiredStarters(Number(e.target.value) as 2 | 4 | 5)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value={2}>2 titulares</option>
                <option value={4}>4 titulares</option>
                <option value={5}>5 titulares</option>
              </select>
            </label>
            <label className="text-xs font-medium space-y-1">
              Máx. suplentes
              <select
                value={maxSubstitutes}
                onChange={(e) => setMaxSubstitutes(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value={0}>0</option>
                <option value={1}>1</option>
                <option value={2}>2</option>
                <option value={3}>3</option>
              </select>
            </label>
            <label className="text-xs font-medium space-y-1">
              Temporada
              <input
                value={seasonLabel}
                onChange={(e) => setSeasonLabel(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
            <label className="text-xs font-medium space-y-1">
              Fecha prevista
              <input
                value={startDateLabel}
                onChange={(e) => setStartDateLabel(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
          </div>
          <textarea
            rows={2}
            value={rulesSummary}
            onChange={(e) => setRulesSummary(e.target.value)}
            placeholder="Reglas de sustitución, estadios permitidos y sistema de puntuación..."
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <button
            type="submit"
            className="px-5 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
          >
            Publicar torneo
          </button>
        </form>
      )}

      {/* Tournaments List & Active Detail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Competiciones disponibles ({tournaments.length})
          </h4>
          {tournaments.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              Aún no hay torneos por equipos creados. Organiza el primero para inaugurar la temporada.
            </p>
          ) : (
            <div className="space-y-2">
              {tournaments.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedTournamentId(t.id)}
                  className={`w-full text-left p-3.5 rounded-lg border transition-colors ${
                    selectedTournament?.id === t.id
                      ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/30'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t.organizerType === 'oficial' ? 'Oficial' : 'Comunitario'} · {FORMAT_LABELS[t.format]} · {t.seasonLabel}
                  </p>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                    {t.title}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Exige {t.requiredStarters} titulares · Máx. {t.maxSubstitutes} suplentes · {t.startDateLabel}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          {selectedTournament ? (
            <>
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-xs text-slate-500">
                    {selectedTournament.organizerType === 'oficial' ? 'Torneo oficial' : 'Torneo comunitario'} · {selectedTournament.status}
                  </p>
                  <h4 className="text-lg font-semibold">{selectedTournament.title}</h4>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {selectedTournament.rulesSummary}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleEnrollTeam(selectedTournament)}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap shrink-0"
                >
                  Inscribir mi equipo
                </button>
              </div>

              <div className="border-t border-slate-100 dark:border-slate-800 pt-3">
                <p className="text-xs font-semibold mb-2">Equipos inscritos y tabla ({entries.length})</p>
                {entries.length === 0 ? (
                  <p className="text-xs text-slate-500">Sin equipos inscritos todavía.</p>
                ) : (
                  <table className="w-full text-xs text-left">
                    <thead className="text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-1.5">Equipo</th>
                        <th className="py-1.5 text-right">V</th>
                        <th className="py-1.5 text-right">D</th>
                        <th className="py-1.5 text-right">Pts</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                      {entries.map((en) => (
                        <tr key={en.teamId}>
                          <td className="py-2 font-sans font-medium">{en.teamName}</td>
                          <td className="py-2 text-right">{en.wins}</td>
                          <td className="py-2 text-right">{en.losses}</td>
                          <td className="py-2 text-right">{en.points}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              {(selectedTournament.createdByUid === uid || isAdmin) && entries.length >= 2 && (
                <form
                  onSubmit={handleRecordMatch}
                  className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-2"
                >
                  <p className="text-xs font-semibold">Registrar resultado de emparejamiento</p>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    <input
                      value={roundLabel}
                      onChange={(e) => setRoundLabel(e.target.value)}
                      className="px-2 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <select
                      value={teamAId}
                      onChange={(e) => setTeamAId(e.target.value)}
                      className="px-2 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="">Equipo A</option>
                      {entries.map((e) => <option key={e.teamId} value={e.teamId}>{e.teamName}</option>)}
                    </select>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={scoreA}
                      onChange={(e) => setScoreA(Number(e.target.value))}
                      className="px-2 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <select
                      value={teamBId}
                      onChange={(e) => setTeamBId(e.target.value)}
                      className="px-2 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="">Equipo B</option>
                      {entries.map((e) => <option key={e.teamId} value={e.teamId}>{e.teamName}</option>)}
                    </select>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={scoreB}
                      onChange={(e) => setScoreB(Number(e.target.value))}
                      className="px-2 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-700 text-white"
                  >
                    Guardar resultado
                  </button>
                </form>
              )}

              {matches.length > 0 && (
                <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-1.5">
                  <p className="text-xs font-semibold">Emparejamientos y resultados</p>
                  {matches.map((m) => (
                    <p key={m.id} className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {m.roundLabel} · {m.teamAName} {m.scoreA} – {m.scoreB} {m.teamBName} ({m.sourceType})
                    </p>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="py-10 text-center space-y-2">
              <Trophy className="w-6 h-6 mx-auto text-slate-400" />
              <p className="text-sm text-slate-500">Selecciona o crea un torneo para ver reglas, inscritos y resultados.</p>
            </div>
          )}
        </div>
      </div>

      {/* Verified Team Rankings */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
        <div className="flex items-center gap-2">
          <Award className="w-4 h-4 text-blue-700 dark:text-blue-400" />
          <h4 className="text-base font-semibold">Clasificación verificable de equipos</h4>
        </div>
        {rankedTeams.length === 0 ? (
          <p className="text-xs text-slate-500">
            Solo se muestran posiciones para equipos públicos con combates registrados verificables.
          </p>
        ) : (
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2">Pos.</th>
                <th className="py-2">Equipo</th>
                <th className="py-2 text-right">Combates</th>
                <th className="py-2 text-right">V / D</th>
                <th className="py-2 text-right">% Victoria</th>
                <th className="py-2 text-right">Campeonatos</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
              {rankedTeams.map((t, idx) => (
                <tr key={t.id}>
                  <td className="py-2.5">{idx + 1}</td>
                  <td className="py-2.5 font-sans font-medium">{t.name}</td>
                  <td className="py-2.5 text-right">{t.totalMatches}</td>
                  <td className="py-2.5 text-right">{t.wins} / {t.losses}</td>
                  <td className="py-2.5 text-right">{Math.round((t.wins / t.totalMatches) * 100)}%</td>
                  <td className="py-2.5 text-right">{t.championships}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
