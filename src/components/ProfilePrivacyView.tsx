import { useEffect, useState } from 'react';
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Download,
  Loader2,
  Lock,
  Plus,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { api } from '../lib/api';
import { AppSyncAndShortcutPanel } from './AppSyncAndShortcutPanel';
import {
  DEFAULT_EMBLEM_IMAGE,
  MODERATION_STATUS_LABELS,
} from '../lib/constants';
import {
  db,
  generateSafeId,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import { compressImageForModeration } from '../lib/imageUtils';
import type {
  AiMemory,
  ExperienceLevel,
  Generation,
  GenerationFilter,
  ModerationQueueItem,
  OwnedPart,
  PrivateCombo,
  PrivateSettings,
  PublicProfile,
  TrainingLog,
} from '../types/beylab';

interface ProfilePrivacyViewProps {
  uid: string;
  userEmail: string;
  profile: PublicProfile | null;
  settings: PrivateSettings | null;
  ownedParts: OwnedPart[];
  combos: PrivateCombo[];
  logs: TrainingLog[];
  aiMemory: AiMemory[];
  myModerationItems: ModerationQueueItem[];
  onRefresh: () => Promise<void>;
}

export function ProfilePrivacyView({
  uid,
  userEmail,
  profile,
  settings,
  ownedParts,
  combos,
  logs,
  aiMemory,
  myModerationItems,
  onRefresh,
}: ProfilePrivacyViewProps) {
  // Public profile fields
  const [username, setUsername] = useState(profile?.username || '');
  const [bio, setBio] = useState(profile?.bio || '');
  const [country, setCountry] = useState(profile?.country || '');
  const [showPublicCountry, setShowPublicCountry] = useState(
    profile?.showPublicCountry ?? false
  );
  const [experienceLevel, setExperienceLevel] = useState<ExperienceLevel>(
    profile?.experienceLevel || 'intermedio'
  );
  const [preferredGeneration, setPreferredGeneration] =
    useState<GenerationFilter>(profile?.preferredGeneration || 'X');
  const [sportsGoals, setSportsGoals] = useState(profile?.sportsGoals || '');
  const [avatarUrl, setAvatarUrl] = useState<string>(DEFAULT_EMBLEM_IMAGE);

  // Privacy toggles (strictly separated)
  const [allowPersonalizedAI, setAllowPersonalizedAI] = useState(
    settings?.allowPersonalizedAI ?? true
  );
  const [allowCollectiveLearning, setAllowCollectiveLearning] = useState(
    settings?.allowCollectiveLearning ?? false
  );
  const [voiceEnabled, setVoiceEnabled] = useState(
    settings?.voiceEnabled ?? true
  );
  const [minorSafetyAcknowledged, setMinorSafetyAcknowledged] = useState(
    settings?.minorSafetyAcknowledged ?? true
  );

  // Encrypted private vault (AES-256-GCM on server)
  const [vaultNote, setVaultNote] = useState('');
  const [vaultStatus, setVaultStatus] = useState<string | null>(null);
  const [vaultBusy, setVaultBusy] = useState(false);

  // Avatar moderation state
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarFeedback, setAvatarFeedback] = useState<string | null>(null);
  const [appealDrafts, setAppealDrafts] = useState<Record<string, string>>({});

  // Owned part form
  const [partName, setPartName] = useState('');
  const [partType, setPartType] = useState<OwnedPart['partType']>('Blade');
  const [partGen, setPartGen] = useState<Generation>('X');
  const [partQty, setPartQty] = useState(1);
  const [partCondition, setPartCondition] =
    useState<OwnedPart['condition']>('competitivo');

  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);

  useEffect(() => {
    if (profile) {
      setUsername(profile.username);
      setBio(profile.bio || '');
      setCountry(profile.country || '');
      setShowPublicCountry(profile.showPublicCountry);
      setExperienceLevel(profile.experienceLevel);
      setPreferredGeneration(profile.preferredGeneration);
      setSportsGoals(profile.sportsGoals || '');
    }
  }, [profile]);

  useEffect(() => {
    if (settings) {
      setAllowPersonalizedAI(settings.allowPersonalizedAI);
      setAllowCollectiveLearning(settings.allowCollectiveLearning);
      setVoiceEnabled(settings.voiceEnabled);
      setMinorSafetyAcknowledged(settings.minorSafetyAcknowledged);
    }
  }, [settings]);

  // Load approved avatar image if set
  useEffect(() => {
    if (!profile?.avatarMediaId || profile.avatarStatus !== 'approved') {
      setAvatarUrl(DEFAULT_EMBLEM_IMAGE);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const snap = await getDoc(doc(db, 'publicMedia', profile.avatarMediaId!));
        if (!cancelled && snap.exists()) {
          const data = snap.data() as { dataUrl?: string; moderationStatus?: string };
          if (data.dataUrl && data.moderationStatus === 'approved') {
            setAvatarUrl(data.dataUrl);
          }
        }
      } catch {
        setAvatarUrl(DEFAULT_EMBLEM_IMAGE);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [profile?.avatarMediaId, profile?.avatarStatus]);

  async function handleSaveProfileAndPrivacy(e: React.FormEvent) {
    e.preventDefault();
    if (username.trim().length < 2) {
      setSaveMessage('El nombre de usuario debe tener al menos 2 caracteres.');
      return;
    }
    setSaving(true);
    setSaveMessage(null);
    try {
      const profileRef = doc(db, 'publicProfiles', uid);
      if (profile) {
        await updateDoc(profileRef, {
          username: username.trim().slice(0, 32),
          bio: bio.trim().slice(0, 280),
          country: showPublicCountry ? country.trim().slice(0, 64) : '',
          showPublicCountry,
          experienceLevel,
          preferredGeneration,
          sportsGoals: sportsGoals.trim().slice(0, 240),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(profileRef, {
          uid,
          username: username.trim().slice(0, 32),
          bio: bio.trim().slice(0, 280),
          country: showPublicCountry ? country.trim().slice(0, 64) : '',
          showPublicCountry,
          experienceLevel,
          preferredGeneration,
          avatarStatus: 'none',
          sportsGoals: sportsGoals.trim().slice(0, 240),
          isBanned: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const settingsRef = doc(db, `users/${uid}/private/settings`);
      const nextSettingsPayload: Record<string, unknown> = {
        uid,
        allowPersonalizedAI,
        allowCollectiveLearning,
        voiceEnabled,
        minorSafetyAcknowledged,
        encryptionAlg: settings?.encryptionAlg || 'none',
        updatedAt: serverTimestamp(),
      };
      if (settings?.encryptedVaultCiphertext) {
        nextSettingsPayload.encryptedVaultCiphertext = settings.encryptedVaultCiphertext;
        nextSettingsPayload.encryptedVaultIv = settings.encryptedVaultIv || '';
        nextSettingsPayload.encryptedVaultTag = settings.encryptedVaultTag || '';
      }

      if (settings) {
        await updateDoc(settingsRef, {
          allowPersonalizedAI,
          allowCollectiveLearning,
          voiceEnabled,
          minorSafetyAcknowledged,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(settingsRef, nextSettingsPayload);
      }

      setSaveMessage('Perfil y preferencias de privacidad guardados correctamente.');
      await onRefresh();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `publicProfiles/${uid}`);
    } finally {
      setSaving(false);
    }
  }

  async function handleAvatarUpload(file: File | null) {
    if (!file) return;
    if (!profile) {
      setAvatarFeedback('Guarda primero tu nombre de usuario antes de subir una imagen.');
      return;
    }
    setAvatarBusy(true);
    setAvatarFeedback(null);
    try {
      const comp = await compressImageForModeration(file, 320, 0.8);
      const mod = await api.moderateImage(comp.base64, comp.mimeType, 'avatar');

      if (mod.status === 'rejected') {
        await setDoc(doc(db, 'moderationQueue', generateSafeId('mq')), {
          ownerId: uid,
          ownerUsername: profile.username,
          itemType: 'avatar',
          status: 'rejected',
          aiReason: mod.generalReason.slice(0, 320),
          aiFlags: mod.flags.join(', ').slice(0, 300),
          previewText: 'Imagen de perfil rechazada',
          appealRequested: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'publicProfiles', uid), {
          avatarStatus: 'rejected',
          updatedAt: serverTimestamp(),
        });
        setAvatarFeedback(
          `Imagen rechazada: ${mod.generalReason} No se mostró públicamente. Puedes subir otra imagen o solicitar una revisión.`
        );
      } else {
        const mediaId = generateSafeId('avatar');
        await setDoc(doc(db, 'publicMedia', mediaId), {
          ownerId: uid,
          purpose: 'avatar',
          moderationStatus: mod.status,
          mimeType: comp.mimeType,
          dataUrl: comp.dataUrl,
          createdAt: serverTimestamp(),
        });

        await updateDoc(doc(db, 'publicProfiles', uid), {
          avatarMediaId: mod.status === 'approved' ? mediaId : profile.avatarMediaId || '',
          avatarStatus: mod.status,
          updatedAt: serverTimestamp(),
        });

        if (mod.status === 'approved') {
          setAvatarUrl(comp.dataUrl);
          setAvatarFeedback('Imagen aprobada por la IA y publicada en tu perfil.');
        } else {
          await setDoc(doc(db, 'moderationQueue', generateSafeId('mq')), {
            ownerId: uid,
            ownerUsername: profile.username,
            itemType: 'avatar',
            targetId: mediaId,
            status: mod.status,
            aiReason: mod.generalReason.slice(0, 320),
            aiFlags: mod.flags.join(', ').slice(0, 300),
            previewText: 'Imagen de perfil pendiente de verificación',
            appealRequested: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          setAvatarFeedback(
            `Estado: ${MODERATION_STATUS_LABELS[mod.status]}. ${mod.generalReason} No será visible públicamente hasta completarse la revisión.`
          );
        }
      }
      await onRefresh();
    } catch (err) {
      setAvatarFeedback(
        err instanceof Error ? err.message : 'Error al procesar y moderar la imagen.'
      );
    } finally {
      setAvatarBusy(false);
    }
  }

  async function handleSaveEncryptedVault() {
    if (!settings) {
      setVaultStatus('Guarda primero tu perfil y preferencias de privacidad.');
      return;
    }
    setVaultBusy(true);
    setVaultStatus(null);
    try {
      const envelope = await api.encryptVault(vaultNote);
      await updateDoc(doc(db, `users/${uid}/private/settings`), {
        encryptedVaultCiphertext: envelope.ciphertext,
        encryptedVaultIv: envelope.iv,
        encryptedVaultTag: envelope.tag,
        encryptionAlg: envelope.alg,
        updatedAt: serverTimestamp(),
      });
      setVaultNote('');
      setVaultStatus('Notas privadas cifradas en el servidor con AES-256-GCM y almacenadas de forma segura.');
      await onRefresh();
    } catch (err) {
      setVaultStatus(err instanceof Error ? err.message : 'Error cifrando la bóveda.');
    } finally {
      setVaultBusy(false);
    }
  }

  async function handleDecryptVault() {
    if (
      !settings?.encryptedVaultCiphertext ||
      !settings.encryptedVaultIv ||
      !settings.encryptedVaultTag
    ) {
      setVaultStatus('No hay notas cifradas guardadas todavía.');
      return;
    }
    setVaultBusy(true);
    setVaultStatus(null);
    try {
      const res = await api.decryptVault({
        ciphertext: settings.encryptedVaultCiphertext,
        iv: settings.encryptedVaultIv,
        tag: settings.encryptedVaultTag,
        alg: 'aes-256-gcm',
      });
      setVaultNote(res.plaintext);
      setVaultStatus('Notas descifradas únicamente para tu sesión verificada.');
    } catch (err) {
      setVaultStatus(err instanceof Error ? err.message : 'No se pudieron descifrar las notas.');
    } finally {
      setVaultBusy(false);
    }
  }

  async function handleAddPart(e: React.FormEvent) {
    e.preventDefault();
    if (!partName.trim()) return;
    const id = generateSafeId('part');
    await setDoc(doc(db, `users/${uid}/parts`, id), {
      ownerId: uid,
      partName: partName.trim().slice(0, 64),
      partType,
      generation: partGen,
      quantity: Math.max(1, Math.min(99, Number(partQty) || 1)),
      condition: partCondition,
      createdAt: serverTimestamp(),
    });
    setPartName('');
    await onRefresh();
  }

  async function handleDeletePart(id: string) {
    await deleteDoc(doc(db, `users/${uid}/parts`, id));
    await onRefresh();
  }

  async function handleSubmitAppeal(item: ModerationQueueItem) {
    const reason = (appealDrafts[item.id] || '').trim();
    if (reason.length < 4) return;
    await updateDoc(doc(db, 'moderationQueue', item.id), {
      appealReason: reason.slice(0, 400),
      appealRequested: true,
      updatedAt: serverTimestamp(),
    });
    setAppealDrafts((prev) => ({ ...prev, [item.id]: '' }));
    await onRefresh();
  }

  function handleExportMyData() {
    const exportPayload = {
      exportedAt: new Date().toISOString(),
      publicProfile: profile,
      privacyPreferences: {
        allowPersonalizedAI: settings?.allowPersonalizedAI,
        allowCollectiveLearning: settings?.allowCollectiveLearning,
        voiceEnabled: settings?.voiceEnabled,
        encryptionAlg: settings?.encryptionAlg,
      },
      ownedParts,
      privateCombos: combos,
      trainingLogs: logs,
      aiMemory,
    };
    const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `beylab-x-mis-datos.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleDeletePersonalData() {
    setConfirmDeleteAll(false);
    for (const c of combos) await deleteDoc(doc(db, `users/${uid}/privateCombos`, c.id));
    for (const l of logs) await deleteDoc(doc(db, `users/${uid}/trainingLogs`, l.id));
    for (const p of ownedParts) await deleteDoc(doc(db, `users/${uid}/parts`, p.id));
    for (const m of aiMemory) await deleteDoc(doc(db, `users/${uid}/aiMemory`, m.id));
    if (settings) await deleteDoc(doc(db, `users/${uid}/private/settings`));
    if (profile) await deleteDoc(doc(db, 'publicProfiles', uid));
    await onRefresh();
  }

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <img
            src={avatarUrl}
            alt="Avatar actual del perfil"
            className="w-16 h-16 rounded-full object-cover border border-slate-300 dark:border-slate-700 bg-slate-900 shrink-0"
          />
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              {profile?.username || 'Configura tu perfil de jugador'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Correo privado (nunca visible en la comunidad): {userEmail}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Estado de imagen:{' '}
              {profile?.avatarStatus && profile.avatarStatus !== 'none'
                ? MODERATION_STATUS_LABELS[profile.avatarStatus]
                : 'Emblema predeterminado'}
            </p>
          </div>
        </div>
        <label className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0">
          {avatarBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
          Subir imagen (moderada por IA)
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => handleAvatarUpload(e.target.files?.[0] || null)}
          />
        </label>
      </div>

      {avatarFeedback && (
        <p className="text-sm p-3.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-900 dark:text-blue-200">
          {avatarFeedback}
        </p>
      )}

      {/* Profile Form + Privacy Controls */}
      <form
        onSubmit={handleSaveProfileAndPrivacy}
        className="grid grid-cols-1 lg:grid-cols-12 gap-6"
      >
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Datos del perfil público (sin datos sensibles)
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
              Nombre de usuario o apodo
              <input
                required
                minLength={2}
                maxLength={32}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
              Nivel de experiencia
              <select
                value={experienceLevel}
                onChange={(e) => setExperienceLevel(e.target.value as ExperienceLevel)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="principiante">Principiante</option>
                <option value="intermedio">Intermedio</option>
                <option value="avanzado">Avanzado</option>
                <option value="competitivo">Competitivo</option>
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
              Generación preferida
              <select
                value={preferredGeneration}
                onChange={(e) => setPreferredGeneration(e.target.value as GenerationFilter)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="X">Beyblade X</option>
                <option value="Burst">Burst</option>
                <option value="Metal">Metal Fight</option>
                <option value="Plastic">Plastic Gen</option>
                <option value="Mixta">Mixta</option>
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
              País o región (opcional)
              <input
                maxLength={64}
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="Ej. España, México, Japón"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={showPublicCountry}
              onChange={(e) => setShowPublicCountry(e.target.checked)}
            />
            Mostrar país o región en mi perfil público
          </label>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
            Descripción personal opcional
            <textarea
              rows={2}
              maxLength={280}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="No incluyas edad, fecha de nacimiento, teléfono ni dirección."
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </label>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 space-y-1">
            Objetivos deportivos
            <input
              maxLength={240}
              value={sportsGoals}
              onChange={(e) => setSportsGoals(e.target.value)}
              placeholder="Ej. Mejorar control del riel Xtreme con combos de ataque"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </label>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50"
          >
            {saving ? 'Guardando...' : 'Guardar perfil y preferencias'}
          </button>
          {saveMessage && (
            <p className="text-xs text-emerald-700 dark:text-emerald-300">{saveMessage}</p>
          )}
        </div>

        {/* Separated Privacy Consents */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-blue-700 dark:text-blue-400" />
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Control de datos y privacidad
            </h2>
          </div>

          <label className="flex items-start gap-2.5 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={allowPersonalizedAI}
              onChange={(e) => setAllowPersonalizedAI(e.target.checked)}
            />
            <span>
              <strong className="block text-slate-900 dark:text-slate-100">
                Personalización individual con IA
              </strong>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Permite que tu entrenador IA use tus propios combos, piezas y registros para recomendarte entrenamientos.
              </span>
            </span>
          </label>

          <label className="flex items-start gap-2.5 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={allowCollectiveLearning}
              onChange={(e) => setAllowCollectiveLearning(e.target.checked)}
            />
            <span>
              <strong className="block text-slate-900 dark:text-slate-100">
                Aprendizaje colectivo general (desidentificado)
              </strong>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Proceso independiente: solo permite aportar contadores estadísticos anónimos sin revelar tu identidad ni registros privados.
              </span>
            </span>
          </label>

          <label className="flex items-start gap-2.5 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={voiceEnabled}
              onChange={(e) => setVoiceEnabled(e.target.checked)}
            />
            <span className="text-xs text-slate-600 dark:text-slate-300">
              Habilitar funciones de voz durante entrenamientos.
            </span>
          </label>

          <label className="flex items-start gap-2.5 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={minorSafetyAcknowledged}
              onChange={(e) => setMinorSafetyAcknowledged(e.target.checked)}
            />
            <span className="text-xs text-slate-600 dark:text-slate-300">
              Comprendo las normas de comunidad pública sin mensajería privada y la prohibición de publicar datos personales.
            </span>
          </label>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Resumen de tus datos: {combos.length} combos privados · {logs.length} sesiones · {ownedParts.length} piezas · {aiMemory.length} memorias IA.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleExportMyData}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                <Download className="w-3.5 h-3.5" />
                Exportar mis datos
              </button>
              {confirmDeleteAll ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-red-700 dark:text-red-300">
                    ¿Confirmar eliminación permanente?
                  </span>
                  <button
                    type="button"
                    onClick={handleDeletePersonalData}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg bg-red-600 hover:bg-red-700 text-white"
                  >
                    Sí, eliminar todo
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteAll(false)}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
                  >
                    Cancelar
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteAll(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Eliminar todos mis datos
                </button>
              )}
            </div>
          </div>
        </div>
      </form>

      {/* Server-side AES-256-GCM Encrypted Private Vault */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-blue-700 dark:text-blue-400" />
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Bóveda privada encriptada en servidor (AES-256-GCM)
            </h2>
          </div>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            {settings?.encryptionAlg === 'aes-256-gcm' ? 'Activa (cifrada)' : 'Vacía'}
          </span>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Guarda estrategias confidenciales de torneo o notas personales. El servidor cifra el texto vinculado a tu identidad antes de almacenarlo.
        </p>
        <textarea
          rows={3}
          maxLength={4000}
          value={vaultNote}
          onChange={(e) => setVaultNote(e.target.value)}
          placeholder="Escribe notas sensibles privadas (solo tú puedes descifrarlas)..."
          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
        />
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={vaultBusy}
            onClick={handleSaveEncryptedVault}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50"
          >
            Cifrar y guardar
          </button>
          <button
            type="button"
            disabled={vaultBusy}
            onClick={handleDecryptVault}
            className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-50"
          >
            Descifrar mis notas
          </button>
        </div>
        {vaultStatus && <p className="text-xs text-slate-600 dark:text-slate-300">{vaultStatus}</p>}
      </div>

      {/* Owned Parts Inventory */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          Beyblades y piezas que posees ({ownedParts.length})
        </h2>
        <form onSubmit={handleAddPart} className="grid grid-cols-2 md:grid-cols-6 gap-3">
          <input
            value={partName}
            onChange={(e) => setPartName(e.target.value)}
            placeholder="Nombre de pieza"
            className="col-span-2 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <select
            value={partType}
            onChange={(e) => setPartType(e.target.value as OwnedPart['partType'])}
            className="px-2.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          >
            <option value="Blade">Blade</option>
            <option value="Ratchet">Ratchet</option>
            <option value="Bit">Bit</option>
            <option value="Bey">Bey completo</option>
            <option value="Stadium">Estadio</option>
            <option value="Launcher">Lanzador</option>
          </select>
          <select
            value={partGen}
            onChange={(e) => setPartGen(e.target.value as Generation)}
            className="px-2.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          >
            <option value="X">Gen X</option>
            <option value="Burst">Burst</option>
            <option value="Metal">Metal</option>
            <option value="Plastic">Plastic</option>
          </select>
          <select
            value={partCondition}
            onChange={(e) => setPartCondition(e.target.value as OwnedPart['condition'])}
            className="px-2.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          >
            <option value="nuevo">Nuevo</option>
            <option value="competitivo">Competitivo</option>
            <option value="entrenamiento">Entrenamiento</option>
            <option value="desgastado">Desgastado</option>
          </select>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
          >
            <Plus className="w-4 h-4" /> Añadir
          </button>
        </form>
        {ownedParts.length > 0 && (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {ownedParts.map((p) => (
              <div key={p.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                <span>
                  <strong className="text-slate-900 dark:text-slate-100">{p.partName}</strong>{' '}
                  <span className="text-xs text-slate-500">
                    · {p.partType} · Gen {p.generation} · Cant. {p.quantity} · {p.condition}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => handleDeletePart(p.id)}
                  className="text-slate-400 hover:text-red-600"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Home-screen shortcut, auto-update, community share & cross-app sync */}
      <AppSyncAndShortcutPanel profile={profile} combos={combos} logs={logs} />

      {/* My Moderation Status & Appeals */}
      {myModerationItems.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Mis revisiones de moderación y apelaciones
          </h2>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {myModerationItems.map((item) => (
              <div key={item.id} className="py-3.5 space-y-2">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  {item.itemType} · Estado: {MODERATION_STATUS_LABELS[item.status]}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Motivo general: {item.aiReason}
                </p>
                {item.appealRequested ? (
                  <p className="text-xs text-blue-700 dark:text-blue-400">
                    Apelación enviada: {item.appealReason}
                  </p>
                ) : (
                  (item.status === 'rejected' || item.status === 'needs_review') && (
                    <div className="flex gap-2">
                      <input
                        value={appealDrafts[item.id] || ''}
                        onChange={(e) =>
                          setAppealDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                        }
                        placeholder="Explica por qué solicitas revisión manual..."
                        className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <button
                        type="button"
                        onClick={() => handleSubmitAppeal(item)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
                      >
                        Apelar
                      </button>
                    </div>
                  )
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
