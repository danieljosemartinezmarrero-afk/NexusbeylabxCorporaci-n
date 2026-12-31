import { useState } from 'react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  BrainCircuit,
  Database,
  Loader2,
  Lock,
  Plus,
  Trash2,
} from 'lucide-react';
import { api, type TeamCoachAdviceResponse } from '../lib/api';
import {
  db,
  formatFirestoreDate,
  generateSafeId,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import type {
  GenerationFilter,
  PrivateCombo,
  PublicProfile,
  Team,
  TeamAiPlan,
  TeamMember,
  TeamSharedCategory,
  TeamSharedItem,
} from '../types/beylab';

const SHARED_CATEGORIES: Record<TeamSharedCategory, string> = {
  combo: 'Combo',
  configuracion: 'Configuración',
  estadistica: 'Estadística',
  resultado: 'Resultado de combate',
  video: 'Video / prueba',
  analisis: 'Análisis de rendimiento',
  progreso: 'Progreso personal',
  experimento: 'Experimento',
  estrategia: 'Estrategia grupal',
  anuncio: 'Anuncio del equipo',
};

const SOURCE_LABELS = {
  verificado: 'Dato verificado',
  manual: 'Registro manual',
  estimacion: 'Estimación',
};

interface TeamDataHubAndAIProps {
  uid: string;
  profile: PublicProfile | null;
  team: Team;
  members: TeamMember[];
  isTeamAdmin: boolean;
  sharedItems: TeamSharedItem[];
  aiPlans: TeamAiPlan[];
  myPrivateCombos: PrivateCombo[];
  onRefresh: () => Promise<void>;
}

export function TeamDataHubAndAI({
  uid,
  profile,
  team,
  members,
  isTeamAdmin,
  sharedItems,
  aiPlans,
  myPrivateCombos,
  onRefresh,
}: TeamDataHubAndAIProps) {
  const [category, setCategory] = useState<TeamSharedCategory>('combo');
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [comboSignature, setComboSignature] = useState('');
  const [generation, setGeneration] = useState<GenerationFilter>('X');
  const [verifiedSource, setVerifiedSource] =
    useState<TeamSharedItem['verifiedSource']>('manual');
  const [consentChecked, setConsentChecked] = useState(false);
  const [filterCat, setFilterCat] = useState<TeamSharedCategory | 'todas'>('todas');
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);

  // AI Team Coach
  const [targetFormat, setTargetFormat] = useState('4v4');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState<TeamCoachAdviceResponse | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const visibleItems =
    filterCat === 'todas'
      ? sharedItems
      : sharedItems.filter((i) => i.category === filterCat);

  async function handleShareItem(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    if (!consentChecked) {
      setShareFeedback('Marca la autorización explícita antes de compartir este dato.');
      return;
    }
    if (title.trim().length < 2 || summary.trim().length < 4) {
      setShareFeedback('Completa el título y la descripción deportiva.');
      return;
    }
    const id = generateSafeId('tsi');
    const path = `teams/${team.id}/sharedData/${id}`;
    try {
      const payload: Record<string, unknown> = {
        teamId: team.id,
        ownerUid: uid,
        ownerUsername: profile.username,
        category,
        title: title.trim().slice(0, 100),
        summary: summary.trim().slice(0, 800),
        generation,
        verifiedSource,
        createdAt: serverTimestamp(),
      };
      if (comboSignature.trim()) {
        payload.comboSignature = comboSignature.trim().slice(0, 160);
      }
      await setDoc(doc(db, path), payload);
      setTitle('');
      setSummary('');
      setComboSignature('');
      setConsentChecked(false);
      setShareFeedback('Dato compartido con tu equipo. Puedes revocarlo y eliminarlo cuando desees.');
      await onRefresh();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  async function handleQuickShareCombo(combo: PrivateCombo) {
    if (!profile) return;
    const id = generateSafeId('tsi');
    const path = `teams/${team.id}/sharedData/${id}`;
    try {
      await setDoc(doc(db, path), {
        teamId: team.id,
        ownerUid: uid,
        ownerUsername: profile.username,
        category: 'combo',
        title: `Combo compartido: ${combo.name}`.slice(0, 100),
        summary: `${combo.archetype} · ${combo.wins}V/${combo.losses}D${combo.notes ? ` · ${combo.notes}` : ''}`.slice(0, 800),
        comboSignature: `${combo.blade} ${combo.ratchet} ${combo.bit}`.slice(0, 160),
        generation: combo.generation,
        verifiedSource: 'manual',
        createdAt: serverTimestamp(),
      });
      setShareFeedback(`"${combo.name}" fue compartido voluntariamente con ${team.name}.`);
      await onRefresh();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  async function handleRevokeItem(item: TeamSharedItem) {
    const path = `teams/${team.id}/sharedData/${item.id}`;
    try {
      await deleteDoc(doc(db, path));
      await onRefresh();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }

  async function handleRunTeamCoach() {
    setAiLoading(true);
    setAiError(null);
    try {
      const activeMembers = members.filter((m) => m.status === 'activo');
      const res = await api.requestTeamCoachAdvice({
        teamName: team.name,
        starterLimit: team.starterLimit,
        seasonLabel: team.seasonLabel,
        teamStats: {
          totalMatches: team.totalMatches,
          wins: team.wins,
          losses: team.losses,
          tournamentsPlayed: team.tournamentsPlayed,
        },
        members: activeMembers.map((m) => ({
          username: m.username,
          role: m.role,
          experienceLevel: m.experienceLevel,
        })),
        authorizedSharedItems: sharedItems.slice(0, 25).map((i) => ({
          ownerUsername: i.ownerUsername,
          category: i.category,
          title: i.title,
          summary: i.summary,
          comboSignature: i.comboSignature,
          verifiedSource: i.verifiedSource,
        })),
        targetTournamentFormat: targetFormat,
      });
      setAiResult(res);

      await setDoc(doc(db, `teams/${team.id}/aiPlans`, generateSafeId('tp')), {
        teamId: team.id,
        createdByUid: uid,
        focusArea: res.focusArea.slice(0, 100),
        summary: `${res.summary}\n${res.groupDrills.map((d) => `• ${d}`).join('\n')}`.slice(0, 2400),
        dataBasisNote: res.dataBasisNote.slice(0, 400),
        createdAt: serverTimestamp(),
      });
      await onRefresh();
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Error al consultar la IA del equipo.');
    } finally {
      setAiLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Share Form (Strict Opt-In) */}
        <form
          onSubmit={handleShareItem}
          className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 self-start"
        >
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-blue-700 dark:text-blue-400" />
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Compartir dato autorizado
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Tu historial y combos permanecen privados por defecto. Solo lo que compartas aquí será visible para los miembros activos del equipo. Este espacio no es un chat privado.
          </p>

          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
              Categoría
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as TeamSharedCategory)}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {Object.entries(SHARED_CATEGORIES).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
              Origen
              <select
                value={verifiedSource}
                onChange={(e) =>
                  setVerifiedSource(e.target.value as TeamSharedItem['verifiedSource'])
                }
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="manual">Manual</option>
                <option value="verificado">Verificado</option>
                <option value="estimacion">Estimación</option>
              </select>
            </label>
          </div>

          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
            Título
            <input
              maxLength={100}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ej. Configuración anti-resistencia para 4v4"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <input
              maxLength={160}
              value={comboSignature}
              onChange={(e) => setComboSignature(e.target.value)}
              placeholder="Combo (opcional)"
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <select
              value={generation}
              onChange={(e) => setGeneration(e.target.value as GenerationFilter)}
              className="px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="X">Gen X</option>
              <option value="Burst">Burst</option>
              <option value="Metal">Metal</option>
              <option value="Plastic">Plastic</option>
              <option value="Mixta">Mixta</option>
            </select>
          </div>

          <textarea
            rows={3}
            maxLength={800}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="Describe datos comprobados, resultados o estrategia (no compartas datos personales)..."
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />

          <label className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={consentChecked}
              onChange={(e) => setConsentChecked(e.target.checked)}
            />
            <span>
              Autorizo explícitamente que este elemento sea visible para mi equipo y pueda ser analizado por la IA entrenadora grupal.
            </span>
          </label>

          <button
            type="submit"
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
          >
            <Plus className="w-4 h-4" />
            Compartir con el equipo
          </button>

          {myPrivateCombos.length > 0 && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Aportar un combo privado puntual:
              </p>
              <div className="flex flex-wrap gap-2">
                {myPrivateCombos.slice(0, 4).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => handleQuickShareCombo(c)}
                    className="px-2.5 py-1 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    + {c.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {shareFeedback && (
            <p className="text-xs text-emerald-700 dark:text-emerald-300">{shareFeedback}</p>
          )}
        </form>

        {/* Data Hub List */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Centro de datos del equipo ({sharedItems.length})
              </h3>
            </div>
            <select
              value={filterCat}
              onChange={(e) => setFilterCat(e.target.value as TeamSharedCategory | 'todas')}
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="todas">Todas las categorías</option>
              {Object.entries(SHARED_CATEGORIES).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </div>

          {visibleItems.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
              Ningún integrante ha compartido datos en esta categoría todavía.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-96 overflow-y-auto">
              {visibleItems.map((item) => (
                <div key={item.id} className="py-3.5 flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {SHARED_CATEGORIES[item.category]} · Compartido por{' '}
                      <strong className="font-medium text-slate-700 dark:text-slate-200">
                        {item.ownerUsername}
                      </strong>{' '}
                      · {SOURCE_LABELS[item.verifiedSource]} · {formatFirestoreDate(item.createdAt)}
                    </p>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {item.title}
                    </p>
                    {item.comboSignature && (
                      <p className="text-xs font-mono text-blue-700 dark:text-blue-400">
                        {item.comboSignature} {item.generation ? `· Gen ${item.generation}` : ''}
                      </p>
                    )}
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {item.summary}
                    </p>
                  </div>
                  {(item.ownerUid === uid || isTeamAdmin) && (
                    <button
                      type="button"
                      title="Revocar y eliminar"
                      onClick={() => handleRevokeItem(item)}
                      className="p-1.5 text-slate-400 hover:text-red-600 shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Group AI Coach */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <BrainCircuit className="w-5 h-5 text-blue-700 dark:text-blue-400" />
              <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                IA entrenadora de equipo
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Analiza exclusivamente los {sharedItems.length} elementos autorizados del centro de datos, sin acceder a historiales privados.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={targetFormat}
              onChange={(e) => setTargetFormat(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="2v2">Preparar 2v2</option>
              <option value="4v4">Preparar 4v4</option>
              <option value="5v5">Preparar 5v5</option>
              <option value="liga_temporada">Liga por temporada</option>
            </select>
            <button
              type="button"
              disabled={aiLoading}
              onClick={handleRunTeamCoach}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white whitespace-nowrap"
            >
              {aiLoading && <Loader2 className="w-4 h-4 animate-spin" />}
              Analizar equipo
            </button>
          </div>
        </div>

        {aiError && <p className="text-sm text-red-600 dark:text-red-400">{aiError}</p>}

        {aiResult && (
          <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-4 text-sm">
            <div>
              <p className="text-xs text-slate-500">Enfoque recomendado</p>
              <h4 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                {aiResult.focusArea}
              </h4>
              <p className="mt-1 text-slate-700 dark:text-slate-300">{aiResult.summary}</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <p className="font-semibold mb-1">Complementariedad</p>
                <ul className="list-disc pl-5 text-slate-600 dark:text-slate-300 space-y-1 text-xs">
                  {aiResult.complementarity.map((x, i) => <li key={i}>{x}</li>)}
                </ul>
              </div>
              <div>
                <p className="font-semibold mb-1">Distribución de roles sugerida</p>
                <ul className="list-disc pl-5 text-slate-600 dark:text-slate-300 space-y-1 text-xs">
                  {aiResult.roleAssignments.map((x, i) => <li key={i}>{x}</li>)}
                </ul>
              </div>
              <div>
                <p className="font-semibold mb-1">Debilidades colectivas a cubrir</p>
                <ul className="list-disc pl-5 text-slate-600 dark:text-slate-300 space-y-1 text-xs">
                  {aiResult.collectiveWeaknesses.map((x, i) => <li key={i}>{x}</li>)}
                </ul>
              </div>
              <div>
                <p className="font-semibold mb-1">Entrenamientos grupales</p>
                <ul className="list-disc pl-5 text-slate-600 dark:text-slate-300 space-y-1 text-xs">
                  {aiResult.groupDrills.map((x, i) => <li key={i}>{x}</li>)}
                </ul>
              </div>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800 pt-3">
              Base de datos y estimaciones: {aiResult.dataBasisNote} · Preparación: {aiResult.tournamentReadinessNote}
            </p>
          </div>
        )}

        {aiPlans.length > 0 && !aiResult && (
          <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-3">
            <p className="text-xs font-medium text-slate-500">Últimos planes grupales guardados:</p>
            {aiPlans.slice(0, 3).map((p) => (
              <div key={p.id} className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                <p className="text-sm font-semibold">{p.focusArea}</p>
                <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line">{p.summary}</p>
                <p className="text-xs text-slate-500">{p.dataBasisNote}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
