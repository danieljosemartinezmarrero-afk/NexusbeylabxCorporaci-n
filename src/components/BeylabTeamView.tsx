import { useCallback, useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Bell,
  Check,
  Database,
  LogOut,
  Plus,
  Search,
  Shield,
  Trophy,
  UserMinus,
  UserPlus,
  Users,
  Vote,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  db,
  formatFirestoreDate,
  generateSafeId,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import type {
  PrivateCombo,
  PublicProfile,
  SystemNotification,
  Team,
  TeamAiPlan,
  TeamEmblemKey,
  TeamInvitation,
  TeamMember,
  TeamSharedItem,
  TeamSlotRole,
  TeamTournament,
  TeamVote,
  TeamVoteBallot,
} from '../types/beylab';
import { TeamDataHubAndAI } from './TeamDataHubAndAI';
import { TEAM_EMBLEMS, TeamEmblem } from './TeamEmblem';
import { TeamTournamentsPanel } from './TeamTournamentsPanel';

type TeamSubTab =
  | 'mi_equipo'
  | 'crear'
  | 'invitaciones'
  | 'votaciones'
  | 'datos_ia'
  | 'torneos'
  | 'avisos';

const ACCEPT_INVITE_WARNING =
  'Si aceptas esta invitación, pasarás a formar parte de este equipo. Tu incorporación ocupará una plaza disponible y quedará registrada en el historial de miembros.';

const LEAVE_TEAM_WARNING =
  '¿Estás seguro de que quieres abandonar este equipo? Si sales, perderás tu plaza y podrías tener dificultades para volver a incorporarte si el equipo se llena o decide no aceptar nuevas solicitudes.';

interface BeylabTeamViewProps {
  uid: string;
  profile: PublicProfile | null;
  isAdmin: boolean;
  myPrivateCombos: PrivateCombo[];
  onNavigateProfile: () => void;
}

export function BeylabTeamView({
  uid,
  profile,
  isAdmin,
  myPrivateCombos,
  onNavigateProfile,
}: BeylabTeamViewProps) {
  const [subTab, setSubTab] = useState<TeamSubTab>('mi_equipo');
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Core Team state
  const [publicTeams, setPublicTeams] = useState<Team[]>([]);
  const [myTeam, setMyTeam] = useState<Team | null>(null);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [votes, setVotes] = useState<TeamVote[]>([]);
  const [ballotsByVote, setBallotsByVote] = useState<Record<string, TeamVoteBallot[]>>({});
  const [sharedItems, setSharedItems] = useState<TeamSharedItem[]>([]);
  const [aiPlans, setAiPlans] = useState<TeamAiPlan[]>([]);

  // Invitations, Tournaments & One-way Notifications
  const [receivedInvites, setReceivedInvites] = useState<TeamInvitation[]>([]);
  const [sentInvites, setSentInvites] = useState<TeamInvitation[]>([]);
  const [tournaments, setTournaments] = useState<TeamTournament[]>([]);
  const [notifications, setNotifications] = useState<SystemNotification[]>([]);

  // Create Team form
  const [newName, setNewName] = useState('');
  const [newEmblem, setNewEmblem] = useState<TeamEmblemKey>('rotor');
  const [newDescription, setNewDescription] = useState('');
  const [newStarterLimit, setNewStarterLimit] = useState<4 | 5>(4);
  const [newSubLimit, setNewSubLimit] = useState<number>(3);
  const [newPrivacy, setNewPrivacy] = useState<'publico_stats' | 'solo_equipo'>('publico_stats');
  const [newSeason, setNewSeason] = useState('Temporada 2027-A');

  // Inline confirmations (NO window.confirm)
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [confirmRemoveMember, setConfirmRemoveMember] = useState<TeamMember | null>(null);
  const [confirmAcceptInvite, setConfirmAcceptInvite] = useState<TeamInvitation | null>(null);

  // Admin team settings / manual match log
  const [manualMatchOutcome, setManualMatchOutcome] = useState<'victoria' | 'derrota'>('victoria');
  const [newAchievements, setNewAchievements] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [showTeamSettings, setShowTeamSettings] = useState(false);

  // Invite Search
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState<PublicProfile[]>([]);
  const [searching, setSearching] = useState(false);
  const [inviteRole, setInviteRole] = useState<TeamSlotRole>('titular');
  const [inviteConditions, setInviteConditions] = useState(
    'Respetar la normativa deportiva de BEYLAB X, sin mensajería privada, y compartir solo datos voluntarios.'
  );

  // Voting controls
  const [newVoteKind, setNewVoteKind] = useState<'nombre' | 'emblema'>('nombre');
  const [newVoteTitle, setNewVoteTitle] = useState('');
  const [newOptionByVote, setNewOptionByVote] = useState<Record<string, string>>({});

  const loadTeamWorkspace = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const [pubTeamsSnap, adminTeamsSnap, recInvSnap, sentInvSnap, tournSnap, notifSnap] =
        await Promise.all([
          getDocs(
            query(
              collection(db, 'teams'),
              where('privacyMode', '==', 'publico_stats'),
              limit(40)
            )
          ).catch(() => null),
          getDocs(
            query(collection(db, 'teams'), where('adminUid', '==', uid), limit(10))
          ).catch(() => null),
          getDocs(
            query(collection(db, 'teamInvitations'), where('invitedUid', '==', uid), limit(30))
          ).catch(() => null),
          getDocs(
            query(collection(db, 'teamInvitations'), where('adminUid', '==', uid), limit(30))
          ).catch(() => null),
          getDocs(
            query(
              collection(db, 'teamTournaments'),
              where('requiredStarters', 'in', [2, 4, 5]),
              limit(30)
            )
          ).catch(() => null),
          getDocs(
            query(
              collection(db, 'teamNotifications'),
              where('recipientUid', '==', uid),
              limit(40)
            )
          ).catch(() => null),
        ]);

      const teamMap = new Map<string, Team>();
      pubTeamsSnap?.docs.forEach((d) =>
        teamMap.set(d.id, { id: d.id, ...(d.data() as Omit<Team, 'id'>) })
      );
      adminTeamsSnap?.docs.forEach((d) =>
        teamMap.set(d.id, { id: d.id, ...(d.data() as Omit<Team, 'id'>) })
      );
      const mergedTeams = Array.from(teamMap.values());
      setPublicTeams(mergedTeams);

      const recInvites = recInvSnap
        ? recInvSnap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<TeamInvitation, 'id'>),
          }))
        : [];
      setReceivedInvites(recInvites);
      setSentInvites(
        sentInvSnap
          ? sentInvSnap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<TeamInvitation, 'id'>),
            }))
          : []
      );
      setTournaments(
        tournSnap
          ? tournSnap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<TeamTournament, 'id'>),
            }))
          : []
      );
      setNotifications(
        notifSnap
          ? notifSnap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<SystemNotification, 'id'>),
            }))
          : []
      );

      // Locate user's active team: first any team they admin, else candidate teams from accepted invites or public list
      let resolvedTeam: Team | null = null;
      const candidateIds = new Set<string>();
      adminTeamsSnap?.docs.forEach((d) => candidateIds.add(d.id));
      recInvites
        .filter((inv) => inv.status === 'aceptada')
        .forEach((inv) => candidateIds.add(inv.teamId));
      mergedTeams.forEach((t) => candidateIds.add(t.id));

      for (const candidateId of candidateIds) {
        const memSnap = await getDoc(doc(db, `teams/${candidateId}/members`, uid)).catch(
          () => null
        );
        if (memSnap?.exists() && (memSnap.data() as TeamMember).status === 'activo') {
          const existing = teamMap.get(candidateId);
          if (existing) {
            resolvedTeam = existing;
          } else {
            const tSnap = await getDoc(doc(db, 'teams', candidateId)).catch(() => null);
            if (tSnap?.exists()) {
              resolvedTeam = { id: tSnap.id, ...(tSnap.data() as Omit<Team, 'id'>) };
            }
          }
          if (resolvedTeam) break;
        }
      }

      setMyTeam(resolvedTeam);
      if (resolvedTeam) {
        setEditDescription(resolvedTeam.description || '');
        setNewAchievements(resolvedTeam.achievements || '');

        const [mSnap, vSnap, sSnap, pSnap] = await Promise.all([
          getDocs(query(collection(db, `teams/${resolvedTeam.id}/members`), limit(30))).catch(
            () => null
          ),
          getDocs(query(collection(db, `teams/${resolvedTeam.id}/votes`), limit(20))).catch(
            () => null
          ),
          getDocs(query(collection(db, `teams/${resolvedTeam.id}/sharedData`), limit(50))).catch(
            () => null
          ),
          getDocs(query(collection(db, `teams/${resolvedTeam.id}/aiPlans`), limit(15))).catch(
            () => null
          ),
        ]);

        const mList = mSnap
          ? mSnap.docs.map((d) => d.data() as TeamMember)
          : [];
        setMembers(mList);

        const vList = vSnap
          ? vSnap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<TeamVote, 'id'>),
            }))
          : [];
        setVotes(vList);

        const ballotEntries = await Promise.all(
          vList.map(async (v) => {
            const bSnap = await getDocs(
              query(collection(db, `teams/${resolvedTeam!.id}/votes/${v.id}/ballots`), limit(30))
            ).catch(() => null);
            return [
              v.id,
              bSnap ? bSnap.docs.map((d) => d.data() as TeamVoteBallot) : [],
            ] as const;
          })
        );
        const bMap: Record<string, TeamVoteBallot[]> = {};
        ballotEntries.forEach(([k, arr]) => {
          bMap[k] = arr;
        });
        setBallotsByVote(bMap);

        setSharedItems(
          sSnap
            ? sSnap.docs.map((d) => ({
                id: d.id,
                ...(d.data() as Omit<TeamSharedItem, 'id'>),
              }))
            : []
        );
        setAiPlans(
          pSnap
            ? pSnap.docs.map((d) => ({
                id: d.id,
                ...(d.data() as Omit<TeamAiPlan, 'id'>),
              }))
            : []
        );
      } else {
        setMembers([]);
        setVotes([]);
        setBallotsByVote({});
        setSharedItems([]);
        setAiPlans([]);
      }
    } finally {
      setLoading(false);
    }
  }, [uid]);

  useEffect(() => {
    loadTeamWorkspace();
  }, [loadTeamWorkspace]);

  const activeMembers = members.filter((m) => m.status === 'activo');
  const formerMembers = members.filter((m) => m.status !== 'activo');
  const activeStarters = activeMembers.filter((m) => m.role === 'titular');
  const activeSubs = activeMembers.filter((m) => m.role === 'suplente');
  const isTeamAdmin = Boolean(myTeam && myTeam.adminUid === uid);
  const unreadNotifCount = notifications.filter((n) => !n.read).length;
  const pendingInviteCount = receivedInvites.filter((i) => i.status === 'pendiente').length;

  async function sendNotification(
    recipientUid: string,
    kind: SystemNotification['kind'],
    title: string,
    message: string
  ) {
    const id = generateSafeId('notif');
    await setDoc(doc(db, 'teamNotifications', id), {
      recipientUid,
      kind,
      title: title.slice(0, 80),
      message: message.slice(0, 320),
      read: false,
      createdAt: serverTimestamp(),
    }).catch(() => {});
  }

  async function handleCreateTeam(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) {
      setErrorMessage('Primero configura tu nombre de usuario en Perfil y privacidad.');
      return;
    }
    if (myTeam) {
      setErrorMessage('Ya perteneces a un equipo activo. Sal de tu equipo actual para crear uno nuevo.');
      return;
    }
    const cleanName = newName.trim();
    if (cleanName.length < 2 || cleanName.length > 48) {
      setErrorMessage('El nombre del equipo debe tener entre 2 y 48 caracteres.');
      return;
    }
    const teamId = generateSafeId('team');
    const voteId = generateSafeId('vote');
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      await setDoc(doc(db, 'teams', teamId), {
        name: cleanName,
        emblemKey: newEmblem,
        description: newDescription.trim().slice(0, 360),
        adminUid: uid,
        starterLimit: newStarterLimit,
        substituteLimit: newSubLimit,
        starterCount: 1,
        subCount: 0,
        privacyMode: newPrivacy,
        totalMatches: 0,
        wins: 0,
        losses: 0,
        tournamentsPlayed: 0,
        championships: 0,
        seasonLabel: newSeason.trim().slice(0, 32) || 'Temporada 2027-A',
        achievements: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, `teams/${teamId}/members`, uid), {
        uid,
        username: profile.username,
        experienceLevel: profile.experienceLevel,
        role: 'titular',
        isTeamAdmin: true,
        status: 'activo',
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Automatic democratic name voting round on creation
      await setDoc(doc(db, `teams/${teamId}/votes`, voteId), {
        teamId,
        kind: 'nombre',
        title: `Votación inicial del nombre oficial`,
        status: 'abierta',
        options: [cleanName],
        createdByUid: uid,
        createdAt: serverTimestamp(),
      });

      setNewName('');
      setNewDescription('');
      setStatusMessage(
        `Equipo "${cleanName}" creado. Se inició automáticamente la votación democrática del nombre oficial.`
      );
      setSubTab('mi_equipo');
      await loadTeamWorkspace();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `teams/${teamId}`);
    }
  }

  async function handleSearchPlayers(e: React.FormEvent) {
    e.preventDefault();
    setSearching(true);
    setErrorMessage(null);
    try {
      const snap = await getDocs(
        query(collection(db, 'publicProfiles'), where('isBanned', '==', false), limit(40))
      );
      const qLower = searchTerm.trim().toLowerCase();
      const list = snap.docs
        .map((d) => d.data() as PublicProfile)
        .filter(
          (p) =>
            p.uid !== uid &&
            (!qLower || p.username.toLowerCase().includes(qLower)) &&
            !activeMembers.some((m) => m.uid === p.uid)
        );
      setSearchResults(list);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'publicProfiles');
    } finally {
      setSearching(false);
    }
  }

  async function handleSendInvite(target: PublicProfile) {
    if (!myTeam || !profile || !isTeamAdmin) return;
    const starterFree = myTeam.starterLimit - myTeam.starterCount;
    const subFree = myTeam.substituteLimit - myTeam.subCount;
    const avail = inviteRole === 'titular' ? starterFree : subFree;

    if (avail <= 0) {
      setErrorMessage(
        `No quedan plazas disponibles de ${inviteRole} en ${myTeam.name}. Cambia el tipo de plaza o amplía el formato.`
      );
      return;
    }

    const inviteId = generateSafeId('inv');
    const compositionSnapshot = `${myTeam.starterCount}/${myTeam.starterLimit} titulares · ${myTeam.subCount}/${myTeam.substituteLimit} suplentes`;
    try {
      await setDoc(doc(db, 'teamInvitations', inviteId), {
        teamId: myTeam.id,
        teamName: myTeam.name,
        teamEmblemKey: myTeam.emblemKey,
        adminUid: uid,
        adminUsername: profile.username,
        invitedUid: target.uid,
        invitedUsername: target.username,
        slotRole: inviteRole,
        compositionSnapshot,
        slotsAvailable: avail,
        conditions: inviteConditions.trim().slice(0, 240),
        status: 'pendiente',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await sendNotification(
        target.uid,
        'invitacion',
        `Invitación a ${myTeam.name}`,
        `${profile.username} te invitó como ${inviteRole} en ${myTeam.name}. Revisa la pestaña Invitaciones para aceptar o rechazar.`
      );
      setStatusMessage(`Invitación enviada a ${target.username} como ${inviteRole}.`);
      await loadTeamWorkspace();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `teamInvitations/${inviteId}`);
    }
  }

  async function handleAcceptInvite(inv: TeamInvitation) {
    if (!profile) {
      setErrorMessage('Configura tu perfil antes de aceptar una invitación.');
      return;
    }
    if (myTeam) {
      setErrorMessage('Ya estás en un equipo activo. Abandona tu equipo actual primero.');
      setConfirmAcceptInvite(null);
      return;
    }

    const teamRef = doc(db, 'teams', inv.teamId);
    const invRef = doc(db, 'teamInvitations', inv.id);
    const memRef = doc(db, `teams/${inv.teamId}/members`, uid);
    setErrorMessage(null);

    try {
      // Check visibility first; if solo_equipo, join then verify slots and roll back if full
      let teamData: Team | null = null;
      const preSnap = await getDoc(teamRef).catch(() => null);
      if (preSnap?.exists()) {
        teamData = { id: preSnap.id, ...(preSnap.data() as Omit<Team, 'id'>) };
      }

      if (teamData) {
        const isFull =
          inv.slotRole === 'titular'
            ? teamData.starterCount >= teamData.starterLimit
            : teamData.subCount >= teamData.substituteLimit;
        if (isFull) {
          const note = `El equipo alcanzó el límite de plazas de ${inv.slotRole} antes de tu respuesta.`;
          await updateDoc(invRef, {
            status: 'invalidada',
            statusNote: note,
            updatedAt: serverTimestamp(),
          });
          await sendNotification(uid, 'plaza_llena', 'Invitación invalidada', note);
          setConfirmAcceptInvite(null);
          setErrorMessage(note);
          await loadTeamWorkspace();
          return;
        }

        await updateDoc(
          teamRef,
          inv.slotRole === 'titular'
            ? { starterCount: teamData.starterCount + 1, updatedAt: serverTimestamp() }
            : { subCount: teamData.subCount + 1, updatedAt: serverTimestamp() }
        );
        await setDoc(memRef, {
          uid,
          username: profile.username,
          experienceLevel: profile.experienceLevel,
          role: inv.slotRole,
          isTeamAdmin: false,
          status: 'activo',
          joinedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        // solo_equipo flow: create member doc to gain read permission, verify slot, roll back if full
        await setDoc(memRef, {
          uid,
          username: profile.username,
          experienceLevel: profile.experienceLevel,
          role: inv.slotRole,
          isTeamAdmin: false,
          status: 'activo',
          joinedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        const postSnap = await getDoc(teamRef);
        const postData = postSnap.data() as Team;
        const isFull =
          inv.slotRole === 'titular'
            ? postData.starterCount >= postData.starterLimit
            : postData.subCount >= postData.substituteLimit;
        if (isFull) {
          await updateDoc(memRef, { status: 'salio', updatedAt: serverTimestamp() });
          const note = `El equipo alcanzó el límite de plazas de ${inv.slotRole} antes de tu respuesta.`;
          await updateDoc(invRef, {
            status: 'invalidada',
            statusNote: note,
            updatedAt: serverTimestamp(),
          });
          await sendNotification(uid, 'plaza_llena', 'Invitación invalidada', note);
          setConfirmAcceptInvite(null);
          setErrorMessage(note);
          await loadTeamWorkspace();
          return;
        }
        await updateDoc(
          teamRef,
          inv.slotRole === 'titular'
            ? { starterCount: postData.starterCount + 1, updatedAt: serverTimestamp() }
            : { subCount: postData.subCount + 1, updatedAt: serverTimestamp() }
        );
      }

      await updateDoc(invRef, {
        status: 'aceptada',
        statusNote: 'Incorporación confirmada voluntariamente.',
        updatedAt: serverTimestamp(),
      });
      setConfirmAcceptInvite(null);
      setStatusMessage(`Te uniste a ${inv.teamName} como ${inv.slotRole}.`);
      setSubTab('mi_equipo');
      await loadTeamWorkspace();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `teamInvitations/${inv.id}`);
    }
  }

  async function handleRejectInvite(inv: TeamInvitation) {
    try {
      await updateDoc(doc(db, 'teamInvitations', inv.id), {
        status: 'rechazada',
        statusNote: 'Rechazada por el jugador invitado.',
        updatedAt: serverTimestamp(),
      });
      setStatusMessage(`Invitación a ${inv.teamName} rechazada.`);
      await loadTeamWorkspace();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `teamInvitations/${inv.id}`);
    }
  }

  async function handleLeaveTeam() {
    if (!myTeam || !profile) return;
    const myMember = members.find((m) => m.uid === uid && m.status === 'activo');
    if (!myMember) return;
    try {
      // Decrement count FIRST while still active member so firestore.rules allow update
      await updateDoc(
        doc(db, 'teams', myTeam.id),
        myMember.role === 'titular'
          ? {
              starterCount: Math.max(0, myTeam.starterCount - 1),
              updatedAt: serverTimestamp(),
            }
          : {
              subCount: Math.max(0, myTeam.subCount - 1),
              updatedAt: serverTimestamp(),
            }
      );
      await updateDoc(doc(db, `teams/${myTeam.id}/members`, uid), {
        status: 'salio',
        updatedAt: serverTimestamp(),
      });
      if (myTeam.adminUid !== uid) {
        await sendNotification(
          myTeam.adminUid,
          'salida_miembro',
          'Salida de integrante',
          `${profile.username} abandonó voluntariamente ${myTeam.name}. Su plaza de ${myMember.role} quedó disponible.`
        );
      }
      setConfirmLeave(false);
      setStatusMessage(
        `Saliste de ${myTeam.name}. Tu historial deportivo y estadísticas personales permanecen intactos.`
      );
      await loadTeamWorkspace();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `teams/${myTeam.id}/members/${uid}`);
    }
  }

  async function handleSwitchMemberRole(member: TeamMember) {
    if (!myTeam || !isTeamAdmin) return;
    const nextRole: TeamSlotRole = member.role === 'titular' ? 'suplente' : 'titular';
    if (nextRole === 'titular' && myTeam.starterCount >= myTeam.starterLimit) {
      setErrorMessage('No quedan plazas de titular libres para realizar el cambio.');
      return;
    }
    if (nextRole === 'suplente' && myTeam.subCount >= myTeam.substituteLimit) {
      setErrorMessage('No quedan plazas de suplente libres para realizar el cambio.');
      return;
    }
    try {
      await updateDoc(doc(db, `teams/${myTeam.id}/members`, member.uid), {
        role: nextRole,
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'teams', myTeam.id), {
        starterCount:
          nextRole === 'titular' ? myTeam.starterCount + 1 : Math.max(0, myTeam.starterCount - 1),
        subCount:
          nextRole === 'suplente' ? myTeam.subCount + 1 : Math.max(0, myTeam.subCount - 1),
        updatedAt: serverTimestamp(),
      });
      setStatusMessage(`${member.username} ahora es ${nextRole}.`);
      await loadTeamWorkspace();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `teams/${myTeam.id}/members/${member.uid}`);
    }
  }

  async function handleRemoveMember(member: TeamMember) {
    if (!myTeam || !isTeamAdmin || member.uid === uid) return;
    try {
      await updateDoc(doc(db, `teams/${myTeam.id}/members`, member.uid), {
        status: 'retirado',
        updatedAt: serverTimestamp(),
      });
      await updateDoc(
        doc(db, 'teams', myTeam.id),
        member.role === 'titular'
          ? { starterCount: Math.max(0, myTeam.starterCount - 1), updatedAt: serverTimestamp() }
          : { subCount: Math.max(0, myTeam.subCount - 1), updatedAt: serverTimestamp() }
      );
      await sendNotification(
        member.uid,
        'retiro_miembro',
        `Baja en ${myTeam.name}`,
        `El administrador retiró tu plaza activa de ${member.role} en ${myTeam.name}. Tu historial personal sigue guardado.`
      );
      setConfirmRemoveMember(null);
      setStatusMessage(`${member.username} fue retirado del equipo y notificado.`);
      await loadTeamWorkspace();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `teams/${myTeam.id}/members/${member.uid}`);
    }
  }

  async function handleLogManualTeamMatch() {
    if (!myTeam || !isTeamAdmin) return;
    const isWin = manualMatchOutcome === 'victoria';
    try {
      await updateDoc(doc(db, 'teams', myTeam.id), {
        totalMatches: myTeam.totalMatches + 1,
        wins: myTeam.wins + (isWin ? 1 : 0),
        losses: myTeam.losses + (isWin ? 0 : 1),
        updatedAt: serverTimestamp(),
      });
      setStatusMessage(
        `Combate manual (${manualMatchOutcome}) registrado en las estadísticas colectivas de ${myTeam.name}.`
      );
      await loadTeamWorkspace();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `teams/${myTeam.id}`);
    }
  }

  async function handleSaveTeamSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!myTeam || !isTeamAdmin) return;
    try {
      await updateDoc(doc(db, 'teams', myTeam.id), {
        description: editDescription.trim().slice(0, 360),
        achievements: newAchievements.trim().slice(0, 300),
        privacyMode: myTeam.privacyMode,
        updatedAt: serverTimestamp(),
      });
      setShowTeamSettings(false);
      setStatusMessage('Configuración del equipo actualizada.');
      await loadTeamWorkspace();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `teams/${myTeam.id}`);
    }
  }

  async function handleTogglePrivacy() {
    if (!myTeam || !isTeamAdmin) return;
    const next = myTeam.privacyMode === 'publico_stats' ? 'solo_equipo' : 'publico_stats';
    try {
      await updateDoc(doc(db, 'teams', myTeam.id), {
        privacyMode: next,
        updatedAt: serverTimestamp(),
      });
      setStatusMessage(
        next === 'publico_stats'
          ? 'Las estadísticas generales del equipo ahora son visibles públicamente.'
          : 'El equipo ahora está en modo privado (solo miembros activos).'
      );
      await loadTeamWorkspace();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `teams/${myTeam.id}`);
    }
  }

  // Voting Handlers
  async function handleStartNewVote(e: React.FormEvent) {
    e.preventDefault();
    if (!myTeam) return;
    const voteId = generateSafeId('vote');
    const initialOptions =
      newVoteKind === 'emblema'
        ? TEAM_EMBLEMS.map((em) => em.key)
        : [myTeam.name];
    try {
      await setDoc(doc(db, `teams/${myTeam.id}/votes`, voteId), {
        teamId: myTeam.id,
        kind: newVoteKind,
        title:
          newVoteTitle.trim().slice(0, 80) ||
          (newVoteKind === 'nombre'
            ? 'Nueva votación del nombre del equipo'
            : 'Votación del emblema oficial'),
        status: 'abierta',
        options: initialOptions,
        createdByUid: uid,
        createdAt: serverTimestamp(),
      });
      setNewVoteTitle('');
      setStatusMessage('Nueva ronda de votación democrática abierta.');
      await loadTeamWorkspace();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `teams/${myTeam.id}/votes/${voteId}`);
    }
  }

  async function handleAddVoteOption(vote: TeamVote) {
    if (!myTeam) return;
    const candidate = (newOptionByVote[vote.id] || '').trim().slice(0, 48);
    if (candidate.length < 2) return;
    if (vote.options.length >= 12) {
      setErrorMessage('Máximo 12 opciones por votación.');
      return;
    }
    if (vote.options.some((o) => o.toLowerCase() === candidate.toLowerCase())) {
      setErrorMessage('Esa opción ya existe en la votación.');
      return;
    }
    try {
      await updateDoc(doc(db, `teams/${myTeam.id}/votes`, vote.id), {
        options: [...vote.options, candidate],
      });
      setNewOptionByVote((prev) => ({ ...prev, [vote.id]: '' }));
      await loadTeamWorkspace();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `teams/${myTeam.id}/votes/${vote.id}`);
    }
  }

  async function handleCastBallot(vote: TeamVote, choice: string) {
    if (!myTeam) return;
    try {
      await setDoc(doc(db, `teams/${myTeam.id}/votes/${vote.id}/ballots`, uid), {
        voterUid: uid,
        choice: choice.slice(0, 48),
        createdAt: serverTimestamp(),
      });
      setStatusMessage(`Tu voto igualitario por "${choice}" quedó registrado.`);
      await loadTeamWorkspace();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `teams/${myTeam.id}/votes/${vote.id}/ballots/${uid}`);
    }
  }

  async function handleCloseVote(vote: TeamVote) {
    if (!myTeam) return;
    const ballots = ballotsByVote[vote.id] || [];
    const tally = new Map<string, number>();
    vote.options.forEach((o) => tally.set(o, 0));
    ballots.forEach((b) => tally.set(b.choice, (tally.get(b.choice) || 0) + 1));

    let winner = vote.options[0];
    let maxVotes = -1;
    tally.forEach((count, opt) => {
      if (count > maxVotes) {
        maxVotes = count;
        winner = opt;
      }
    });

    try {
      await updateDoc(doc(db, `teams/${myTeam.id}/votes`, vote.id), {
        status: 'cerrada',
        winnerOption: winner,
        closedAt: serverTimestamp(),
      });
      if (isTeamAdmin) {
        if (vote.kind === 'nombre') {
          await updateDoc(doc(db, 'teams', myTeam.id), {
            name: winner,
            updatedAt: serverTimestamp(),
          });
        } else if (TEAM_EMBLEMS.some((e) => e.key === winner)) {
          await updateDoc(doc(db, 'teams', myTeam.id), {
            emblemKey: winner as TeamEmblemKey,
            updatedAt: serverTimestamp(),
          });
        }
        setStatusMessage(`Votación cerrada. Opción ganadora aplicada: "${winner}".`);
      } else {
        await sendNotification(
          myTeam.adminUid,
          'votacion_cerrada',
          'Votación cerrada con ganador',
          `La votación "${vote.title}" eligió "${winner}" (${Math.max(0, maxVotes)} votos). Aplícalo como resultado oficial.`
        );
        setStatusMessage(`Votación cerrada. Se notificó al administrador la opción ganadora: "${winner}".`);
      }
      await loadTeamWorkspace();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `teams/${myTeam.id}/votes/${vote.id}`);
    }
  }

  async function handleMarkNotifRead(n: SystemNotification) {
    try {
      await updateDoc(doc(db, 'teamNotifications', n.id), { read: true });
      await loadTeamWorkspace();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `teamNotifications/${n.id}`);
    }
  }

  const subTabs: Array<{ id: TeamSubTab; label: string; icon: typeof Users }> = [
    { id: 'mi_equipo', label: 'Mi equipo', icon: Shield },
    { id: 'crear', label: 'Crear equipo', icon: Plus },
    {
      id: 'invitaciones',
      label: pendingInviteCount > 0 ? `Invitaciones (${pendingInviteCount})` : 'Invitaciones',
      icon: UserPlus,
    },
    { id: 'votaciones', label: 'Votaciones', icon: Vote },
    { id: 'datos_ia', label: 'Datos e IA', icon: Database },
    { id: 'torneos', label: 'Torneos', icon: Trophy },
    {
      id: 'avisos',
      label: unreadNotifCount > 0 ? `Avisos (${unreadNotifCount})` : 'Avisos',
      icon: Bell,
    },
  ];

  const winRate =
    myTeam && myTeam.totalMatches > 0
      ? Math.round((myTeam.wins / myTeam.totalMatches) * 100)
      : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-blue-700 dark:text-blue-400">
            Competición grupal organizada · Sin mensajería privada
          </p>
          <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 mt-0.5">
            BEYLAB X TEAM
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Forma equipos de 4 o 5 titulares (más hasta 3 suplentes), vota democráticamente, entrena con datos autorizados y compite en torneos oficiales o comunitarios.
          </p>
        </div>
        {!profile && (
          <button
            type="button"
            onClick={onNavigateProfile}
            className="px-4 py-2 text-xs font-medium rounded-lg border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200 whitespace-nowrap shrink-0"
          >
            Configura tu perfil primero
          </button>
        )}
      </div>

      {/* Sub-navigation */}
      <nav className="flex gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800 pb-px">
        {subTabs.map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'border-blue-700 text-blue-700 dark:border-blue-400 dark:text-blue-400'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </nav>

      {statusMessage && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-2">
          <span>{statusMessage}</span>
          <button type="button" onClick={() => setStatusMessage(null)} aria-label="Cerrar aviso">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {errorMessage && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-200 flex items-center justify-between gap-2">
          <span>{errorMessage}</span>
          <button type="button" onClick={() => setErrorMessage(null)} aria-label="Cerrar error">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* TAB 1: MI EQUIPO */}
      {subTab === 'mi_equipo' && (
        <div className="space-y-6">
          {!myTeam ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-4">
              <Users className="w-8 h-8 mx-auto text-blue-700 dark:text-blue-400" />
              <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
                Aún no formas parte de un equipo activo
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 max-w-lg mx-auto">
                Crea tu propio equipo con formato de 4 o 5 titulares o acepta una invitación pendiente. Nadie puede incorporarte sin tu consentimiento explícito.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setSubTab('crear')}
                  className="px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
                >
                  Crear equipo
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('invitaciones')}
                  className="px-5 py-2.5 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                >
                  Ver invitaciones ({pendingInviteCount})
                </button>
              </div>
              {loading && (
                <p className="text-xs text-slate-400">Actualizando información de equipos...</p>
              )}
            </div>
          ) : (
            <>
              {/* Team Identity Card */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="flex items-start gap-4">
                    <TeamEmblem emblemKey={myTeam.emblemKey} size="lg" />
                    <div className="space-y-1">
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {myTeam.seasonLabel} · Creado el {formatFirestoreDate(myTeam.createdAt)} ·{' '}
                        {myTeam.privacyMode === 'publico_stats'
                          ? 'Estadísticas públicas'
                          : 'Solo equipo'}
                      </p>
                      <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                        {myTeam.name}
                      </h2>
                      <p className="text-sm text-slate-600 dark:text-slate-300 max-w-2xl">
                        {myTeam.description || 'Equipo competitivo registrado en BEYLAB X.'}
                      </p>
                      {myTeam.achievements && (
                        <p className="text-xs text-blue-700 dark:text-blue-400 pt-1">
                          Logros: {myTeam.achievements}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {isTeamAdmin && (
                      <>
                        <button
                          type="button"
                          onClick={handleTogglePrivacy}
                          className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
                        >
                          Cambiar privacidad
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowTeamSettings((v) => !v)}
                          className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
                        >
                          Editar ficha
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setConfirmLeave(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Salir del equipo
                    </button>
                  </div>
                </div>

                {/* Mandatory Leave Confirmation Inline */}
                {confirmLeave && (
                  <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 space-y-3">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                      <p className="text-sm text-red-900 dark:text-red-100 leading-relaxed">
                        {LEAVE_TEAM_WARNING}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 justify-end">
                      <button
                        type="button"
                        onClick={() => setConfirmLeave(false)}
                        className="px-3.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={handleLeaveTeam}
                        className="px-3.5 py-1.5 text-xs font-medium rounded-lg bg-red-600 hover:bg-red-700 text-white"
                      >
                        Confirmar salida
                      </button>
                    </div>
                  </div>
                )}

                {showTeamSettings && isTeamAdmin && (
                  <form
                    onSubmit={handleSaveTeamSettings}
                    className="pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-2 gap-3"
                  >
                    <label className="text-xs font-medium space-y-1">
                      Descripción
                      <input
                        maxLength={360}
                        value={editDescription}
                        onChange={(e) => setEditDescription(e.target.value)}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </label>
                    <label className="text-xs font-medium space-y-1">
                      Logros y resultados verificados
                      <input
                        maxLength={300}
                        value={newAchievements}
                        onChange={(e) => setNewAchievements(e.target.value)}
                        placeholder="Ej. Semifinalista Copa Comunitaria 2027"
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </label>
                    <div className="md:col-span-2 flex justify-end">
                      <button
                        type="submit"
                        className="px-4 py-1.5 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
                      >
                        Guardar cambios
                      </button>
                    </div>
                  </form>
                )}

                {/* Team KPI Stats Row */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                  <div>
                    <p className="text-xs text-slate-500">Titulares</p>
                    <p className="text-xl font-bold font-mono tabular-nums mt-0.5">
                      {myTeam.starterCount}/{myTeam.starterLimit}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Suplentes</p>
                    <p className="text-xl font-bold font-mono tabular-nums mt-0.5">
                      {myTeam.subCount}/{myTeam.substituteLimit}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Combates</p>
                    <p className="text-xl font-bold font-mono tabular-nums mt-0.5">
                      {myTeam.totalMatches}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">V / D</p>
                    <p className="text-xl font-bold font-mono tabular-nums mt-0.5">
                      {myTeam.wins} / {myTeam.losses}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">% Victoria</p>
                    <p className="text-xl font-bold font-mono tabular-nums mt-0.5">{winRate}%</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Torneos / Títulos</p>
                    <p className="text-xl font-bold font-mono tabular-nums mt-0.5">
                      {myTeam.tournamentsPlayed} / {myTeam.championships}
                    </p>
                  </div>
                </div>
              </div>

              {/* Roster Grid */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      Titulares ({activeStarters.length}/{myTeam.starterLimit}) ·{' '}
                      {Math.max(0, myTeam.starterLimit - myTeam.starterCount)} plaza(s) libre(s)
                    </h3>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 mt-2">
                      {activeStarters.map((m) => (
                        <div key={m.uid} className="py-3 flex items-center justify-between gap-3">
                          <div>
                            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                              {m.username}{' '}
                              {m.isTeamAdmin && (
                                <span className="text-xs font-normal text-blue-700 dark:text-blue-400">
                                  · Administrador
                                </span>
                              )}
                            </p>
                            <p className="text-xs text-slate-500">
                              Titular · Nivel {m.experienceLevel} · Ingresó {formatFirestoreDate(m.joinedAt)}
                            </p>
                          </div>
                          {isTeamAdmin && m.uid !== uid && (
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleSwitchMemberRole(m)}
                                className="px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700"
                              >
                                Pasar a suplente
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmRemoveMember(m)}
                                className="p-1.5 text-slate-400 hover:text-red-600"
                                title="Retirar del equipo"
                              >
                                <UserMinus className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      Suplentes ({activeSubs.length}/{myTeam.substituteLimit}) ·{' '}
                      {Math.max(0, myTeam.substituteLimit - myTeam.subCount)} plaza(s) libre(s)
                    </h3>
                    {activeSubs.length === 0 ? (
                      <p className="text-xs text-slate-500 mt-2">
                        Sin suplentes registrados. Los suplentes no se cuentan como titulares automáticamente.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800 mt-2">
                        {activeSubs.map((m) => (
                          <div key={m.uid} className="py-3 flex items-center justify-between gap-3">
                            <div>
                              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                                {m.username}
                              </p>
                              <p className="text-xs text-slate-500">
                                Suplente · Nivel {m.experienceLevel} · Ingresó {formatFirestoreDate(m.joinedAt)}
                              </p>
                            </div>
                            {isTeamAdmin && m.uid !== uid && (
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleSwitchMemberRole(m)}
                                  className="px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700"
                                >
                                  Pasar a titular
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmRemoveMember(m)}
                                  className="p-1.5 text-slate-400 hover:text-red-600"
                                  title="Retirar del equipo"
                                >
                                  <UserMinus className="w-4 h-4" />
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {confirmRemoveMember && (
                    <div className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <p className="text-xs text-amber-900 dark:text-amber-100">
                        ¿Confirmas retirar a <strong>{confirmRemoveMember.username}</strong> de la plantilla activa? Se le enviará una notificación y su historial personal se conservará.
                      </p>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveMember(null)}
                          className="px-3 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveMember(confirmRemoveMember)}
                          className="px-3 py-1 text-xs rounded bg-red-600 text-white"
                        >
                          Confirmar baja
                        </button>
                      </div>
                    </div>
                  )}

                  {formerMembers.length > 0 && (
                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                      <p className="text-xs font-semibold text-slate-500">
                        Historial de antiguos integrantes ({formerMembers.length})
                      </p>
                      <div className="mt-2 space-y-1">
                        {formerMembers.map((fm) => (
                          <p key={fm.uid} className="text-xs text-slate-500">
                            {fm.username} · {fm.role} · Estado: {fm.status}
                          </p>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Collective Chart & Admin Match Logger */}
                <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      Balance colectivo
                    </h3>
                    <p className="text-xs text-slate-500">
                      Estadísticas independientes del equipo. Los registros manuales se diferencian de torneos oficiales y comunitarios.
                    </p>
                  </div>
                  {myTeam.totalMatches > 0 ? (
                    <div className="h-44">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={[
                            { name: 'Victorias', total: myTeam.wins },
                            { name: 'Derrotas', total: myTeam.losses },
                          ]}
                        >
                          <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                          <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                          <Tooltip />
                          <Bar dataKey="total" fill="#1D4ED8" radius={[6, 6, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 py-8 text-center">
                      Aún no hay combates colectivos registrados para {myTeam.name}.
                    </p>
                  )}

                  {isTeamAdmin && (
                    <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Registrar combate grupal (manual)
                      </p>
                      <div className="flex items-center gap-2">
                        <select
                          value={manualMatchOutcome}
                          onChange={(e) =>
                            setManualMatchOutcome(e.target.value as 'victoria' | 'derrota')
                          }
                          className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          <option value="victoria">Victoria del equipo</option>
                          <option value="derrota">Derrota del equipo</option>
                        </select>
                        <button
                          type="button"
                          onClick={handleLogManualTeamMatch}
                          className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-700 text-white whitespace-nowrap"
                        >
                          Registrar
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 2: CREAR EQUIPO */}
      {subTab === 'crear' && (
        <form
          onSubmit={handleCreateTeam}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5 max-w-3xl"
        >
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Crear nuevo equipo deportivo
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              El nombre inicial iniciará automáticamente una votación democrática donde todos los integrantes tendrán un único voto con igual peso.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="text-xs font-medium space-y-1">
              Nombre provisional del equipo
              <input
                required
                minLength={2}
                maxLength={48}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Ej. Escuadrón Xtreme"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
            <label className="text-xs font-medium space-y-1">
              Temporada
              <input
                maxLength={32}
                value={newSeason}
                onChange={(e) => setNewSeason(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium">Emblema geométrico</p>
            <div className="flex flex-wrap gap-3">
              {TEAM_EMBLEMS.map((em) => (
                <button
                  key={em.key}
                  type="button"
                  onClick={() => setNewEmblem(em.key)}
                  className={`flex flex-col items-center gap-1 p-2 rounded-xl border transition-colors ${
                    newEmblem === em.key
                      ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/30'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <TeamEmblem emblemKey={em.key} size="sm" />
                  <span className="text-xs">{em.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="text-xs font-medium space-y-1">
              Formato de titulares
              <select
                value={newStarterLimit}
                onChange={(e) => setNewStarterLimit(Number(e.target.value) as 4 | 5)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value={4}>4 jugadores titulares</option>
                <option value={5}>5 jugadores titulares</option>
              </select>
            </label>
            <label className="text-xs font-medium space-y-1">
              Suplentes permitidos
              <select
                value={newSubLimit}
                onChange={(e) => setNewSubLimit(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value={0}>0 suplentes</option>
                <option value={1}>1 suplente</option>
                <option value={2}>2 suplentes</option>
                <option value={3}>3 suplentes (máximo)</option>
              </select>
            </label>
            <label className="text-xs font-medium space-y-1">
              Privacidad de estadísticas
              <select
                value={newPrivacy}
                onChange={(e) => setNewPrivacy(e.target.value as 'publico_stats' | 'solo_equipo')}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="publico_stats">Estadísticas públicas</option>
                <option value="solo_equipo">Solo equipo</option>
              </select>
            </label>
          </div>

          <label className="block text-xs font-medium space-y-1">
            Descripción del equipo
            <textarea
              rows={3}
              maxLength={360}
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              placeholder="Objetivos competitivos, estilos de lanzamiento o generaciones que practican..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </label>

          <button
            type="submit"
            disabled={Boolean(myTeam) || !profile}
            className="px-6 py-2.5 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white"
          >
            {myTeam ? 'Ya tienes un equipo activo' : 'Crear equipo e iniciar votación'}
          </button>
        </form>
      )}

      {/* TAB 3: INVITACIONES Y BÚSQUEDA */}
      {subTab === 'invitaciones' && (
        <div className="space-y-6">
          {/* Received Invitations */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Invitaciones recibidas ({receivedInvites.length})
            </h2>
            {receivedInvites.length === 0 ? (
              <p className="text-sm text-slate-500">No tienes invitaciones recibidas por ahora.</p>
            ) : (
              <div className="space-y-3">
                {receivedInvites.map((inv) => (
                  <div
                    key={inv.id}
                    className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col gap-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <TeamEmblem emblemKey={inv.teamEmblemKey} size="sm" />
                        <div className="space-y-0.5">
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {inv.teamName}{' '}
                            <span className="text-xs font-normal text-slate-500">
                              · Plaza de {inv.slotRole} · Estado: {inv.status}
                            </span>
                          </p>
                          <p className="text-xs text-slate-600 dark:text-slate-300">
                            Administrador: {inv.adminUsername} · Plantilla: {inv.compositionSnapshot} · {inv.slotsAvailable} libre(s)
                          </p>
                          <p className="text-xs text-slate-500">{inv.conditions}</p>
                          {inv.statusNote && (
                            <p className="text-xs text-amber-700 dark:text-amber-300">
                              {inv.statusNote}
                            </p>
                          )}
                        </div>
                      </div>
                      {inv.status === 'pendiente' && (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setConfirmAcceptInvite(inv)}
                            className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Aceptar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRejectInvite(inv)}
                            className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
                          >
                            <X className="w-3.5 h-3.5" />
                            Rechazar
                          </button>
                        </div>
                      )}
                    </div>

                    {confirmAcceptInvite?.id === inv.id && (
                      <div className="p-3.5 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 space-y-2.5">
                        <p className="text-xs text-blue-900 dark:text-blue-100 leading-relaxed">
                          {ACCEPT_INVITE_WARNING}
                        </p>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmAcceptInvite(null)}
                            className="px-3 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAcceptInvite(inv)}
                            className="px-3 py-1 text-xs rounded bg-blue-700 text-white"
                          >
                            Confirmar incorporación
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Search & Send Invitations (Team Admin) */}
          {isTeamAdmin && myTeam && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Buscar e invitar jugadores por nombre de usuario
                </h2>
                <p className="text-xs text-slate-500">
                  Plazas libres actuales: {Math.max(0, myTeam.starterLimit - myTeam.starterCount)} titular(es) ·{' '}
                  {Math.max(0, myTeam.substituteLimit - myTeam.subCount)} suplente(s).
                </p>
              </div>
              <form onSubmit={handleSearchPlayers} className="grid grid-cols-1 md:grid-cols-12 gap-3">
                <div className="md:col-span-5 relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Buscar apodo o dejar vacío para listar..."
                    className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as TeamSlotRole)}
                  className="md:col-span-3 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="titular">Invitar como Titular</option>
                  <option value="suplente">Invitar como Suplente</option>
                </select>
                <button
                  type="submit"
                  disabled={searching}
                  className="md:col-span-4 px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
                >
                  {searching ? 'Buscando...' : 'Buscar jugadores'}
                </button>
              </form>

              <input
                maxLength={240}
                value={inviteConditions}
                onChange={(e) => setInviteConditions(e.target.value)}
                placeholder="Condiciones básicas de incorporación..."
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />

              {searchResults.length > 0 && (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {searchResults.map((p) => (
                    <div key={p.uid} className="py-3 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium">{p.username}</p>
                        <p className="text-xs text-slate-500">
                          Nivel {p.experienceLevel} · Gen {p.preferredGeneration}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSendInvite(p)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-700 text-white"
                      >
                        Enviar invitación
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {sentInvites.length > 0 && (
                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                  <p className="text-xs font-semibold text-slate-500">
                    Invitaciones enviadas ({sentInvites.length})
                  </p>
                  {sentInvites.map((si) => (
                    <p key={si.id} className="text-xs text-slate-600 dark:text-slate-300">
                      {si.invitedUsername} · {si.slotRole} · Estado: {si.status}
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: VOTACIONES DEMOCRÁTICAS */}
      {subTab === 'votaciones' && (
        <div className="space-y-6">
          {!myTeam ? (
            <p className="text-sm text-slate-500 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
              Únete o crea un equipo para participar en votaciones democráticas.
            </p>
          ) : (
            <>
              <form
                onSubmit={handleStartNewVote}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3"
              >
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Abrir nueva ronda de votación (1 voto igualitario por integrante)
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                  <select
                    value={newVoteKind}
                    onChange={(e) => setNewVoteKind(e.target.value as 'nombre' | 'emblema')}
                    className="md:col-span-3 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="nombre">Nombre del equipo</option>
                    <option value="emblema">Emblema oficial</option>
                  </select>
                  <input
                    maxLength={80}
                    value={newVoteTitle}
                    onChange={(e) => setNewVoteTitle(e.target.value)}
                    placeholder="Motivo o título de la ronda..."
                    className="md:col-span-6 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <button
                    type="submit"
                    className="md:col-span-3 px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
                  >
                    Iniciar votación
                  </button>
                </div>
              </form>

              <div className="space-y-4">
                {votes.length === 0 ? (
                  <p className="text-sm text-slate-500">No hay votaciones registradas todavía.</p>
                ) : (
                  votes.map((v) => {
                    const ballots = ballotsByVote[v.id] || [];
                    const myBallot = ballots.find((b) => b.voterUid === uid);
                    const totalBallots = ballots.length;
                    return (
                      <div
                        key={v.id}
                        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <p className="text-xs text-slate-500">
                              {v.kind === 'nombre' ? 'Nombre' : 'Emblema'} · Estado: {v.status} ·{' '}
                              {totalBallots} voto(s) emitido(s)
                            </p>
                            <h3 className="text-base font-semibold">{v.title}</h3>
                          </div>
                          {v.status === 'abierta' && (
                            <button
                              type="button"
                              onClick={() => handleCloseVote(v)}
                              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 shrink-0"
                            >
                              Cerrar y aplicar resultado
                            </button>
                          )}
                        </div>

                        <div className="space-y-2.5">
                          {v.options.map((opt) => {
                            const count = ballots.filter((b) => b.choice === opt).length;
                            const pct =
                              totalBallots > 0 ? Math.round((count / totalBallots) * 100) : 0;
                            const votedThis = myBallot?.choice === opt;
                            return (
                              <div key={opt} className="space-y-1">
                                <div className="flex items-center justify-between gap-2 text-xs">
                                  <span className="font-medium flex items-center gap-2">
                                    {v.kind === 'emblema' && (
                                      <TeamEmblem emblemKey={opt} size="sm" />
                                    )}
                                    {opt} {votedThis && '· Tu voto'}
                                    {v.winnerOption === opt && '· Ganadora'}
                                  </span>
                                  <div className="flex items-center gap-3">
                                    <span className="font-mono tabular-nums text-slate-500">
                                      {count} ({pct}%)
                                    </span>
                                    {v.status === 'abierta' && !myBallot && (
                                      <button
                                        type="button"
                                        onClick={() => handleCastBallot(v, opt)}
                                        className="px-2.5 py-1 text-xs rounded bg-blue-700 text-white"
                                      >
                                        Votar
                                      </button>
                                    )}
                                  </div>
                                </div>
                                <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                  <div
                                    className="h-full bg-blue-700 dark:bg-blue-500 transition-all"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {v.status === 'abierta' && v.kind === 'nombre' && (
                          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex gap-2">
                            <input
                              maxLength={48}
                              value={newOptionByVote[v.id] || ''}
                              onChange={(e) =>
                                setNewOptionByVote((prev) => ({
                                  ...prev,
                                  [v.id]: e.target.value,
                                }))
                              }
                              placeholder="Proponer nuevo nombre..."
                              className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                            <button
                              type="button"
                              onClick={() => handleAddVoteOption(v)}
                              className="px-3.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
                            >
                              Añadir opción
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 5: CENTRO DE DATOS E IA GRUPAL */}
      {subTab === 'datos_ia' &&
        (myTeam ? (
          <TeamDataHubAndAI
            uid={uid}
            profile={profile}
            team={myTeam}
            members={members}
            isTeamAdmin={isTeamAdmin}
            sharedItems={sharedItems}
            aiPlans={aiPlans}
            myPrivateCombos={myPrivateCombos}
            onRefresh={loadTeamWorkspace}
          />
        ) : (
          <p className="text-sm text-slate-500 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            Forma o únete a un equipo para acceder al centro de datos compartidos voluntarios y a la IA entrenadora grupal.
          </p>
        ))}

      {/* TAB 6: TORNEOS */}
      {subTab === 'torneos' && (
        <TeamTournamentsPanel
          uid={uid}
          isAdmin={isAdmin}
          myTeam={myTeam}
          allPublicTeams={publicTeams}
          tournaments={tournaments}
          onRefresh={loadTeamWorkspace}
        />
      )}

      {/* TAB 7: AVISOS DEL SISTEMA (UNIDIRECCIONALES, NO CHAT) */}
      {subTab === 'avisos' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Avisos automáticos del sistema
            </h2>
            <p className="text-xs text-slate-500">
              Notificaciones unidireccionales de invitaciones, salidas, bajas y votaciones. BEYLAB X no incluye mensajería privada entre jugadores.
            </p>
          </div>
          {notifications.length === 0 ? (
            <p className="text-sm text-slate-500 py-6">No tienes avisos registrados.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {notifications.map((n) => (
                <div key={n.id} className="py-3 flex items-start justify-between gap-3">
                  <div className="space-y-0.5">
                    <p
                      className={`text-sm font-medium ${
                        n.read
                          ? 'text-slate-500 dark:text-slate-400'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {n.title}{' '}
                      <span className="text-xs font-normal text-slate-400">
                        · {formatFirestoreDate(n.createdAt)}
                      </span>
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300">{n.message}</p>
                  </div>
                  {!n.read && (
                    <button
                      type="button"
                      onClick={() => handleMarkNotifRead(n)}
                      className="px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 shrink-0"
                    >
                      Marcar leído
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
