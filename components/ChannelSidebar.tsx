'use client';

import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronRight, Hash, HeadphoneOff, Headphones, LogOut, MonitorUp, Megaphone, MessagesSquare, Mic, MicOff, MoreHorizontal, Plus, Settings, Shield, UserPlus, Video, Volume2, X } from 'lucide-react';
import type { Channel, Guild, User } from '../lib/types';
import type { VoiceRoster } from '../lib/voice-roster';
import { guildPath } from '../lib/navigation';
import styles from './ChannelSidebar.module.css';

type SidebarChannel = Omit<Channel, 'type'> & { type: Channel['type'] | 'category' | 'announcement' | 'forum'; parentId?: string | null };

type Props = {
  guild: Guild;
  channels: Channel[];
  user: User;
  activeId: string | null;
  onSelect: (id: string) => void;
  onVoice: (id: string) => void;
  onSettings: () => void;
  onManage: (action: string) => void;
  muted: boolean;
  deafened: boolean;
  onVoiceToggle: (kind: string) => void;
  voiceRoster?: VoiceRoster;
  onVoiceUser?: (user: User) => void;
  voiceChannelId?: string | null;
  voiceDock?: ReactNode;
};

function initials(name: string) {
  return name.split(/[\s_-]+/).filter(Boolean).slice(0, 2).map(part => part[0].toUpperCase()).join('') || '?';
}

export default function ChannelSidebar({ guild, channels, user, activeId, onSelect, onVoice, onSettings, onManage, muted, deafened, onVoiceToggle, voiceRoster, voiceChannelId, voiceDock, onVoiceUser }: Props) {
  const [menu, setMenu] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem('channel-groups:' + user._id + ':' + guild._id) || '{}');
      setCollapsed(stored && typeof stored === 'object' && !Array.isArray(stored) ? stored as Record<string, boolean> : {});
    } catch { setCollapsed({}); }
  }, [guild._id, user._id]);
  function toggleGroup(id: string) {
    setCollapsed(old => {
      const next = { ...old, [id]: !old[id] };
      try { localStorage.setItem('channel-groups:' + user._id + ':' + guild._id, JSON.stringify(next)); } catch {}
      return next;
    });
  }
  const owner = String(guild.ownerId) === String(user._id);
  const permitted = (permission: string) => owner || !!guild.permissions?.some(p => p === 'administrator' || p === permission);
  const canCreate = permitted('manage_channels');
  const canEdit = (channel: Channel) => channel.canManage ?? canCreate;

  useEffect(() => {
    if (!menu) return;
    function close(event: MouseEvent) {
      if (!menuRef.current?.contains(event.target as Node)) setMenu(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') setMenu(false);
    }
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', escape);
    };
  }, [menu]);

  function manage(action: string) {
    setMenu(false);
    onManage(action);
  }

  const list: SidebarChannel[] = channels.filter(channel => String(channel.guildId) === String(guild._id))
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || a.name.localeCompare(b.name));
  const categories = new Set(list.filter(channel => channel.type === 'category').map(channel => String(channel._id)));
  const topLevel = list.filter(channel => !channel.parentId || !categories.has(String(channel.parentId)) || channel.type === 'category');

  function renderChannel(channel: SidebarChannel) {
    const selected = activeId === channel._id;
    const connected = channel.type === 'voice' && voiceChannelId === channel._id;
    const participants = channel.type === 'voice' ? voiceRoster?.[channel._id] || [] : [];
    const icon = channel.type === 'voice' ? <Volume2 size={20} />
      : channel.type === 'announcement' ? <Megaphone size={20} />
      : channel.type === 'forum' ? <MessagesSquare size={20} /> : <Hash size={21} />;
    return <Fragment key={channel._id}>
      <div className={`${styles.channelRow} ${selected ? styles.selected : ''} ${connected ? styles.voiceConnected : ''}`}>
      <Link className={styles.channelButton} href={guildPath(guild._id, channel._id)} prefetch={false}
        onNavigate={event => {
          event.preventDefault();
          onSelect(channel._id);
          if (channel.type === 'voice') onVoice(channel._id);
        }} title={channel.name} aria-current={selected ? 'page' : undefined}>
        {icon}<span>{channel.name}</span>
      </Link>
      {canEdit(channel as Channel) && <button className={styles.channelMore} onClick={() => manage(`edit-channel:${channel._id}`)} title="Edit channel" aria-label={`Edit ${channel.name}`}><MoreHorizontal size={16} /></button>}
      </div>
      {participants.length > 0 && <div className={styles.voiceMembers} role="group" aria-label={`Participants in ${channel.name}`}>
        {Array.from(new Map(participants.map(member => [member.userId, member])).values()).map(member =>
          <button key={member.userId} type="button" className={styles.voiceMember} title={member.user?.displayName || member.user?.username || 'Voice participant'}
            onClick={() => member.user && onVoiceUser?.(member.user)} disabled={!member.user || !onVoiceUser}>
            {member.user?.avatar
              ? <img className={styles.voiceAvatar} src={member.user.avatar} alt="" />
              : <span className={styles.voiceInitials} aria-hidden="true">{initials(member.user?.displayName || member.user?.username || '?')}</span>}
            <span className={styles.voiceMemberName}>{member.user?.displayName || member.user?.username || 'Voice participant'}</span>
            <span className={styles.voiceMemberFlags}>
              {member.muted && <span title="Microphone muted"><MicOff size={13}/></span>}
              {member.deafened && <span title="Deafened"><HeadphoneOff size={13}/></span>}
              {member.video && <span title="Camera on"><Video size={13}/></span>}
              {member.screenSharing && <span title="Sharing screen"><MonitorUp size={13}/></span>}
            </span>
          </button>
        )}
      </div>}
    </Fragment>;
  }

  function renderCategory(category: SidebarChannel) {
    const closed = collapsed[category._id];
    const children = list.filter(channel => String(channel.parentId) === String(category._id) && channel.type !== 'category');
    return <section className={styles.category} key={category._id}>
      <div className={styles.categoryHeading}>
        <button className={styles.categoryToggle} onClick={() => toggleGroup(category._id)}
          aria-expanded={!closed}>
          {closed ? <ChevronRight size={13} /> : <ChevronDown size={13} />} <span>{category.name}</span>
        </button>
        <div className={styles.categoryActions}>
        {canEdit(category as Channel) && <button className={styles.categoryEdit} onClick={() => manage(`edit-channel:${category._id}`)} title="Edit category" aria-label={`Edit ${category.name}`}><MoreHorizontal size={15} /></button>}
        {canEdit(category as Channel) && canCreate && <button className={styles.add} onClick={() => manage(`create-channel:text:${category._id}`)} title={`Create channel in ${category.name}`}
          aria-label={`Create channel in ${category.name}`}><Plus size={17} /></button>}
        </div>
      </div>
      {!closed && children.map(renderChannel)}
    </section>;
  }

  return (
    <aside className={styles.sidebar} aria-label="Server channels">
      <div className={styles.header} ref={menuRef}>
        <button className={styles.guildButton} onClick={() => setMenu(!menu)} aria-expanded={menu} title={guild.name}>
          <span>{guild.name}</span>{menu ? <X size={18} /> : <ChevronDown size={20} />}
        </button>
        {menu && <div className={styles.menu} role="menu">
          {permitted('create_invites') && <button className={styles.invite} role="menuitem" onClick={() => manage('invite')}>Invite People <UserPlus size={16} /></button>}
          <div className={styles.separator} />
          {permitted('manage_guild') && <button role="menuitem" onClick={() => manage('settings')}>Server Settings <Settings size={16} /></button>}
          {(permitted('kick_members') || permitted('ban_members') || permitted('manage_messages')) && <button role="menuitem" onClick={() => manage('moderation')}>Moderation <Shield size={16} /></button>}
          {canCreate && <><button role="menuitem" onClick={() => manage('create-channel:text')}>Create Channel <Plus size={16} /></button>
          <button role="menuitem" onClick={() => manage('create-channel:category')}>Create Category <Plus size={16} /></button></>}
          <div className={styles.separator} />
          {!owner && <button className={styles.danger} role="menuitem" onClick={() => manage('leave')}>Leave Server <LogOut size={16} /></button>}
        </div>}
      </div>
      <div className={styles.channelList}>
        {topLevel.length ? <>
          {(['text', 'voice'] as const).map(kind => {
            const children = topLevel.filter(channel => channel.type !== 'category' && (kind === 'voice' ? channel.type === 'voice' : channel.type !== 'voice'));
            if (!children.length) return null;
            const key = 'legacy-' + kind;
            return <section className={styles.category} key={key}>
              <div className={styles.categoryHeading}><button className={styles.categoryToggle} onClick={() => toggleGroup(key)} aria-expanded={!collapsed[key]}>
                {collapsed[key] ? <ChevronRight size={13} /> : <ChevronDown size={13} />} <span>{kind === 'text' ? 'Text Channels' : 'Voice Channels'}</span>
              </button>
              {canCreate && <button className={styles.add} title={`Create ${kind} channel`} aria-label={`Create ${kind} channel`}
                onClick={() => manage('create-channel:' + kind)}><Plus size={16}/></button>}
              </div>
              {!collapsed[key] && children.map(renderChannel)}
            </section>;
          })}
          {topLevel.filter(channel => channel.type === 'category').map(renderCategory)}
        </> : canCreate ? <button className={styles.emptyCreate} onClick={() => manage('create-channel:text')}><Plus size={16} /> Create a channel</button> : null}
      </div>
      {voiceDock}
      <div className={styles.userPanel}>
        <button className={styles.userInfo} onClick={onSettings} title="User settings">
          <span className={styles.avatar}>
            {user.avatar ? <img src={user.avatar} alt="" /> : <span>{initials(user.displayName || user.username)}</span>}
            <i className={`${styles.status} ${styles[user.status || 'online']}`} />
          </span>
          <span className={styles.userText}><strong>{user.displayName || user.username}</strong><small>{user.customStatus || (user.status === 'dnd' ? 'Do Not Disturb' : user.status || 'Online')}</small></span>
        </button>
        <div className={styles.controls}>
          <button onClick={() => onVoiceToggle('mute')} title={muted ? 'Unmute' : 'Mute'} aria-label={muted ? 'Unmute' : 'Mute'} className={muted ? styles.activeControl : ''}>{muted ? <MicOff size={18} /> : <Mic size={18} />}</button>
          <button onClick={() => onVoiceToggle('deafen')} title={deafened ? 'Undeafen' : 'Deafen'} aria-label={deafened ? 'Undeafen' : 'Deafen'} className={deafened ? styles.activeControl : ''}>{deafened ? <span className={styles.crossed}><Headphones size={18} /></span> : <Headphones size={18} />}</button>
          <button onClick={onSettings} title="User Settings" aria-label="User Settings"><Settings size={18} /></button>
        </div>
      </div>
    </aside>
  );
}
