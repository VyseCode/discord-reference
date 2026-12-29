'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import VoicePanel from './VoicePanel';
import CallOverlay, { useCalls } from './CallOverlay';
import ModerationPanel from './ModerationPanel';
import ForumView from './ForumView';
import styles from './Workspace.module.css';

type Mode = 'loading' | 'welcome' | 'account' | 'auth';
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

export default function Workspace() {
  const [mode, setMode] = useState<Mode>('loading');
  const [authMode, setAuthMode] = useState<'login'|'register'>('login');
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [guildId, setGuildId] = useState<string | null>(null);
  const [channelId, setChannelId] = useState<string | null>(null);
  const [page, setPage] = useState('chat');
  const [messages, setMessages] = useState<Message[]>([]);
  const [messageReload, setMessageReload] = useState(0);
  const [hasMore, setHasMore] = useState(false);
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
  const [videoOnJoin, setVideoOnJoin] = useState(false);
  const [previewMuted, setPreviewMuted] = useState(true);
  const [previewDeafened, setPreviewDeafened] = useState(false);
  const [editChannelId, setEditChannelId] = useState<string | null>(null);
  const activeRef = useRef<string | null>(null);
  const bootRef = useRef<Bootstrap | null>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const messageGeneration = useRef(0);
  const refreshGeneration = useRef(0);
  const socialBusy = useRef(false);
  const voice = useVoice({ socket, channelId: voiceChannel, videoOnJoin });
  const calls = useCalls({
    socket,
    onConnect: ({ channelId: id, video }) => {
      const selected = [...(bootRef.current?.channels || []), ...(bootRef.current?.dms || [])].find(c => c._id === id);
      if (selected) {
        setGuildId(selected.guildId || null); setChannelId(id); setPage('chat');
        setProfile(otherUser(selected, bootRef.current?.user._id)); setMembers(Boolean(selected.guildId));
      }
      setVideoOnJoin(video); setVoiceChannel(id);
    },
    onError: message => { setNotice(message); if (noticeTimer.current) clearTimeout(noticeTimer.current); noticeTimer.current = setTimeout(() => setNotice(''), 4500); }
  });
  activeRef.current = channelId;
  bootRef.current = boot;
  const guild = boot?.guilds.find(g => g._id === guildId) || null;
  const channel = useMemo(() => [...(boot?.channels || []), ...(boot?.dms || [])].find(c => c._id === channelId) || null, [boot, channelId]);
  const recipient = otherUser(channel, boot?.user._id);
  const title = channel?.type === 'dm' ? label(recipient || undefined) : channel?.name || 'Direct Messages';
  const dialogChannel = boot?.channels.find(c => c._id === editChannelId) || channel;
  const voiceName = [...(boot?.channels || []), ...(boot?.dms || [])].find(c => c._id === voiceChannel)?.name;
  const allUsers = useMemo(() => {
    if (!boot) return [];
    const users = [boot.user, ...boot.dms.flatMap(c => c.recipients || []), ...[...boot.friends, ...boot.incoming, ...boot.outgoing].flatMap(r => r.user ? [r.user] : [])];
    return Array.from(new Map(users.map(u => [u._id, u])).values());
  }, [boot]);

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
      const first = data.dms[0];
      setGuildId(null); setChannelId(first?._id || null);
      setPage(first ? 'chat' : 'friends'); setProfile(otherUser(first || null, data.user._id));
    } catch (error) {
      if (requireAccount) throw error;
      setBoot(null); setMode('welcome'); setChannelId(null); setGuildId(null);
      if (!(error instanceof ApiError && error.status === 401)) toast('Unable to reach the workspace. You can still open the welcome screen.');
    }
  }, [toast]);
  useEffect(() => { void initialize(); }, [initialize]);
  useEffect(() => {
    if (mode !== 'account') { setSocket(null); setConnection(false); return; }
    const s = createSocket();
    setSocket(s);
    s.on('connect', () => { setConnection(true); void refresh().catch(() => {}); });
    s.on('social:update', () => { setMessageReload(n => n + 1); void refresh().catch(() => {}); });
    s.on('disconnect', () => setConnection(false));
    s.on('connect_error', () => setConnection(false));
    const update = (m: Message) => {
      if (m.channelId !== activeRef.current) return;
      setMessages(current => {
        const i = current.findIndex(x => x._id === m._id);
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
    s.on('message:update', update);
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
      }));
      setProfile(current => current?._id === userId ? { ...current, status } : current);
    });
    s.on('access:revoked', () => { toast('Channel access changed.'); setChannelId(null); setVoiceChannel(null); void refresh().catch(() => {}); });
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
    setMessages([]); setHasMore(false); setReply(null); setTyping([]); setMessageError('');
    if (!channelId || channel?.type === 'forum' || mode !== 'account' || page !== 'chat') { setLoadingMessages(false); return; }
    setLoadingMessages(true);
    api<{messages: Message[]; hasMore: boolean}>('/channels/' + channelId + '/messages')
      .then(result => {
        if (generation !== messageGeneration.current) return;
        setMessages(result.messages || []); setHasMore(result.hasMore);
        void api('/channels/' + channelId + '/read', { method: 'POST' }).catch(() => {});
      })
      .catch(error => { if (generation === messageGeneration.current) setMessageError(error.message || 'Unable to load messages'); })
      .finally(() => { if (generation === messageGeneration.current) setLoadingMessages(false); });
    return () => { messageGeneration.current++; };
  }, [channelId, mode, page, messageReload]);

  function selectChannel(id: string) {
    const selected = [...(boot?.channels || []), ...(boot?.dms || [])].find(c => c._id === id);
    if (!selected) return;
    setGuildId(selected.guildId || null); setChannelId(id); setPage('chat');
    setProfile(selected.type === 'dm' ? otherUser(selected, boot?.user._id) : null);
    setSearch(''); setMembers(Boolean(selected.guildId)); setMobileNav(false);
  }
  function selectGuild(id: string | null) {
    setGuildId(id); setSearch(''); setMobileNav(false);
    if (!id) {
      const dm = boot?.dms.find(c => c._id === channelId) || boot?.dms[0];
      setChannelId(dm?._id || null); setPage(dm ? 'chat' : 'friends');
      setProfile(otherUser(dm || null, boot?.user._id)); setMembers(false);
    } else {
      const first = boot?.channels.find(c => c.guildId === id && c.type === 'text') ||
        boot?.channels.find(c => c.guildId === id && (c.type === 'announcement' || c.type === 'forum'));
      setChannelId(first?._id || null); setPage('chat'); setProfile(null); setMembers(true);
    }
  }
  function navigate(next: string) {
    setPage(next); setSearch(''); setProfile(null); setMembers(false); setMobileNav(false);
    if (next === 'friends') setGuildId(null);
  }
  function openDialog(action: string) {
    if (action === 'moderation') { setModeration(true); return; }
    if (action.startsWith('edit-channel:')) setEditChannelId(action.split(':')[1]);
    else setEditChannelId(null);
    setDialog(action);
  }
  async function dialogDone(result?: { guildId?: string; channelId?: string }) {
    await refresh();
    setDialog(null);
    const data = await api<Bootstrap>('/bootstrap');
    const nextGuild = result?.guildId;
    if (result?.channelId) {
      const next = [...data.channels, ...data.dms].find(c => c._id === result.channelId);
      const display = next?.type === 'category'
        ? data.channels.find(c => c.guildId === next.guildId && c.type === 'text') ||
          data.channels.find(c => c.guildId === next.guildId && (c.type === 'announcement' || c.type === 'forum'))
        : next;
      setGuildId(next?.guildId || null); setChannelId(display?._id || null); setPage('chat');
      setProfile(display?.type === 'dm' ? otherUser(display, data.user._id) : null);
      setMembers(Boolean(next?.guildId));
    } else if (nextGuild) {
      setGuildId(nextGuild); setChannelId(data.channels.find(c => c.guildId === nextGuild && c.type === 'text')?._id || null);
      setPage('chat'); setProfile(null); setMembers(true);
    } else if (guildId && !data.guilds.some(g => g._id === guildId)) {
      setGuildId(null); setChannelId(data.dms[0]?._id || null); setPage(data.dms[0] ? 'chat' : 'friends');
      setProfile(otherUser(data.dms[0] || null, data.user._id)); setMembers(false);
    }
  }
  function replaceMessage(m: Message) {
    setMessages(current => current.some(x => x._id === m._id) ? current.map(x => x._id === m._id ? m : x) : [...current, m]);
  }
  async function send(content: string, attachments: Attachment[], replyTo?: string) {
    if (!channelId) return;
    const result = await api<MessageResult>('/channels/' + channelId + '/messages', {
      method: 'POST', body: JSON.stringify({ content, attachments, replyTo })
    });
    replaceMessage(result.message); setReply(null);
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
    const id = channelId; setLoadingMessages(true);
    try {
      const result = await api<{messages: Message[]; hasMore: boolean}>('/channels/' + id + '/messages?before=' + messages[0]._id);
      if (activeRef.current === id) { setMessages(current => [...result.messages, ...current]); setHasMore(result.hasMore); }
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to load messages'); }
    finally { setLoadingMessages(false); }
  }
  async function startDM(user: User) {
    if (getFriendshipStatus(bootRef.current, user._id) === 'self' || getFriendshipStatus(bootRef.current, user._id) === 'blocked') {
      toast('This conversation is unavailable.'); return;
    }
    const existing = bootRef.current?.dms.find(c => c.type === 'dm' && c.recipientIds?.includes(user._id));
    if (existing) {
      setGuildId(null); setChannelId(existing._id); setPage('chat'); setProfile(user);
      setMembers(false); setFullProfile(false); setMobileNav(false); return;
    }
    const result = await api<{channel: Channel}>('/social/dms', { method: 'POST', body: JSON.stringify({ userIds: [user._id] }) });
    const data = await api<Bootstrap>('/bootstrap'); setBoot(data);
    setGuildId(null); setChannelId(result.channel._id); setPage('chat'); setProfile(user); setMembers(false); setFullProfile(false); setMobileNav(false);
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
  function call(id: string, video = false) {
    if (!connection) { toast('Realtime connection is unavailable. Check the realtime server.'); return; }
    const target = [...(boot?.channels || []), ...(boot?.dms || [])].find(c => c._id === id);
    if (target?.type === 'dm' || target?.type === 'group') { void calls.ring(id, video); return; }
    setVideoOnJoin(video); setVoiceChannel(id);
  }
  function voiceToggle(kind: string) {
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
    setSocket(null); setVoiceChannel(null); setAccountMenu(false); setDemoMode(false);
    setBoot(null); setChannelId(null); setGuildId(null); setProfile(null); setSettings(false);
    setDialog(null); setModeration(false); setSocialConfirm(null); setMessages([]);
    document.documentElement.dataset.theme = 'dark';
    setMode('welcome');
  }
  function openAuth(initial: 'login'|'register') {
    setAuthMode(initial); setDemoMode(false); setMode('auth');
  }
  async function authenticated() { await initialize(true); }
  function onSelectSearch(id: string, messageId?: string) {
    selectChannel(id);
    if (messageId) setTimeout(() => document.getElementById('message-' + messageId)?.scrollIntoView({ block: 'center' }), 500);
  }

  if (mode === 'loading') return <div className={styles.loading}><HomeMark/><span>Loading workspace…</span></div>;
  if (mode === 'welcome') return <><WelcomeScreen onSignIn={() => openAuth('login')} onRegister={() => openAuth('register')}/>
    {notice && <div className={styles.toast} role="status">{notice}<button aria-label="Dismiss" onClick={() => setNotice('')}><X size={16}/></button></div>}</>;
  if (mode === 'auth') return <AuthScreen initialMode={authMode} onBack={() => setMode('welcome')} onAuthenticated={authenticated}/>;
  if (!boot) return null;
  const muted = voiceChannel ? voice.muted : previewMuted;
  const deafened = voiceChannel ? voice.deafened : previewDeafened;
  const showChat = page === 'chat';
  return <div className={styles.app}>
    <div className={styles.titlebar}>
      <button className={styles.mobileButton} aria-label="Toggle navigation" onClick={() => setMobileNav(v => !v)}><Menu size={18}/></button>
      <div className={styles.title}><HomeMark/> <span>{guild?.name || 'Direct Messages'}</span></div>
      <div className={styles.titleActions}>
        <button title="Notifications" aria-label="Notifications" onClick={() => navigate('notifications')}><Bell size={16}/></button>
        <button title="Workspace menu" aria-label="Workspace menu" onClick={() => setAccountMenu(v => !v)}><CircleHelp size={17}/></button>
        {accountMenu && <div className={styles.accountMenu}>
          <strong>{label(boot.user)}</strong>
          <button onClick={() => { setSettings(true); setAccountMenu(false); }}><Settings size={16}/> User settings</button>
          <button onClick={() => void signOut()}><LogOut size={16}/> Sign out</button>
        </div>}
      </div>
    </div>
    <div className={styles.workspace}>
      <ServerRail guilds={boot.guilds} activeGuildId={guildId} onSelect={selectGuild} onAdd={() => setAddServer(true)} onDiscover={() => { setGuildId(null); navigate('discover'); }}/>
      <div className={styles.navWrap + (mobileNav ? ' ' + styles.navOpen : '')}>
        {guild
          ? <ChannelSidebar guild={guild} channels={boot.channels} user={boot.user} activeId={channelId} onSelect={selectChannel}
              onVoice={id => call(id)} onSettings={() => setSettings(true)} onManage={openDialog} muted={muted} deafened={deafened} onVoiceToggle={voiceToggle}/>
          : <ConversationSidebar user={boot.user} dms={boot.dms} activeId={showChat ? channelId : null} onSelect={selectChannel}
              onNavigate={navigate} onNewDM={() => openDialog('new-dm')} onSettings={() => setSettings(true)} onVoiceToggle={voiceToggle} muted={muted} deafened={deafened}/>}
      </div>
      <section className={styles.stage}>
      {showChat && channel && <ChatHeader channel={channel} title={title} relationship={getFriendshipStatus(boot, channel.type === 'dm' ? recipient?._id : undefined)} currentUserId={boot.user._id} onCall={video => call(channel._id, video)} onAction={headerAction} onSearch={setSearch}/>}
      <div className={styles.stageBody}>
      <main className={styles.main}>
        {showChat && channel ? <>
          {channel.type === 'forum' ? <ForumView key={channel._id} channel={channel} currentUser={boot.user} socket={socket}/> : <div className={styles.chatBody}>
            {loadingMessages && !messages.length ? <div className={styles.empty}>Loading messages…</div>
              : messageError ? <div className={styles.empty} role="alert">{messageError}</div>
              : <MessageList key={channel._id} messages={messages} currentUser={boot.user} onUser={u => { setProfile(u); setMembers(false); setSearch(''); }} onReply={setReply}
                  onEdit={m => setEdit({ message: m, content: m.content })} onDelete={m => setEdit({ message: m, content: m.content, deleting: true })}
                  onReact={(m, e) => void react(m, e)} onPin={m => void pin(m)} onLoadMore={() => void loadMore()} hasMore={hasMore}/>}
            {typing.length > 0 && <div className={styles.typing}>{typing.map(id => label(allUsers.find(u => u._id === id))).join(', ')} is typing…</div>}
            {channel.type === 'dm' && getFriendshipStatus(boot, recipient?._id) === 'blocked' && recipient
              ? <div className={styles.blockedNotice}>You blocked this user. <button onClick={() => void socialAction(recipient, 'unblock')}>Unblock</button></div>
              : <Composer channel={channel} currentUserId={boot.user._id} reply={reply} onCancelReply={() => setReply(null)} onSend={send}
                onTyping={() => socket?.emit('typing:start', { channelId })}/>}
          </div>}
        </> : page === 'friends' ? <FriendsView friends={boot.friends} incoming={boot.incoming} outgoing={boot.outgoing} blocked={boot.blocked}
              onRefresh={refresh} onDM={async u => { try { await startDM(u); } catch (e) { toast(e instanceof Error ? e.message : 'Unable to open DM'); } }}/>
          : page !== 'chat' ? <UtilityViews key={page + (page === 'pins' ? channelId : '')} page={page} channel={channel}
              onClose={() => selectGuild(guildId)} onSelectChannel={selectChannel} onRefresh={refresh}/>
          : <div className={styles.empty}>Select a channel to start chatting.</div>}
        {voiceChannel && <div className={styles.voiceDock}><VoicePanel voice={voice} currentUser={boot.user} users={allUsers} channelName={voiceName}
          onLeave={() => { voice.leave(); setVoiceChannel(null); }}/></div>}
      </main>
      {search ? <SearchResults query={search} onClose={() => setSearch('')} onSelect={onSelectSearch}/>
        : showChat && profile ? <ProfilePanel user={profile} relationship={getFriendshipStatus(boot, profile._id)} onClose={() => setProfile(null)} onAction={a => void profileAction(a)} mutualGuilds={boot.guilds.filter(g => g.memberIds?.includes(profile._id))}/>
        : showChat && guild && members ? <MemberList guild={guild} onSelect={u => { setProfile(u); setMembers(false); }}/> : null}
      </div>
      </section>
    </div>
    <CallOverlay calls={calls} users={allUsers}/>
    {moderation && guild && <ModerationPanel guild={guild} onClose={() => setModeration(false)} onRefresh={refresh}/>}
    {settings && <SettingsModal user={boot.user} onClose={() => setSettings(false)}
      accountLabel="Sign out"
      onAccount={() => { setSettings(false); void signOut(); }} onUpdated={async user => {
      setBoot(current => current && ({ ...current, user })); applyPreferences(user);
    }}/>}
    <ActionDialogs action={dialog} guild={guild} channel={dialogChannel} onClose={() => setDialog(null)} onDone={dialogDone}/>
    {addServer && <div className={styles.overlay} onMouseDown={e => { if (e.target === e.currentTarget) setAddServer(false); }}>
      <div className={styles.modal} role="dialog" aria-modal="true" aria-label="Add a server">
        <button className={styles.close} aria-label="Close" onClick={() => setAddServer(false)}><X size={20}/></button>
        <h2>Add a server</h2><p>Choose how to get started.</p>
        {[['create-guild', 'Create my own', Plus], ['join-guild', 'Join a server', LogIn]].map(([action, text, Icon]) => {
          const I = Icon as typeof Plus;
          return <button className={styles.choice} key={String(action)} onClick={() => { setAddServer(false); openDialog(String(action)); }}><I size={20}/>{String(text)}</button>;
        })}
        <button className={styles.choice} onClick={() => { setAddServer(false); setGuildId(null); navigate('discover'); }}><Compass size={20}/> Discover communities</button>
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
      <div className={styles.fullProfile}><ProfilePanel user={profile} relationship={getFriendshipStatus(boot, profile._id)} onClose={() => setFullProfile(false)} onAction={a => void profileAction(a)} mutualGuilds={boot.guilds.filter(g => g.memberIds?.includes(profile._id))}/>
        {!['self', 'blocked'].includes(getFriendshipStatus(boot, profile._id)) &&
          <button className={styles.primary} onClick={() => void profileAction('message')}>Message</button>}</div>
    </div>}
    {notice && <div className={styles.toast} role="status">{notice}<button aria-label="Dismiss" onClick={() => setNotice('')}><X size={16}/></button></div>}
  </div>;
}
