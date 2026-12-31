import { useState } from 'react';
import {
  ArrowRight,
  BrainCircuit,
  Check,
  Copy,
  Home,
  MessageSquare,
  Share2,
  ShieldCheck,
  Swords,
} from 'lucide-react';
import {
  ATTACK_COMBO_IMAGE,
  EVIDENCE_STATUS_LABELS,
  EXPERIENCE_LABELS,
  HERO_ARENA_IMAGE,
  STAMINA_COMBO_IMAGE,
} from '../lib/constants';
import {
  copyOfficialUrlToClipboard,
  getOfficialPageUrl,
  PWAInstallButton,
} from './PWAControls';
import { QuickAppLinkButton } from './QuickAppLinkButton';
import type {
  ActiveTab,
  CollectiveKnowledge,
  ForumPost,
  PrivateCombo,
  PublicProfile,
  TrainingLog,
} from '../types/beylab';

interface OverviewViewProps {
  profile: PublicProfile | null;
  combos: PrivateCombo[];
  logs: TrainingLog[];
  posts: ForumPost[];
  insights: CollectiveKnowledge[];
  onNavigate: (tab: ActiveTab) => void;
}

export function OverviewView({
  profile,
  combos,
  logs,
  posts,
  insights,
  onNavigate,
}: OverviewViewProps) {
  const [copiedOfficialUrl, setCopiedOfficialUrl] = useState(false);

  const matchLogs = logs.filter(
    (l) => l.outcome === 'victoria' || l.outcome === 'derrota'
  );
  const wins = matchLogs.filter((l) => l.outcome === 'victoria').length;
  const winRate =
    matchLogs.length > 0 ? Math.round((wins / matchLogs.length) * 100) : 0;

  async function handleCopyOfficial() {
    const ok = await copyOfficialUrlToClipboard(getOfficialPageUrl());
    if (ok) {
      setCopiedOfficialUrl(true);
      setTimeout(() => setCopiedOfficialUrl(false), 2200);
    }
  }

  async function handleShareOfficial() {
    const url = getOfficialPageUrl();
    if (!url) return;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'BEYLAB X',
          text: 'Guarda BEYLAB X en tu pantalla principal sin descargar nada. Siempre te lleva a la página oficial.',
          url,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    await handleCopyOfficial();
  }

  const canShareNatively =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <div className="space-y-8">
      {/* Hero Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col justify-between">
          <div className="relative h-64 lg:h-72 w-full bg-slate-900 overflow-hidden">
            <img
              src={HERO_ARENA_IMAGE}
              alt="Estadio competitivo de BEYLAB X con dos peonzas metálicas en colisión"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/40 to-transparent" />
            <div className="absolute bottom-5 left-6 right-6 text-white space-y-1.5">
              <p className="text-xs font-medium text-slate-200 tracking-wide">
                Plataforma deportiva global · Comunidad pública sin mensajería privada
              </p>
              <h1 className="text-2xl lg:text-3xl font-bold leading-tight">
                {profile
                  ? `Hola, ${profile.username}`
                  : 'Laboratorio y Comunidad BEYLAB X'}
              </h1>
            </div>
          </div>
          <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {profile
                  ? `Nivel ${EXPERIENCE_LABELS[profile.experienceLevel]} · Generación preferida ${profile.preferredGeneration}`
                  : 'Crea tu perfil para registrar combos, entrenamientos y participar en el foro.'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Tus registros privados permanecen aislados y cifrados; el aprendizaje general solo usa métricas desidentificadas.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate(profile ? 'training' : 'profile')}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white transition-colors whitespace-nowrap shrink-0"
            >
              {profile ? 'Abrir entrenador IA' : 'Configurar perfil'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Visual Showcase Cards */}
        <div className="lg:col-span-5 grid grid-rows-2 gap-6">
          <button
            type="button"
            onClick={() => onNavigate('lab')}
            className="group text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden hover:border-blue-600 dark:hover:border-blue-500 transition-colors flex flex-col sm:flex-row"
          >
            <div className="sm:w-40 h-32 sm:h-auto shrink-0 bg-slate-900 overflow-hidden">
              <img
                src={ATTACK_COMBO_IMAGE}
                alt="Configuración de ataque de precisión"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
              />
            </div>
            <div className="p-5 flex flex-col justify-between">
              <div className="space-y-1">
                <p className="text-xs text-slate-500 dark:text-slate-400">Laboratorio y combos</p>
                <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Configurador y simulador
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Prueba combinaciones contra estadios personalizados y la biblioteca universal.
                </p>
              </div>
              <span className="mt-3 text-xs font-medium text-blue-700 dark:text-blue-400 inline-flex items-center gap-1">
                Ir al laboratorio <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('learning')}
            className="group text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden hover:border-blue-600 dark:hover:border-blue-500 transition-colors flex flex-col sm:flex-row"
          >
            <div className="sm:w-40 h-32 sm:h-auto shrink-0 bg-slate-900 overflow-hidden">
              <img
                src={STAMINA_COMBO_IMAGE}
                alt="Configuración aerodinámica de resistencia"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
              />
            </div>
            <div className="p-5 flex flex-col justify-between">
              <div className="space-y-1">
                <p className="text-xs text-slate-500 dark:text-slate-400">Inteligencia colectiva</p>
                <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Base de conocimiento IA
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Distingue observaciones, hipótesis y conclusiones respaldadas sin exponer usuarios.
                </p>
              </div>
              <span className="mt-3 text-xs font-medium text-blue-700 dark:text-blue-400 inline-flex items-center gap-1">
                Ver patrones <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </div>
          </button>
        </div>
      </section>

      {/* Main Screen Home Shortcut Card */}
      <section className="rounded-xl border border-blue-200 dark:border-blue-900/70 bg-blue-50/70 dark:bg-blue-950/30 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-10 h-10 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0">
            <Home className="w-5 h-5" />
          </div>
          <div className="space-y-1 min-w-0">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Pantalla principal y vínculo rápido
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Pon BEYLAB X en tu inicio sin descargas ni tiendas y vincúlalo en 1 clic con apps compatibles como <strong>Nexus IA</strong>.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <PWAInstallButton
            showWhenInstalled
            label="Poner en pantalla principal"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 text-white transition-colors whitespace-nowrap shrink-0"
          />
          <QuickAppLinkButton
            profile={profile}
            combos={combos}
            logs={logs}
            label="Vincular con otra app"
            className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 text-xs sm:text-sm font-semibold rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/60 transition-colors whitespace-nowrap shrink-0"
          />
          <button
            type="button"
            onClick={canShareNatively ? handleShareOfficial : handleCopyOfficial}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs sm:text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            {copiedOfficialUrl ? (
              <>
                <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                Enlace copiado
              </>
            ) : canShareNatively ? (
              <>
                <Share2 className="w-4 h-4 shrink-0" />
                Compartir
              </>
            ) : (
              <>
                <Copy className="w-4 h-4 shrink-0" />
                Copiar enlace oficial
              </>
            )}
          </button>
        </div>
      </section>

      {/* Full-width 4-Column Metric Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="p-5 space-y-1">
          <p className="text-xs text-slate-500 dark:text-slate-400">Combos privados</p>
          <p className="text-2xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {combos.length}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">Solo visibles para ti</p>
        </div>
        <div className="p-5 space-y-1">
          <p className="text-xs text-slate-500 dark:text-slate-400">Tasa de victoria personal</p>
          <p className="text-2xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {matchLogs.length > 0 ? `${winRate}%` : '—'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {matchLogs.length} combates registrados
          </p>
        </div>
        <div className="p-5 space-y-1">
          <p className="text-xs text-slate-500 dark:text-slate-400">Publicaciones aprobadas</p>
          <p className="text-2xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {posts.filter((p) => p.moderationStatus === 'approved').length}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">Foro público moderado</p>
        </div>
        <div className="p-5 space-y-1">
          <p className="text-xs text-slate-500 dark:text-slate-400">Patrones colectivos</p>
          <p className="text-2xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {insights.length}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">Datos agregados anónimos</p>
        </div>
      </section>

      {/* Recent Community & Safety Pillars */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Actividad reciente de la comunidad
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('community')}
              className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
            >
              Ver todo el foro
            </button>
          </div>
          {posts.filter((p) => p.moderationStatus === 'approved').length === 0 ? (
            <div className="py-8 text-center space-y-3 border-t border-slate-100 dark:border-slate-800">
              <MessageSquare className="w-6 h-6 mx-auto text-slate-400" />
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Aún no hay publicaciones aprobadas. Comparte el primer combo o análisis técnico.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('community')}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                Abrir foro público
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {posts
                .filter((p) => p.moderationStatus === 'approved')
                .slice(0, 4)
                .map((post) => (
                  <button
                    key={post.id}
                    type="button"
                    onClick={() => onNavigate('community')}
                    className="w-full py-3.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors -mx-2 px-2 rounded-lg"
                  >
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {post.title}
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {post.authorUsername} · Gen {post.generation} · {post.replyCount} respuestas públicas
                    </p>
                  </button>
                ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-blue-700 dark:text-blue-400 shrink-0" />
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Garantías de diseño
            </h2>
          </div>
          <div className="space-y-4 text-sm text-slate-600 dark:text-slate-300">
            <div className="space-y-1">
              <p className="font-medium text-slate-900 dark:text-slate-100">
                Sin mensajería privada
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                No existen chats 1-a-1 ni mensajes directos. Todas las interacciones ocurren en el foro público moderado.
              </p>
            </div>
            <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-1">
              <p className="font-medium text-slate-900 dark:text-slate-100">
                Privacidad absoluta entre perfiles
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Ningún usuario puede leer tus combos privados, entrenamientos ni notas cifradas con AES-256-GCM.
              </p>
            </div>
            <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-1">
              <p className="font-medium text-slate-900 dark:text-slate-100">
                Aprendizaje continuo verificable
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {insights.length > 0
                  ? `Último patrón: ${insights[0].comboSignature} (${EVIDENCE_STATUS_LABELS[insights[0].evidenceStatus]}).`
                  : 'La IA distingue observaciones aisladas de conclusiones respaldadas por muestras reales.'}
              </p>
            </div>
          </div>
          <div className="pt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigate('profile')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <BrainCircuit className="w-3.5 h-3.5" />
              Control de privacidad
            </button>
            <button
              type="button"
              onClick={() => onNavigate('lab')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <Swords className="w-3.5 h-3.5" />
              Simulador de combates
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
