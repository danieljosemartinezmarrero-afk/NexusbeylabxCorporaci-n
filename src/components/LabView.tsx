import { useMemo, useState } from 'react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  BookOpen,
  FlaskConical,
  Layers,
  Plus,
  Star,
  Swords,
  Trash2,
} from 'lucide-react';
import {
  DEFAULT_STADIUMS,
  UNIVERSAL_PARTS_CATALOG,
} from '../lib/constants';
import { UniversalCatalogPanel } from './UniversalCatalogPanel';
import {
  db,
  generateSafeId,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import type {
  Archetype,
  CollectiveKnowledge,
  CustomStadium,
  Generation,
  PrivateCombo,
} from '../types/beylab';

interface LabViewProps {
  uid: string;
  combos: PrivateCombo[];
  stadiums: CustomStadium[];
  insights: CollectiveKnowledge[];
  onRefresh: () => Promise<void>;
  initialSubTab?: LabSubTab;
}

type LabSubTab = 'combos' | 'library' | 'simulator' | 'stadiums';

export function LabView({
  uid,
  combos,
  stadiums,
  insights,
  onRefresh,
  initialSubTab = 'combos',
}: LabViewProps) {
  const [subTab, setSubTab] = useState<LabSubTab>(initialSubTab);

  // Combo form
  const [name, setName] = useState('');
  const [generation, setGeneration] = useState<Generation>('X');
  const [archetype, setArchetype] = useState<Archetype>('Ataque');
  const [blade, setBlade] = useState('Phoenix Wing');
  const [ratchet, setRatchet] = useState('3-60');
  const [bit, setBit] = useState('Rush');
  const [notes, setNotes] = useState('');
  const [isExperimental, setIsExperimental] = useState(false);

  // Simulator state
  const [comboAId, setComboAId] = useState('');
  const [comboBBlade, setComboBBlade] = useState('Wizard Rod');
  const [comboBRatchet, setComboBRatchet] = useState('9-60');
  const [comboBBit, setComboBBit] = useState('Ball');
  const [simStadiumName, setSimStadiumName] = useState(DEFAULT_STADIUMS[0].name);
  const [simResult, setSimResult] = useState<{
    winPctA: number;
    finishOdds: { xtreme: number; over: number; burst: number; spin: number };
    metaNote: string;
  } | null>(null);

  // Custom stadium form
  const [stadName, setStadName] = useState('');
  const [diameterCm, setDiameterCm] = useState(43);
  const [railAggression, setRailAggression] = useState(7);
  const [surfaceFriction, setSurfaceFriction] = useState(5);
  const [pocketDepth, setPocketDepth] = useState(6);
  const [stadNotes, setStadNotes] = useState('');

  const allStadiums = useMemo(
    () => [
      ...DEFAULT_STADIUMS.map((s) => ({ ...s, isCustom: false, id: s.name })),
      ...stadiums.map((s) => ({ ...s, isCustom: true })),
    ],
    [stadiums]
  );

  async function handleSaveCombo(e: React.FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) return;
    const id = generateSafeId('combo');
    const path = `users/${uid}/privateCombos/${id}`;
    try {
      await setDoc(doc(db, path), {
        ownerId: uid,
        name: name.trim().slice(0, 64),
        generation,
        archetype,
        blade: blade.trim().slice(0, 64),
        ratchet: ratchet.trim().slice(0, 48),
        bit: bit.trim().slice(0, 48),
        stadium: simStadiumName.slice(0, 64),
        isFavorite: false,
        isExperimental,
        notes: notes.trim().slice(0, 500),
        wins: 0,
        losses: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setName('');
      setNotes('');
      await onRefresh();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  async function toggleFavorite(combo: PrivateCombo) {
    const path = `users/${uid}/privateCombos/${combo.id}`;
    try {
      await updateDoc(doc(db, path), {
        isFavorite: !combo.isFavorite,
        updatedAt: serverTimestamp(),
      });
      await onRefresh();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  async function deleteCombo(id: string) {
    const path = `users/${uid}/privateCombos/${id}`;
    try {
      await deleteDoc(doc(db, path));
      await onRefresh();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }

  function runSimulation() {
    const selectedA = combos.find((c) => c.id === comboAId);
    const bladeA = selectedA?.blade || blade;
    const bitA = selectedA?.bit || bit;
    const findStats = (n: string) =>
      UNIVERSAL_PARTS_CATALOG.find((p) => p.name.toLowerCase() === n.toLowerCase());

    const sBladeA = findStats(bladeA) || { attack: 60, defense: 55, stamina: 60 };
    const sBitA = findStats(bitA) || { attack: 60, defense: 55, stamina: 60 };
    const sBladeB = findStats(comboBBlade) || { attack: 55, defense: 60, stamina: 65 };
    const sBitB = findStats(comboBBit) || { attack: 50, defense: 60, stamina: 70 };
    const stad = allStadiums.find((s) => s.name === simStadiumName) || DEFAULT_STADIUMS[0];

    const atkA = sBladeA.attack * 0.6 + sBitA.attack * 0.4 + stad.railAggression * 1.4;
    const staA = sBladeA.stamina * 0.5 + sBitA.stamina * 0.5 + stad.surfaceFriction * 0.8;
    const defA = sBladeA.defense * 0.6 + sBitA.defense * 0.4;

    const atkB = sBladeB.attack * 0.6 + sBitB.attack * 0.4 + stad.railAggression * 1.1;
    const staB = sBladeB.stamina * 0.5 + sBitB.stamina * 0.5 + stad.surfaceFriction * 0.8;
    const defB = sBladeB.defense * 0.6 + sBitB.defense * 0.4;

    let scoreA = (atkA * 0.42 + defA * 0.28 + staA * 0.30);
    const scoreB = (atkB * 0.42 + defB * 0.28 + staB * 0.30);

    // Enrich with de-identified collective knowledge if available
    const sigA = `${bladeA} ${selectedA?.ratchet || ratchet} ${bitA}`.toLowerCase();
    const matchedInsight = insights.find((i) =>
      i.comboSignature.toLowerCase().includes(bladeA.toLowerCase()) ||
      i.comboSignature.toLowerCase() === sigA
    );
    let metaNote = 'Estimación física basada en arquetipos y geometría del estadio.';
    if (matchedInsight && matchedInsight.sampleCount >= 1) {
      const rate = (matchedInsight.winCount / matchedInsight.sampleCount) * 100;
      scoreA = scoreA * 0.78 + rate * 0.22;
      metaNote = `Enriquecido con ${matchedInsight.sampleCount} registros colectivos desidentificados (${Math.round(rate)}% de victoria agregada).`;
    }

    const total = Math.max(1, scoreA + scoreB);
    const winPctA = Math.min(88, Math.max(12, Math.round((scoreA / total) * 100)));

    const totalAtk = atkA + atkB;
    const totalSta = staA + staB;
    const xtreme = Math.round(Math.min(45, (stad.railAggression * 2.5 + totalAtk * 0.12)));
    const over = Math.round(Math.min(35, (stad.pocketDepth * 2.1 + totalAtk * 0.08)));
    const burst = Math.round(Math.min(25, Math.max(5, 18 - defB * 0.1 + totalAtk * 0.05)));
    const spin = Math.max(10, 100 - xtreme - over - burst);

    setSimResult({
      winPctA,
      finishOdds: { xtreme, over, burst, spin },
      metaNote,
    });
  }

  async function handleSaveStadium(e: React.FormEvent) {
    e.preventDefault();
    if (stadName.trim().length < 2) return;
    const id = generateSafeId('stad');
    const path = `users/${uid}/stadiums/${id}`;
    try {
      await setDoc(doc(db, path), {
        ownerId: uid,
        name: stadName.trim().slice(0, 64),
        diameterCm: Number(diameterCm),
        railAggression: Math.round(railAggression),
        surfaceFriction: Math.round(surfaceFriction),
        pocketDepth: Math.round(pocketDepth),
        notes: stadNotes.trim().slice(0, 300),
        createdAt: serverTimestamp(),
      });
      setStadName('');
      setStadNotes('');
      await onRefresh();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  async function deleteStadium(id: string) {
    const path = `users/${uid}/stadiums/${id}`;
    try {
      await deleteDoc(doc(db, path));
      await onRefresh();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            Laboratorio y biblioteca universal
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Tus combinaciones experimentales y estadios personalizados son privados y alimentan tu entrenador IA si lo autorizas.
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg self-start overflow-x-auto">
          {[
            { id: 'combos', label: 'Mis combos', icon: Layers },
            { id: 'library', label: 'Biblioteca', icon: BookOpen },
            { id: 'simulator', label: 'Simulador', icon: Swords },
            { id: 'stadiums', label: 'Estadios', icon: FlaskConical },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id as LabSubTab)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Combos */}
      {subTab === 'combos' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSaveCombo}
            className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 self-start"
          >
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Registrar combo privado
            </h2>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
              Nombre del combo
              <input
                type="text"
                maxLength={64}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ej. Phoenix Torneo v1"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
                Generación
                <select
                  value={generation}
                  onChange={(e) => setGeneration(e.target.value as Generation)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="X">Beyblade X</option>
                  <option value="Burst">Burst</option>
                  <option value="Metal">Metal Fight</option>
                  <option value="Plastic">Plastic</option>
                </select>
              </label>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
                Arquetipo
                <select
                  value={archetype}
                  onChange={(e) => setArchetype(e.target.value as Archetype)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="Ataque">Ataque</option>
                  <option value="Defensa">Defensa</option>
                  <option value="Resistencia">Resistencia</option>
                  <option value="Equilibrio">Equilibrio</option>
                </select>
              </label>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
                Blade / Layer
                <input
                  type="text"
                  maxLength={64}
                  value={blade}
                  onChange={(e) => setBlade(e.target.value)}
                  className="w-full px-2.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
                Ratchet / Disco
                <input
                  type="text"
                  maxLength={48}
                  value={ratchet}
                  onChange={(e) => setRatchet(e.target.value)}
                  className="w-full px-2.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
                Bit / Punta
                <input
                  type="text"
                  maxLength={48}
                  value={bit}
                  onChange={(e) => setBit(e.target.value)}
                  className="w-full px-2.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={isExperimental}
                onChange={(e) => setIsExperimental(e.target.checked)}
              />
              Marcar como configuración experimental
            </label>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
              Notas de rendimiento (privadas)
              <textarea
                rows={2}
                maxLength={500}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ángulo de lanzamiento, comportamiento contra Wizard Rod..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
            >
              <Plus className="w-4 h-4" />
              Guardar combo privado
            </button>
          </form>

          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Tus configuraciones guardadas ({combos.length})
            </h2>
            {combos.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
                No tienes combos registrados todavía. Añade uno para probarlo en el simulador o recibir recomendaciones de IA.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {combos.map((c) => (
                  <div key={c.id} className="py-4 flex items-start justify-between gap-4">
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {c.name}
                      </p>
                      <p className="text-xs font-mono text-slate-600 dark:text-slate-300">
                        {c.blade} · {c.ratchet} · {c.bit}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Gen {c.generation} · {c.archetype}
                        {c.isExperimental ? ' · Experimental' : ''} · {c.wins}V / {c.losses}D
                      </p>
                      {c.notes && (
                        <p className="text-xs text-slate-600 dark:text-slate-400">{c.notes}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        aria-label="Marcar favorito"
                        onClick={() => toggleFavorite(c)}
                        className={`p-2 rounded-lg border border-slate-200 dark:border-slate-700 ${
                          c.isFavorite ? 'text-amber-500' : 'text-slate-400'
                        }`}
                      >
                        <Star className="w-4 h-4" fill={c.isFavorite ? 'currentColor' : 'none'} />
                      </button>
                      <button
                        type="button"
                        aria-label="Eliminar combo"
                        onClick={() => deleteCombo(c.id)}
                        className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Universal Smart Catalog */}
      {subTab === 'library' && (
        <UniversalCatalogPanel
          onSelectForSimulator={(partName) => {
            setBlade(partName);
            setSubTab('simulator');
          }}
        />
      )}

      {/* Simulator */}
      {subTab === 'simulator' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Simulador de enfrentamientos enriquecido con datos reales
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Compara tus combos con estadísticas físicas y tasas agregadas anónimas de la comunidad.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
              Tu combinación (Combo A)
              <select
                value={comboAId}
                onChange={(e) => setComboAId(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">{blade} {ratchet} {bit} (actual)</option>
                {combos.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.blade} {c.ratchet} {c.bit})
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
              Rival (Combo B)
              <div className="grid grid-cols-3 gap-2">
                <input
                  value={comboBBlade}
                  onChange={(e) => setComboBBlade(e.target.value)}
                  className="px-2 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  value={comboBRatchet}
                  onChange={(e) => setComboBRatchet(e.target.value)}
                  className="px-2 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  value={comboBBit}
                  onChange={(e) => setComboBBit(e.target.value)}
                  className="px-2 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </label>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
              Estadio
              <select
                value={simStadiumName}
                onChange={(e) => setSimStadiumName(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {allStadiums.map((s) => (
                  <option key={s.id} value={s.name}>{s.name}</option>
                ))}
              </select>
            </label>
          </div>
          <button
            type="button"
            onClick={runSimulation}
            className="px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
          >
            Ejecutar simulación
          </button>

          {simResult && (
            <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <p className="text-xs text-slate-500">Probabilidad Combo A</p>
                  <p className="text-2xl font-mono font-semibold tabular-nums text-blue-700 dark:text-blue-400">
                    {simResult.winPctA}%
                  </p>
                </div>
                <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <p className="text-xs text-slate-500">Xtreme Finish</p>
                  <p className="text-xl font-mono tabular-nums">{simResult.finishOdds.xtreme}%</p>
                </div>
                <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <p className="text-xs text-slate-500">Over Finish</p>
                  <p className="text-xl font-mono tabular-nums">{simResult.finishOdds.over}%</p>
                </div>
                <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <p className="text-xs text-slate-500">Burst Finish</p>
                  <p className="text-xl font-mono tabular-nums">{simResult.finishOdds.burst}%</p>
                </div>
                <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <p className="text-xs text-slate-500">Spin Finish</p>
                  <p className="text-xl font-mono tabular-nums">{simResult.finishOdds.spin}%</p>
                </div>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">{simResult.metaNote}</p>
            </div>
          )}
        </div>
      )}

      {/* Custom Stadiums */}
      {subTab === 'stadiums' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSaveStadium}
            className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 self-start"
          >
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Crear estadio personalizado
            </h2>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
              Nombre del estadio
              <input
                type="text"
                maxLength={64}
                value={stadName}
                onChange={(e) => setStadName(e.target.value)}
                placeholder="Ej. Arena de práctica X2"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                Diámetro (cm): <span className="font-mono tabular-nums">{diameterCm}</span>
                <input
                  type="range"
                  min={30}
                  max={70}
                  value={diameterCm}
                  onChange={(e) => setDiameterCm(Number(e.target.value))}
                  className="w-full"
                />
              </label>
              <label className="space-y-1">
                Agresividad riel: <span className="font-mono tabular-nums">{railAggression}/10</span>
                <input
                  type="range"
                  min={1}
                  max={10}
                  value={railAggression}
                  onChange={(e) => setRailAggression(Number(e.target.value))}
                  className="w-full"
                />
              </label>
              <label className="space-y-1">
                Fricción superficie: <span className="font-mono tabular-nums">{surfaceFriction}/10</span>
                <input
                  type="range"
                  min={1}
                  max={10}
                  value={surfaceFriction}
                  onChange={(e) => setSurfaceFriction(Number(e.target.value))}
                  className="w-full"
                />
              </label>
              <label className="space-y-1">
                Profundidad bolsillos: <span className="font-mono tabular-nums">{pocketDepth}/10</span>
                <input
                  type="range"
                  min={1}
                  max={10}
                  value={pocketDepth}
                  onChange={(e) => setPocketDepth(Number(e.target.value))}
                  className="w-full"
                />
              </label>
            </div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
              Notas
              <textarea
                rows={2}
                maxLength={300}
                value={stadNotes}
                onChange={(e) => setStadNotes(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
            <button
              type="submit"
              className="w-full px-4 py-2.5 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
            >
              Guardar estadio
            </button>
          </form>

          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Estadios disponibles
            </h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {allStadiums.map((s) => (
                <div key={s.id} className="py-3.5 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {s.name}
                    </p>
                    <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {s.diameterCm} cm · Riel {s.railAggression}/10 · Fricción {s.surfaceFriction}/10 · Bolsillos {s.pocketDepth}/10
                    </p>
                  </div>
                  {s.isCustom && (
                    <button
                      type="button"
                      onClick={() => deleteStadium(s.id)}
                      className="text-xs text-red-600 hover:underline"
                    >
                      Eliminar
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
