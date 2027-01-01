'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { authPath, dmPath, guildPath, homePath, messagePath, parseNavigation, safeNavigationReturn, utilityPath, type UtilityPage } from '../lib/navigation';
import type { Socket } from 'socket.io-client';
import { Bell, CircleHelp, LogIn, LogOut, Menu, Settings, X, Plus, Compass } from 'lucide-react';
import { api, ApiError, setDemoMode } from '../lib/api';
import { createSocket } from '../lib/socket';
import { useVoice } from '../lib/useVoice';
import { getFriendshipStatus, getRelationship } from '../lib/relationships';
import type { Attachment, Bootstrap, Channel, Message, User } from '../lib/types';
import ServerRail, { HomeMark } from './ServerRail';
import ConversationSidebar from './ConversationSidebar';
import ChannelSidebar from './ChannelSidebar';
import ChatHeader from './ChatHeader';
import MessageList from './MessageList';
import Composer from './Composer';
import ProfilePanel from './ProfilePanel';
import FriendsView from './FriendsView';
import AuthScreen from './AuthScreen';
import WelcomeScreen from './WelcomeScreen';
import SettingsModal from './SettingsModal';
import ActionDialogs from './ActionDialogs';
import MemberList from './MemberList';
import SearchResults from './SearchResults';
import UtilityViews from './UtilityViews';
import VoiceStage from './VoiceStage';
import VoiceAudio from './VoiceAudio';
import VoiceConnectionDock from './VoiceConnectionDock';
import VoiceLobby from './VoiceLobby';
import { useVoiceRoster } from '../lib/useVoiceRoster';
import { useFriendVoiceActivity } from '../lib/useFriendVoiceActivity';
import CallOverlay, { useCalls } from './CallOverlay';
import ModerationPanel from './ModerationPanel';
import ForumView from './ForumView';
import WorkspacePopover from './WorkspacePopover';
import styles from './Workspace.module.css';

type Mode = 'loading' | 'welcome' | 'account';
type EditDialog = { message: Message; content: string; deleting?: boolean };
type MessageResult = { message: Message };

function label(user?: User) { return user?.displayName || user?.username || 'Direct message'; }
function otherUser(channel: Channel | null, me?: string) {
  return channel?.recipients?.find(u => u._id !== me) || null;
}
function applyPreferences(user: User) {
  const p = user.settings || {};
  const root = document.documentElement;
  root.dataset.theme = String(p.theme || 'dark');
  root.dataset.compact = String(Boolean(p.compact));
  root.dataset.showTimestamps = String(p.showTimestamps !== false);
  root.dataset.reducedMotion = String(Boolean(p.reducedMotion));
  root.style.setProperty('--message-font-size', Number(p.messageFontSize || 15) + 'px');
}
function sound() {
  try {
    const ctx = new AudioContext();
    const oscillator = ctx.createOscillator(), gain = ctx.createGain();
    oscillator.frequency.value = 620; gain.gain.value = .035;
    oscillator.connect(gain); gain.connect(ctx.destination); oscillator.start();
    oscillator.stop(ctx.currentTime + .09);
    oscillator.onended = () => { void ctx.close(); };
  } catch { /* Browser may require a gesture before playing audio. */ }
}

// Next integrates native history with usePathname, preserving the workspace shell.
function visit(path: string, replace = false) {
  if (typeof window === 'undefined') return;
  const current = window.location.pathname + window.location.search + window.location.hash;
  if (current === path) return;
  if (replace) window.history.replaceState(null, '', path);
  else window.history.pushState(null, '', path);
  window.dispatchEvent(new Event('cordspace:navigate'));
}
function safeReturnPath(): string | null {
  if (typeof window === 'undefined') return null;
  return safeNavigationReturn(new URLSearchParams(window.location.search).get('returnTo'));
}
function channelPath(channel: Channel, messageId?: string) {
  return channel.guildId ? guildPath(channel.guildId, channel._id, messageId) : dmPath(channel._id, messageId);
}

export default function Workspace() {
  const nextPathname = usePathname();
  const [pathname, setPathname] = useState<string | null>(null);
  useEffect(() => {
    const sync = () => setPathname(window.location.pathname);
    sync();
    window.addEventListener('popstate', sync);
    window.addEventListener('cordspace:navigate', sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('cordspace:navigate', sync);
    };
  }, []);
  // Read the browser location when Next finishes a navigation as well. A
  // prerendered shell can initially have a different pathname during hydration.
  useEffect(() => { setPathname(window.location.pathname); }, [nextPathname]);
  const appliedPath = useRef('');
  const [focusedMessageId, setFocusedMessageId] = useState<string | null>(null);
  const [hasNewer, setHasNewer] = useState(false);
  const [popover, setPopover] = useState<'pins'|'notifications'|null>(null);
  const [mode, setMode] = useState<Mode>('loading');
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [guildId, setGuildId] = useState<string | null>(null);
  const [channelId, setChannelId] = useState<string | null>(null);
  const [page, setPage] = useState('chat');
  const [messages, setMessages] = useState<Message[]>([]);
  const [messageReload, setMessageReload] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const hasNewerRef = useRef(false);
  hasNewerRef.current = hasNewer;
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [messageError, setMessageError] = useState('');
  const [reply, setReply] = useState<Message | null>(null);
  const [edit, setEdit] = useState<EditDialog | null>(null);
  const [dialog, setDialog] = useState<string | null>(null);
  const [settings, setSettings] = useState(false);
  const [moderation, setModeration] = useState(false);
  const [profile, setProfile] = useState<User | null>(null);
  const [fullProfile, setFullProfile] = useState(false);
  const [socialConfirm, setSocialConfirm] = useState<{ user: User; action: 'remove-friend'|'block' } | null>(null);
  const [members, setMembers] = useState(false);
  const [search, setSearch] = useState('');
  const [accountMenu, setAccountMenu] = useState(false);
  const [addServer, setAddServer] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [notice, setNotice] = useState('');
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connection, setConnection] = useState(false);
  const [typing, setTyping] = useState<string[]>([]);
  const [voiceChannel, setVoiceChannel] = useState<string | null>(null);
  const [voiceStageOpen, setVoiceStageOpen] = useState(false);
  const [videoOnJoin, setVideoOnJoin] = useState(false);
  const [previewMuted, setPreviewMuted] = useState(true);
  const [previewDeafened, setPreviewDeafened] = useState(false);
  const [editChannelId, setEditChannelId] = useState<string | null>(null);
  const activeRef = useRef<string | null>(null);
  const voiceRef = useRef<string | null>(null);
  const bootRef = useRef<Bootstrap | null>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const messageGeneration = useRef(0);
  const refreshGeneration = useRef(0);
  const socialBusy = useRef(false);
  const voice = useVoice({ socket, channelId: voiceChannel, videoOnJoin,
    initialMuted: previewMuted, initialDeafened: previewDeafened });
  const serverVoiceRoster = useVoiceRoster(socket, guildId);
  const friendVoiceActivity = useFriendVoiceActivity(socket);
  const voiceRoster = useMemo(() => {
    const joinedChannel = boot?.channels.find(c => c._id === voiceChannel && c.guildId === guildId && c.type === 'voice');
    if (!voice.connected || !boot || !joinedChannel) return serverVoiceRoster;

    const members = serverVoiceRoster[joinedChannel._id] || [];
    const localMember = {
      socketId: socket?.id || 'local',
      userId: boot.user._id,
      user: boot.user,
      muted: voice.muted,
      deafened: voice.deafened,
      video: voice.video,
      screenSharing: voice.screenSharing,
    };
    const knownPeerIds = new Set(members.map(member => member.userId));
    const missingPeers = voice.peers.flatMap(peer => peer.userId && !knownPeerIds.has(peer.userId) && peer.userId !== boot.user._id
      ? [{ socketId: peer.socketId, userId: peer.userId, user: peer.user, muted: !!peer.muted,
          deafened: !!peer.deafened, video: !!peer.video, screenSharing: !!peer.screenSharing }]
      : []);
    return { ...serverVoiceRoster, [joinedChannel._id]: [
      ...members.filter(member => member.userId !== boot.user._id), ...missingPeers, localMember,
    ] };
  }, [serverVoiceRoster, voice, voiceChannel, boot, guildId, socket?.id]);

  function withVoiceActivity(user: User): User;
  function withVoiceActivity(user: User | undefined): User | undefined;
  function withVoiceActivity(user: User | undefined): User | undefined {
    if (!user) return undefined;
    const activity = friendVoiceActivity[user._id];
    const visible = activity && getFriendshipStatus(boot, user._id) === 'friend'
      && boot?.channels.some(c => c._id === activity.channelId && c.guildId === activity.guildId && c.type === 'voice');
    return { ...user, activity: visible ? activity : null };
  }
  const rosterUsers = useMemo(() => Object.fromEntries(Object.entries(voiceRoster).map(([id, members]) => {
    const users = members.map(m => m.user || { _id: m.userId, username: 'Participant' });
    return [id, [...new Map(users.map(u => [u._id, u])).values()]];
  })), [voiceRoster]);
  const calls = useCalls({
    socket,
    onConnect: ({ channelId: id, video }) => {
      const selected = [...(bootRef.current?.channels || []), ...(bootRef.current?.dms || [])].find(c => c._id === id);
      if (selected) visit(channelPath(selected));
      else { visit(dmPath(id)); void refresh().catch(() => {}); }
      if (voiceChannel && voice.connected) { setPreviewMuted(voice.muted); setPreviewDeafened(voice.deafened); }
      setVideoOnJoin(video); setVoiceChannel(id); setVoiceStageOpen(true);
    },
    onError: message => { setNotice(message); if (noticeTimer.current) clearTimeout(noticeTimer.current); noticeTimer.current = setTimeout(() => setNotice(''), 4500); }
  });
  activeRef.current = channelId;
  voiceRef.current = voiceChannel;
  bootRef.current = boot;
  const guild = boot?.guilds.find(g => g._id === guildId) || null;
  const channel = useMemo(() => [...(boot?.channels || []), ...(boot?.dms || [])].find(c => c._id === channelId) || null, [boot, channelId]);
  const recipient = otherUser(channel, boot?.user._id);
  const title = channel?.type === 'dm' ? label(recipient || undefined) : channel?.name || 'Direct Messages';
  const dialogChannel = boot?.channels.find(c => c._id === editChannelId) || channel;
  const voiceTarget = [...(boot?.channels || []), ...(boot?.dms || [])].find(c => c._id === voiceChannel);
  const voiceName = voiceTarget?.name || label(otherUser(voiceTarget || null, boot?.user._id) || undefined);
  const allUsers = useMemo(() => {
    if (!boot) return [];
    const users = [boot.user, ...boot.dms.flatMap(c => c.recipients || []), ...[...boot.friends, ...boot.incoming, ...boot.outgoing].flatMap(r => r.user ? [r.user] : []),
      ...Object.values(rosterUsers).flat(), ...voice.peers.flatMap(p => p.user ? [p.user] : [])];
    return Array.from(new Map(users.map(u => [u._id, u])).values());
  }, [boot, rosterUsers, voice.peers]);

  const toast = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(''), 4500);
  }, []);
  const refresh = useCallback(async () => {
    const generation = ++refreshGeneration.current;
    const data = await api<Bootstrap>('/bootstrap');
    if (generation !== refreshGeneration.current) return;
    setBoot(data);
    applyPreferences(data.user);
  }, []);
  const initialize = useCallback(async (requireAccount = false) => {
    setDemoMode(false);
    try {
      const data = await api<Bootstrap>('/bootstrap');
      setBoot(data); applyPreferences(data.user); setMode('account');

    } catch (error) {
      if (requireAccount) throw error;
      setBoot(null); setMode('welcome'); setChannelId(null); setGuildId(null);
      if (!(error instanceof ApiError && error.status === 401)) toast('Unable to reach the workspace. You can still open the welcome screen.');
    }
  }, [toast]);
  useEffect(() => { void initialize(); }, [initialize]);
  useEffect(() => {
    const names: Record<string, string> = { friends: 'Friends', shop: 'Shop', quests: 'Quests', nitro: 'Nitro', discover: 'Discover', notifications: 'Notifications' };
    const route = parseNavigation(window.location.pathname);
    document.title = mode !== 'account' && route.kind === 'auth'
      ? (route.mode === 'login' ? 'Sign in | Cordspace' : 'Create account | Cordspace')
      : mode !== 'account' ? 'Cordspace'
      : [page === 'chat' ? title : names[page] || 'Workspace', guild?.name, 'Cordspace'].filter(Boolean).join(' | ');
  }, [mode, pathname, page, title, guild?.name]);

  // Resolve every navigation, including initial deep links and browser history,
  // against the authenticated bootstrap. Never join a voice channel on a URL load.
  useEffect(() => {
    if (mode === 'loading' || !pathname) return;
    const route = parseNavigation(pathname);
    if (mode !== 'account') {
      appliedPath.current = '';
      return;
    }
    const data = bootRef.current;
    if (!data) return;
    const key = pathname;
    if (appliedPath.current === key) return;
    appliedPath.current = key;
    const routeChannel = route.kind === 'dm' || route.kind === 'guild' ? route.channelId : null;
    setVoiceStageOpen(!!routeChannel && routeChannel === voiceRef.current && !('messageId' in route && route.messageId));
    setSearch(''); setPopover(null); setMobileNav(false); setFullProfile(false);
    setDialog(null); setEdit(null); setSocialConfirm(null); setFocusedMessageId(null);
    setSettings(false); setModeration(false); setAddServer(false); setAccountMenu(false);
    if (route.kind === 'root' || route.kind === 'auth') {
      visit(route.kind === 'auth' ? safeReturnPath() || homePath() : homePath(), true);
      return;
    }
    if (route.kind === 'home') {
      setGuildId(null); setChannelId(null); setPage('friends'); setProfile(null); setMembers(false); return;
    }
    if (route.kind === 'utility') {
      setGuildId(null); setChannelId(null); setPage(route.page); setProfile(null); setMembers(false); return;
    }
    if (route.kind === 'dm') {
      const selected = data.dms.find(c => c._id === route.channelId);
      if (!selected) {
        appliedPath.current = ''; setGuildId(null); setChannelId(null); setPage('unavailable'); setProfile(null); setMembers(false); return;
      }
      setGuildId(null); setChannelId(selected._id); setPage('chat');
      setFocusedMessageId(route.messageId || null);
      setProfile(selected.type === 'dm' ? otherUser(selected, data.user._id) : null); setMembers(false); return;
    }
    if (route.kind === 'guild') {
      const selectedGuild = data.guilds.find(g => g._id === route.guildId);
      if (!selectedGuild) {
        appliedPath.current = ''; setGuildId(null); setChannelId(null); setPage('unavailable'); setProfile(null); setMembers(false); return;
      }
      const selected = route.channelId
        ? data.channels.find(c => c._id === route.channelId && c.guildId === selectedGuild._id && c.type !== 'category')
        : data.channels.find(c => c.guildId === selectedGuild._id && c.type === 'text') ||
          data.channels.find(c => c.guildId === selectedGuild._id && (c.type === 'announcement' || c.type === 'forum' || c.type === 'voice'));
      if (!selected && route.channelId) {
        appliedPath.current = ''; setGuildId(selectedGuild._id); setChannelId(null); setPage('unavailable'); setProfile(null); setMembers(false); return;
      }
      if (selected && !route.channelId) { visit(guildPath(selectedGuild._id, selected._id), true); return; }
      setGuildId(selectedGuild._id); setChannelId(selected?._id || null); setPage('chat');
      setFocusedMessageId(route.messageId || null); setProfile(null); setMembers(true); return;
    }
    setGuildId(null); setChannelId(null); setPage('not-found'); setProfile(null); setMembers(false);
  }, [pathname, mode, boot]);

  useEffect(() => {
    if (mode !== 'account') { setSocket(null); setConnection(false); return; }
    const s = createSocket();
    setSocket(s);
    s.on('connect', () => { setConnection(true); void refresh().catch(() => {}); });
    s.on('social:update', () => { setMessageReload(n => n + 1); void refresh().catch(() => {}); });
    s.on('guild:channels-updated', () => { void refresh().catch(() => {}); });
    s.on('disconnect', () => setConnection(false));
    s.on('connect_error', () => setConnection(false));
    const update = (m: Message) => {
      if (m.channelId !== activeRef.current) return;
      setMessages(current => {
        const i = current.findIndex(x => x._id === m._id);
        if (i < 0 && hasNewerRef.current) return current;
        return i < 0 ? [...current, m] : current.map(x => x._id === m._id ? m : x);
      });
    };
    s.on('message:new', (m: Message) => {
      update(m);
    });
    s.on('inbox:message', ({ message: m }: { message: Message; channelId: string }) => {
      update(m);
      setBoot(current => {
        if (!current) return current;
        const dm = current.dms.find(c => c._id === m.channelId);
        if (!dm) return current;
        return { ...current, dms: [dm, ...current.dms.filter(c => c._id !== dm._id)] };
      });
      if (!bootRef.current?.dms.some(c => c._id === m.channelId)) void refresh().catch(() => {});
      const user = bootRef.current?.user;
      if (user && m.authorId !== user._id) {
        if (user.settings?.notificationSounds !== false && document.hidden) sound();
        if (user.settings?.desktopNotifications && document.hidden && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          new Notification(label(m.author), { body: m.content.slice(0, 160), icon: '/favicon.ico' });
        }
      }
    });
    s.on('message:update', (m: Message) => setMessages(current => current.map(old => old._id === m._id ? m : old)));
    s.on('message:delete', ({ messageId, channelId: id }: {messageId: string; channelId: string}) => {
      if (id === activeRef.current) setMessages(current => current.filter(m => m._id !== messageId));
    });
    s.on('message:reaction', (m: Message & { reactionActorId?: string }) => {
      if (m.channelId !== activeRef.current) return;
      setMessages(current => current.map(old => old._id !== m._id ? old : {
        ...m, reactions: m.reactions?.map(r => ({
          ...r, me: m.reactionActorId === bootRef.current?.user._id ? r.me : !!old.reactions?.find(x => x.emoji === r.emoji)?.me
        }))
      }));
    });
    s.on('typing:update', ({ channelId: id, userId }: {channelId: string; userId: string}) => {
      if (id !== activeRef.current || userId === bootRef.current?.user._id) return;
      setTyping(current => Array.from(new Set([...current, userId])));
      if (typingTimer.current) clearTimeout(typingTimer.current);
      typingTimer.current = setTimeout(() => setTyping([]), 3500);
    });
    s.on('presence:update', ({ userId, status }: {userId: string; status: User['status']}) => {
      const updateUser = (u: User) => u._id === userId ? { ...u, status } : u;
      setBoot(current => current && ({ ...current,
        dms: current.dms.map(c => ({ ...c, recipients: c.recipients?.map(updateUser) })),
        friends: current.friends.map(r => ({ ...r, user: r.user && updateUser(r.user) })),
        incoming: current.incoming.map(r => ({ ...r, user: r.user && updateUser(r.user) })),
        outgoing: current.outgoing.map(r => ({ ...r, user: r.user && updateUser(r.user) })),
        blocked: current.blocked.map(r => ({ ...r, user: r.user && updateUser(r.user) })),
      }));
      setProfile(current => current?._id === userId ? { ...current, status } : current);
    });
    s.on('access:revoked', ({ channelId: revoked }: {channelId: string}) => {
      toast('Channel access changed.');
      if (voiceRef.current === revoked) { setVoiceChannel(null); setVoiceStageOpen(false); }
      if (activeRef.current === revoked) visit(homePath(), true);
      void refresh().catch(() => {});
    });
    return () => { s.disconnect(); if (typingTimer.current) clearTimeout(typingTimer.current); };
  }, [mode, refresh, toast]);
  useEffect(() => {
    if (!socialConfirm) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setSocialConfirm(null); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [socialConfirm]);
  useEffect(() => {
    if (mode !== 'account') return;
    let last = 0;
    const sync = () => {
      if (document.visibilityState === 'hidden' || Date.now() - last < 2000) return;
      last = Date.now(); void refresh().catch(() => {});
    };
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', sync);
    return () => { window.removeEventListener('focus', sync); document.removeEventListener('visibilitychange', sync); };
  }, [mode, refresh]);
  useEffect(() => {
    if (!socket || !channelId || page !== 'chat') return;
    socket.emit('channel:join', { channelId });
    const rejoin = () => socket.emit('channel:join', { channelId });
    socket.on('connect', rejoin);
    return () => { socket.off('connect', rejoin); socket.emit('channel:leave', { channelId }); };
  }, [socket, channelId, page]);
  useEffect(() => {
    const generation = ++messageGeneration.current;
    setMessages([]); setHasMore(false); setHasNewer(false); setReply(null); setTyping([]); setMessageError('');
    if (!channelId || channel?.type === 'forum' || mode !== 'account' || page !== 'chat') { setLoadingMessages(false); return; }
    setLoadingMessages(true);
    const query = focusedMessageId ? '?around=' + encodeURIComponent(focusedMessageId) : '';
    api<{messages: Message[]; hasMore: boolean; hasNewer?: boolean}>('/channels/' + channelId + '/messages' + query)
      .then(result => {
        if (generation !== messageGeneration.current) return;
        setMessages(result.messages || []); setHasMore(result.hasMore); setHasNewer(!!result.hasNewer);
        if (!result.hasNewer) void api('/channels/' + channelId + '/read', { method: 'POST' }).catch(() => {});
      })
      .catch(error => { if (generation === messageGeneration.current) setMessageError(error.message || 'Unable to load messages'); })
      .finally(() => { if (generation === messageGeneration.current) setLoadingMessages(false); });
    return () => { messageGeneration.current++; };
  }, [channelId, mode, page, messageReload, focusedMessageId]);

  function selectChannel(id: string, messageId?: string) {
    setPopover(null); setSearch(''); setMobileNav(false);
    const data = bootRef.current;
    const selected = [...(data?.channels || []), ...(data?.dms || [])].find(c => c._id === id);
    if (selected && selected.type !== 'category') { visit(channelPath(selected, messageId)); return; }
    // An inbox notification may refer to a newly created DM that has not
    // reached this tab's bootstrap yet.
    void api<Bootstrap>('/bootstrap').then(next => {
      setBoot(next);
      const target = [...next.channels, ...next.dms].find(c => c._id === id && c.type !== 'category');
      if (target) visit(channelPath(target, messageId));
      else toast('This conversation is unavailable.');
    }).catch(() => toast('Unable to open this conversation.'));
  }
  function selectGuild(id: string | null) {
    setMobileNav(false); setSearch(''); setPopover(null);
    if (!id) { visit(homePath()); return; }
    const first = bootRef.current?.channels.find(c => c.guildId === id && c.type === 'text') ||
      bootRef.current?.channels.find(c => c.guildId === id && ['announcement', 'forum', 'voice'].includes(c.type));
    visit(guildPath(id, first?._id));
  }
  function navigate(next: string) {
    setSearch(''); setMobileNav(false);
    if (next === 'pins' || next === 'notifications') { setPopover(next); return; }
    setPopover(null);
    if (next === 'friends') { visit(homePath()); return; }
    if (['shop', 'quests', 'nitro', 'discover'].includes(next)) visit(utilityPath(next as UtilityPage));
  }
  function openDialog(action: string) {
    if (action === 'moderation') { setModeration(true); return; }
    if (action.startsWith('edit-channel:')) setEditChannelId(action.split(':')[1]);
    else setEditChannelId(null);
    setDialog(action);
  }
  async function dialogDone(result?: { guildId?: string; channelId?: string }) {
    const data = await api<Bootstrap>('/bootstrap');
    setBoot(data); applyPreferences(data.user); setDialog(null);
    if (dialog?.startsWith('edit-channel:')) {
      // Editing a category or another channel should preserve the current view.
      // If the open channel was deleted or became inaccessible, choose a safe view.
      if (channelId && ![...data.channels, ...data.dms].some(c => c._id === channelId)) {
        const next = data.channels.find(c => c.guildId === guildId && ['text', 'announcement', 'forum'].includes(c.type));
        visit(guildId ? guildPath(guildId, next?._id) : homePath(), true);
      }
      return;
    }
    if (result?.channelId) {
      const next = [...data.channels, ...data.dms].find(c => c._id === result.channelId);
      if (next?.type === 'category' && next.guildId) {
        const first = data.channels.find(c => c.guildId === next.guildId && c.type === 'text');
        visit(guildPath(next.guildId, first?._id));
      } else if (next) visit(channelPath(next));
    } else if (result?.guildId) {
      const first = data.channels.find(c => c.guildId === result.guildId && c.type === 'text') ||
        data.channels.find(c => c.guildId === result.guildId && c.type !== 'category');
      visit(guildPath(result.guildId, first?._id));
    } else if (guildId && !data.guilds.some(g => g._id === guildId)) visit(homePath());
  }
  function replaceMessage(m: Message) {
    if (m.channelId !== activeRef.current) return;
    setMessages(current => current.some(x => x._id === m._id) ? current.map(x => x._id === m._id ? m : x) : [...current, m]);
  }
  async function send(content: string, attachments: Attachment[], replyTo?: string) {
    if (!channelId) return;
    const result = await api<MessageResult>('/channels/' + channelId + '/messages', {
      method: 'POST', body: JSON.stringify({ content, attachments, replyTo })
    });
    if (activeRef.current !== channelId) return;
    if (hasNewerRef.current && channel) visit(channelPath(channel), true);
    else replaceMessage(result.message);
    setReply(null);
  }
  async function react(m: Message, emoji: string) {
    try { const r = await api<MessageResult>('/messages/' + m._id + '/reactions', { method: 'POST', body: JSON.stringify({ emoji }) }); replaceMessage(r.message); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to react'); }
  }
  async function pin(m: Message) {
    try { const r = await api<MessageResult>('/messages/' + m._id + '/pin', { method: 'POST' }); replaceMessage(r.message); toast(r.message.pinned ? 'Message pinned' : 'Message unpinned'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to pin'); }
  }
  async function saveEdit() {
    if (!edit) return;
    try {
      if (edit.deleting) {
        await api('/messages/' + edit.message._id, { method: 'DELETE' });
        setMessages(current => current.filter(m => m._id !== edit.message._id));
      } else {
        const result = await api<MessageResult>('/messages/' + edit.message._id, { method: 'PATCH', body: JSON.stringify({ content: edit.content }) });
        replaceMessage(result.message);
      }
      setEdit(null);
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to update message'); }
  }
  async function loadMore() {
    if (!channelId || !messages.length || loadingMessages) return;
    const id = channelId, generation = messageGeneration.current; setLoadingMessages(true);
    try {
      const result = await api<{messages: Message[]; hasMore: boolean}>('/channels/' + id + '/messages?before=' + messages[0]._id);
      if (activeRef.current === id && generation === messageGeneration.current) {
        setMessages(current => [...result.messages.filter(m => !current.some(x => x._id === m._id)), ...current]); setHasMore(result.hasMore);
      }
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to load messages'); }
    finally { if (generation === messageGeneration.current) setLoadingMessages(false); }
  }
  async function startDM(user: User) {
    const status = getFriendshipStatus(bootRef.current, user._id);
    if (status === 'self' || status === 'blocked') { toast('This conversation is unavailable.'); return; }
    const existing = bootRef.current?.dms.find(c => c.type === 'dm' && c.recipientIds?.includes(user._id));
    if (existing) { visit(dmPath(existing._id)); return; }
    const result = await api<{channel: Channel}>('/social/dms', { method: 'POST', body: JSON.stringify({ userIds: [user._id] }) });
    const data = await api<Bootstrap>('/bootstrap'); setBoot(data);
    visit(dmPath(result.channel._id));
  }
  async function socialAction(user: User, action: string, confirmed = false) {
    if (socialBusy.current) return;
    const current = bootRef.current;
    const status = getFriendshipStatus(current, user._id);
    const relationship = getRelationship(current, user._id);
    const allowed: Record<string, boolean> = {
      'add-friend': status === 'none', 'accept-friend': status === 'incoming',
      'reject-friend': status === 'incoming', 'cancel-request': status === 'outgoing',
      'remove-friend': status === 'friend', unblock: status === 'blocked',
      block: status !== 'self' && status !== 'blocked'
    };
    if (!allowed[action]) { void refresh().catch(() => {}); return; }
    if ((action === 'remove-friend' || action === 'block') && !confirmed) {
      setSocialConfirm({ user, action }); return;
    }
    socialBusy.current = true;
    try {
      if (action === 'add-friend') {
        await api('/social/requests', { method: 'POST', body: JSON.stringify({ userId: user._id }) });
      } else if (action === 'block') {
        await api('/social/blocks', { method: 'POST', body: JSON.stringify({ userId: user._id }) });
      } else {
        if (!relationship) throw new Error('Relationship changed. Please try again.');
        const id = '/social/relationships/' + relationship._id;
        if (action === 'remove-friend' || action === 'cancel-request') await api(id, { method: 'DELETE' });
        else await api(id, { method: 'PATCH', body: JSON.stringify({ action: action === 'accept-friend' ? 'accept' : action === 'reject-friend' ? 'reject' : 'unblock' }) });
      }
      setSocialConfirm(null);
      if (action === 'block' || action === 'unblock') setMessageReload(n => n + 1);
      const messages: Record<string, string> = {
        'add-friend': 'Friend request sent', 'accept-friend': 'Friend request accepted',
        'reject-friend': 'Friend request declined', 'cancel-request': 'Friend request canceled',
        'remove-friend': 'Friend removed', block: 'User blocked', unblock: 'User unblocked'
      };
      toast(messages[action]);
      await refresh().catch(() => toast('Updated. Refresh the workspace to see the latest changes.'));
    } catch (e) {
      setSocialConfirm(null);
      toast(e instanceof Error ? e.message : 'Unable to update friendship');
      if (e instanceof ApiError && (e.status === 409 || e.status === 404)) void refresh().catch(() => {});
    } finally { socialBusy.current = false; }
  }
  async function profileAction(action: string) {
    if (!profile) return;
    try {
      if (action === 'message') { await startDM(profile); return; }
      if (action === 'join-voice') { joinVoiceActivity(profile); setFullProfile(false); return; }
      if (action === 'full-profile') { setFullProfile(true); return; }
      if (action === 'mutual-guilds') { toast('Mutual servers are shown on the profile'); return; }
      if (action === 'copy-id') { await navigator.clipboard.writeText(profile._id); toast('User ID copied'); return; }
      await socialAction(profile, action);
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to complete action'); }
  }
  function headerAction(action: string) {
    if (action === 'profile') { setProfile(recipient); setMembers(false); setSearch(''); }
    else if (action === 'members') { setMembers(!members); setProfile(null); setSearch(''); }
    else if (['add-friend', 'accept-friend', 'reject-friend', 'cancel-request', 'remove-friend', 'unblock'].includes(action) && recipient) {
      void socialAction(recipient, action);
    } else if (action === 'pins') navigate('pins');
    else if (action === 'channel-info') toast(channel?.topic || 'No channel topic set');
  }
  function joinVoiceActivity(user: User) {
    const activity = withVoiceActivity(user).activity;
    if (!activity) { toast('That voice activity is no longer available.'); return; }
    const target = bootRef.current?.channels.find(c => c._id === activity.channelId);
    if (!target || target.type !== 'voice') { toast('That voice channel is no longer available.'); void refresh().catch(() => {}); return; }
    visit(channelPath(target));
    call(target._id);
  }
  function call(id: string, video = false) {
    if (voiceChannel === id) { setVoiceStageOpen(true); return; }
    if (!connection) { toast('Realtime connection is unavailable. Check the realtime server.'); return; }
    const target = [...(boot?.channels || []), ...(boot?.dms || [])].find(c => c._id === id);
    if (target?.type === 'dm' || target?.type === 'group') { void calls.ring(id, video); return; }
    if (voiceChannel && voice.connected) { setPreviewMuted(voice.muted); setPreviewDeafened(voice.deafened); }
    setVideoOnJoin(video); setVoiceChannel(id); setVoiceStageOpen(true);
  }
  function leaveVoice() {
    if (voice.connected) { setPreviewMuted(voice.muted); setPreviewDeafened(voice.deafened); }
    voice.leave(); setVoiceChannel(null); setVoiceStageOpen(false);
  }
  function openVoiceStage() {
    if (!voiceChannel) return;
    if (voiceTarget) visit(channelPath(voiceTarget));
    setVoiceStageOpen(true);
  }
  function voiceToggle(kind: string) {
    if (voiceChannel && !voice.connected) { toast('Voice is not connected yet. Open the voice stage to retry.'); return; }
    if (voiceChannel && voice.connected) {
      if (kind === 'mute') voice.toggleMute();
      else voice.toggleDeafen();
    } else if (kind === 'mute') setPreviewMuted(v => !v);
    else setPreviewDeafened(v => !v);
  }
  async function signOut() {
    try { await api('/auth/logout', { method: 'POST' }); }
    catch { toast('Could not sign out. Check the connection and try again.'); return; }
    refreshGeneration.current++;
    setSocket(null); setVoiceChannel(null); setVoiceStageOpen(false); setAccountMenu(false); setDemoMode(false);
    setBoot(null); setChannelId(null); setGuildId(null); setProfile(null); setSettings(false);
    setDialog(null); setModeration(false); setSocialConfirm(null); setMessages([]);
    document.documentElement.dataset.theme = 'dark';
    setMode('welcome'); visit('/', true);
  }
  function openAuth(initial: 'login'|'register', switching = false) {
    const route = parseNavigation(window.location.pathname);
    const returnTo = switching ? safeReturnPath() :
      ['home', 'dm', 'guild', 'utility'].includes(route.kind) ? window.location.pathname : null;
    const query = returnTo ? '?' + new URLSearchParams({ returnTo }).toString() : '';
    visit(authPath(initial) + query);
  }
  function closeAuth() { visit(safeReturnPath() || '/', true); }
  async function authenticated() { await initialize(true); }
  function onSelectSearch(id: string, messageId?: string) { selectChannel(id, messageId); }
  async function copyMessageLink(message: Message) {
    const selected = bootRef.current && [...bootRef.current.channels, ...bootRef.current.dms].find(c => c._id === message.channelId);
    if (!selected) { toast('Conversation unavailable.'); return; }
    const url = window.location.origin + messagePath(selected.guildId, selected._id, message._id);
    try { await navigator.clipboard.writeText(url); toast('Message link copied'); }
    catch { toast('Clipboard access is unavailable.'); }
  }
  async function loadNewer() {
    if (!channelId || !messages.length || loadingMessages || !hasNewer) return;
    const id = channelId, generation = messageGeneration.current;
    setLoadingMessages(true);
    try {
      const result = await api<{ messages: Message[]; hasNewer: boolean }>('/channels/' + id + '/messages?after=' + messages[messages.length - 1]._id);
      if (activeRef.current === id && generation === messageGeneration.current) {
        setMessages(current => [...current, ...result.messages.filter(m => !current.some(x => x._id === m._id))]);
        setHasNewer(result.hasNewer);
      }
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to load newer messages'); }
    finally { setLoadingMessages(false); }
  }

  if (mode === 'loading') return <div className={styles.loading}><HomeMark/><span>Loading workspace…</span></div>;
  if (mode === 'welcome') {
    // Auth is a route-derived view, so a direct load and browser history cannot
    // get stranded on the welcome screen while an effect changes modes.
    const route = parseNavigation(typeof window === 'undefined' ? pathname || '/' : window.location.pathname);
    if (route.kind === 'auth') return <AuthScreen key={route.mode} initialMode={route.mode}
      onSwitchMode={next => openAuth(next, true)} onBack={closeAuth} onAuthenticated={authenticated}/>;
    return <><WelcomeScreen onSignIn={() => openAuth('login')} onRegister={() => openAuth('register')}/>
      {notice && <div className={styles.toast} role="status">{notice}<button aria-label="Dismiss" onClick={() => setNotice('')}><X size={16}/></button></div>}</>;
  }
  if (!boot) return null;
  const muted = voiceChannel ? voice.muted : previewMuted;
  const deafened = voiceChannel ? voice.deafened : previewDeafened;
  const showChat = page === 'chat';
  const showVoiceStage = !!voiceChannel && voiceStageOpen;
  const voiceLobby = showChat && channel?.type === 'voice' && channel._id !== voiceChannel;
  const voiceDock = voiceChannel ? <VoiceConnectionDock channelName={voiceName} connected={voice.connected}
    connecting={voice.connecting} onOpen={openVoiceStage} onLeave={leaveVoice}/> : undefined;
  const pageLabel: Record<string, string> = { shop: 'Shop', quests: 'Quests', nitro: 'Nitro', discover: 'Discover', notifications: 'Notifications' };
  return <div className={styles.app}>
    <div className={styles.titlebar}>
      <button className={styles.mobileButton} aria-label="Toggle navigation" onClick={() => setMobileNav(v => !v)}><Menu size={18}/></button>
      <div className={styles.title}><HomeMark/> <span>{guild?.name || pageLabel[page] || 'Direct Messages'}</span></div>
      <div className={styles.titleActions}>
        <button title="Notifications" aria-label="Notifications" onClick={() => setPopover('notifications')}><Bell size={16}/></button>
        <button title="Workspace menu" aria-label="Workspace menu" onClick={() => setAccountMenu(v => !v)}><CircleHelp size={17}/></button>
        {accountMenu && <div className={styles.accountMenu}>
          <strong>{label(boot.user)}</strong>
          <button onClick={() => { setSettings(true); setAccountMenu(false); }}><Settings size={16}/> User settings</button>
          <button onClick={() => void signOut()}><LogOut size={16}/> Sign out</button>
        </div>}
      </div>
    </div>
    <div className={styles.workspace}>
      <ServerRail guilds={boot.guilds} activeGuildId={guildId} onSelect={selectGuild} onAdd={() => setAddServer(true)} onDiscover={() => navigate('discover')}/>
      <div className={styles.navWrap + (mobileNav ? ' ' + styles.navOpen : '')}>
        {guild
          ? <ChannelSidebar guild={guild} channels={boot.channels} user={boot.user} activeId={channelId} onSelect={selectChannel}
              onVoice={id => call(id)} onSettings={() => setSettings(true)} onManage={openDialog} muted={muted} deafened={deafened}
              onVoiceToggle={voiceToggle} voiceRoster={voiceRoster} voiceChannelId={voiceChannel} voiceDock={voiceDock}
              onVoiceUser={u => { setProfile(u); setFullProfile(true); }}/>
          : <ConversationSidebar user={boot.user} dms={boot.dms.map(dm => ({ ...dm, recipients: dm.recipients?.map(user => withVoiceActivity(user)) }))} activePage={page} activeId={showChat ? channelId : null} onSelect={selectChannel}
              onNavigate={navigate} onNewDM={() => openDialog('new-dm')} onSettings={() => setSettings(true)} onVoiceToggle={voiceToggle}
              muted={muted} deafened={deafened} voiceDock={voiceDock}/>}
      </div>
      <section className={styles.stage}>
      {showChat && channel && !showVoiceStage && !voiceLobby && <ChatHeader channel={channel} title={title} relationship={getFriendshipStatus(boot, channel.type === 'dm' ? recipient?._id : undefined)} currentUserId={boot.user._id} onCall={video => call(channel._id, video)} onAction={headerAction} onSearch={setSearch}/>}
      <div className={styles.stageBody}>
      <main className={styles.main}>
        {voiceChannel && <div className={showVoiceStage ? styles.voiceStageFrame : styles.voiceStageHidden}>
          <VoiceStage key={voiceChannel} voice={voice} currentUser={boot.user} users={allUsers} channelName={voiceName} visible={showVoiceStage}
            onLeave={leaveVoice} onMinimize={() => setVoiceStageOpen(false)}/>
        </div>}
        {!showVoiceStage && (voiceLobby && channel ? <VoiceLobby name={channel.name} users={rosterUsers[channel._id] || []} onJoin={() => call(channel._id)}/>
          : showChat && channel ? <>
          {channel.type === 'forum' ? <ForumView key={channel._id} channel={channel} currentUser={boot.user} socket={socket}
              focusedMessageId={focusedMessageId} onNavigateMessage={id => visit(channelPath(channel, id || undefined))}/> : <div className={styles.chatBody}>
            {loadingMessages && !messages.length ? <div className={styles.empty}>Loading messages…</div>
              : messageError ? <div className={styles.empty} role="alert">{messageError}
                {focusedMessageId && channel && <button onClick={() => visit(channelPath(channel), true)}>Return to latest messages</button>}</div>
              : <MessageList key={channel._id} messages={messages} currentUser={boot.user} onUser={u => { setProfile(u); setMembers(false); setSearch(''); }} onReply={setReply}
                  onEdit={m => setEdit({ message: m, content: m.content })} onDelete={m => setEdit({ message: m, content: m.content, deleting: true })}
                  onReact={(m, e) => void react(m, e)} onPin={m => void pin(m)} onLoadMore={() => void loadMore()} hasMore={hasMore}
                  focusedMessageId={focusedMessageId} hasNewer={hasNewer} onLoadNewer={() => void loadNewer()} onCopyLink={m => void copyMessageLink(m)}/>}
            {typing.length > 0 && <div className={styles.typing}>{typing.map(id => label(allUsers.find(u => u._id === id))).join(', ')} is typing…</div>}
            {channel.type === 'dm' && getFriendshipStatus(boot, recipient?._id) === 'blocked' && recipient
              ? <div className={styles.blockedNotice}>You blocked this user. <button onClick={() => void socialAction(recipient, 'unblock')}>Unblock</button></div>
              : <Composer channel={channel} currentUserId={boot.user._id} reply={reply} onCancelReply={() => setReply(null)} onSend={send}
                onTyping={() => socket?.emit('typing:start', { channelId })}/>}
          </div>}
        </> : page === 'friends' ? <FriendsView friends={boot.friends.map(friend => ({ ...friend, user: withVoiceActivity(friend.user) }))} incoming={boot.incoming} outgoing={boot.outgoing} blocked={boot.blocked}
              onRefresh={refresh} onJoinVoice={joinVoiceActivity}
              onDM={async u => { try { await startDM(u); } catch (e) { toast(e instanceof Error ? e.message : 'Unable to open DM'); } }}/>
          : page === 'unavailable' || page === 'not-found' ? <div className={styles.routeError} role="status">
              <h2>{page === 'not-found' ? 'Page not found' : 'Conversation unavailable'}</h2>
              <p>{page === 'not-found' ? 'This address does not match a Cordspace page.' : 'This conversation may have been removed, or you may not have access.'}</p>
              <button onClick={() => visit(homePath())}>Go to Direct Messages</button>
            </div>
          : page !== 'chat' ? <UtilityViews key={page + (page === 'pins' ? channelId : '')} page={page} channel={channel}
              onClose={() => visit(homePath())} onSelectChannel={selectChannel} onRefresh={refresh}/>
          : <div className={styles.empty}>Select a channel to start chatting.</div>)}

      </main>
      {search ? <SearchResults query={search} onClose={() => setSearch('')} onSelect={onSelectSearch}/>
        : !showVoiceStage && showChat && profile ? <ProfilePanel user={withVoiceActivity(profile)} relationship={getFriendshipStatus(boot, profile._id)} onClose={() => setProfile(null)} onAction={a => void profileAction(a)} mutualGuilds={boot.guilds.filter(g => g.memberIds?.includes(profile._id))}/>
        : !showVoiceStage && showChat && guild && members ? <MemberList guild={guild} onSelect={u => { setProfile(u); setMembers(false); }}/> : null}
      </div>
      </section>
    </div>
    {voiceChannel && <VoiceAudio peers={voice.peers} deafened={voice.deafened}/>}
    <CallOverlay calls={calls} users={allUsers}/>
    {popover && <WorkspacePopover key={popover + (channelId || '')} kind={popover} channel={channel}
      onClose={() => setPopover(null)} onSelect={selectChannel} onRefresh={refresh}/>}
    {moderation && guild && <ModerationPanel guild={guild} onClose={() => setModeration(false)} onRefresh={refresh}/>}
    {settings && <SettingsModal user={boot.user} onClose={() => setSettings(false)}
      accountLabel="Sign out"
      onAccount={() => { setSettings(false); void signOut(); }} onUpdated={async user => {
      setBoot(current => current && ({ ...current, user })); applyPreferences(user);
    }}/>}
    <ActionDialogs action={dialog} guild={guild} channel={dialogChannel} channels={boot.channels} onClose={() => setDialog(null)} onDone={dialogDone}/>
    {addServer && <div className={styles.overlay} onMouseDown={e => { if (e.target === e.currentTarget) setAddServer(false); }}>
      <div className={styles.modal} role="dialog" aria-modal="true" aria-label="Add a server">
        <button className={styles.close} aria-label="Close" onClick={() => setAddServer(false)}><X size={20}/></button>
        <h2>Add a server</h2><p>Choose how to get started.</p>
        {[['create-guild', 'Create my own', Plus], ['join-guild', 'Join a server', LogIn]].map(([action, text, Icon]) => {
          const I = Icon as typeof Plus;
          return <button className={styles.choice} key={String(action)} onClick={() => { setAddServer(false); openDialog(String(action)); }}><I size={20}/>{String(text)}</button>;
        })}
        <button className={styles.choice} onClick={() => { setAddServer(false); navigate('discover'); }}><Compass size={20}/> Discover communities</button>
      </div>
    </div>}
    {socialConfirm && <div className={styles.overlay} onMouseDown={e => { if (e.target === e.currentTarget) setSocialConfirm(null); }}>
      <div className={styles.modal} role="dialog" aria-modal="true" aria-label={socialConfirm.action === 'block' ? 'Block user' : 'Remove friend'}>
        <h2>{socialConfirm.action === 'block' ? 'Block' : 'Remove'} {label(socialConfirm.user)}?</h2>
        <p>{socialConfirm.action === 'block' ? 'They will be blocked and removed from your friends.' : 'This person will be removed from your friends list.'}</p>
        <div className={styles.modalActions}><button autoFocus onClick={() => setSocialConfirm(null)}>Cancel</button>
          <button className={styles.danger} onClick={() => void socialAction(socialConfirm.user, socialConfirm.action, true)}>{socialConfirm.action === 'block' ? 'Block' : 'Remove Friend'}</button></div>
      </div>
    </div>}
    {edit && <div className={styles.overlay}><form className={styles.modal} role="dialog" aria-modal="true" onSubmit={e => { e.preventDefault(); void saveEdit(); }}>
      <h2>{edit.deleting ? 'Delete message' : 'Edit message'}</h2>
      {edit.deleting ? <p>Delete this message? This cannot be undone.</p>
        : <textarea value={edit.content} onChange={e => setEdit({ ...edit, content: e.target.value })} autoFocus/>}
      <div className={styles.modalActions}><button type="button" onClick={() => setEdit(null)}>Cancel</button>
        <button className={edit.deleting ? styles.danger : styles.primary} type="submit">{edit.deleting ? 'Delete' : 'Save'}</button></div>
    </form></div>}
    {fullProfile && profile && <div className={styles.overlay} onMouseDown={e => { if (e.target === e.currentTarget) setFullProfile(false); }}>
      <div className={styles.fullProfile}><ProfilePanel user={withVoiceActivity(profile)} relationship={getFriendshipStatus(boot, profile._id)} onClose={() => setFullProfile(false)} onAction={a => void profileAction(a)} mutualGuilds={boot.guilds.filter(g => g.memberIds?.includes(profile._id))}/>
        {!['self', 'blocked'].includes(getFriendshipStatus(boot, profile._id)) &&
          <button className={styles.primary} onClick={() => void profileAction('message')}>Message</button>}</div>
    </div>}
    {notice && <div className={styles.toast} role="status">{notice}<button aria-label="Dismiss" onClick={() => setNotice('')}><X size={16}/></button></div>}
  </div>;
}
