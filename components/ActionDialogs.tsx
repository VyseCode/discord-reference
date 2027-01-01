'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api } from '../lib/api';
import type { Channel, Guild, Role, User } from '../lib/types';
import styles from './ActionDialogs.module.css';

export type DialogResult = { guildId?: string; channelId?: string };
export interface ActionDialogsProps {
  action: string | null;
  guild: Guild | null;
  channel: Channel | null;
  onClose: () => void;
  onDone: (result?: DialogResult) => Promise<void>;
}

const titles: Record<string, string> = {
  'create-guild': 'Create a server',
  'join-guild': 'Join a server',
  'create-channel': 'Create channel',
  'create-voice-channel': 'Create voice channel',
  'edit-channel': 'Edit channel',
  invite: 'Invite people',
  settings: 'Server settings',
  'new-dm': 'Start a conversation',
  leave: 'Leave server',
};

export default function ActionDialogs(props: ActionDialogsProps) {
  if (!props.action) return null;
  const action = props.action.split(':')[0];
  if (!titles[action]) return null;
  return <DialogBody key={props.action + ':' + (props.guild?._id || '') + ':' + (props.channel?._id || '')} {...props} kind={action} />;
}

type CreatableChannelType = 'text' | 'voice' | 'category' | 'announcement' | 'forum';
const channelKinds: { type: CreatableChannelType; label: string; icon: string; description: string }[] = [
  { type: 'text', label: 'Text', icon: '#', description: 'Send messages and share media' },
  { type: 'voice', label: 'Voice', icon: '◖))', description: 'Talk and share video live' },
  { type: 'announcement', label: 'Announcement', icon: '📣', description: 'Share important updates' },
  { type: 'forum', label: 'Forum', icon: '▤', description: 'Organize discussions into posts' },
  { type: 'category', label: 'Category', icon: '▱', description: 'Group related channels' },
];
function DialogBody({ kind, action, guild, channel, onClose, onDone }: ActionDialogsProps & { kind: string }) {
  const [name, setName] = useState(kind === 'settings' ? guild?.name || '' : kind === 'edit-channel' ? channel?.name || '' : '');
  const [topic, setTopic] = useState(kind === 'edit-channel' ? channel?.topic || '' : '');
  const requestedType = action?.split(':')[1];
  const parentId = action?.split(':')[2] || undefined;
  const [channelType, setChannelType] = useState<CreatableChannelType>(() => {
    if (kind === 'create-voice-channel') return 'voice';
    return channelKinds.find(c => c.type === requestedType)?.type || 'text';
  });
  const [code, setCode] = useState('');
  const [invite, setInvite] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState<User[]>([]);
  const [searching, setSearching] = useState(false);
  const [section, setSection] = useState<'overview' | 'roles'>('overview');
  const [roles, setRoles] = useState<Role[]>([]);
  const [roleName, setRoleName] = useState('');
  const [roleColor, setRoleColor] = useState('#99aab5');
  const [selectedRole, setSelectedRole] = useState<Role | null>(null);
  const [rolePermissions, setRolePermissions] = useState<string[]>([]);
  const [roleMembers, setRoleMembers] = useState<User[]>([]);
  const [membersCursor, setMembersCursor] = useState<string | null>(null);
  const [maxAge, setMaxAge] = useState('86400');
  const [maxUses, setMaxUses] = useState('0');
  const [description, setDescription] = useState((guild as (Guild & { description?: string }) | null)?.description || '');
  const [isPublic, setIsPublic] = useState(Boolean((guild as (Guild & { isPublic?: boolean }) | null)?.isPublic));
  const [confirmDelete, setConfirmDelete] = useState(false);
  type Overwrite = { id: string; type: 'role' | 'user'; allow: string[]; deny: string[] };
  const [overwrites, setOverwrites] = useState<Overwrite[]>(() => {
    const existing = (channel as (Channel & { permissionOverwrites?: Overwrite[] }) | null)?.permissionOverwrites;
    return Array.isArray(existing) ? existing : [];
  });
  const [overwriteRole, setOverwriteRole] = useState('');
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const prior = document.activeElement as HTMLElement | null;
    const root = panel.current;
    const first = root?.querySelector<HTMLElement>('input:not([disabled]), select, textarea') || root?.querySelector<HTMLElement>('button:not([disabled])');
    first?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeRef.current();
      if (event.key === 'Tab' && root) {
        const items = Array.from(root.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]'));
        if (!items.length) return;
        if (event.shiftKey && document.activeElement === items[0]) { event.preventDefault(); items[items.length - 1].focus(); }
        else if (!event.shiftKey && document.activeElement === items[items.length - 1]) { event.preventDefault(); items[0].focus(); }
      }
    };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); prior?.focus(); };
  }, []);

  useEffect(() => {
    if (kind !== 'new-dm' || !query.trim()) { setUsers([]); setSearching(false); return; }
    let live = true;
    setSearching(true);
    const timer = setTimeout(() => {
      api<{ users: User[] }>('/social/search?q=' + encodeURIComponent(query.trim()))
        .then(result => { if (live) setUsers(result.users); })
        .catch(err => { if (live) setError(err.message || 'Search failed'); })
        .finally(() => { if (live) setSearching(false); });
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [kind, query]);

  useEffect(() => {
    if (!guild || !((kind === 'settings' && section === 'roles') || kind === 'edit-channel')) return;
    let live = true;
    api<{ roles: Role[] } | Role[]>('/guilds/' + guild._id + '/roles')
      .then(result => { if (live) {
        const list = Array.isArray(result) ? result : result.roles || [];
        setRoles(list);
        if (kind === 'edit-channel' && list.length) setOverwriteRole(list[0]._id);
      } })
      .catch(err => { if (live) setError(err.message || 'Could not load roles'); });
    return () => { live = false; };
  }, [kind, section, guild?._id]);

  async function run(work: () => Promise<void>) {
    setBusy(true); setError('');
    try { await work(); } catch (err) { setError(err instanceof Error ? err.message : 'Something went wrong'); }
    finally { setBusy(false); }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    await run(async () => {
      if (kind === 'create-guild') {
        const result = await api<{ guild: Guild } | Guild>('/guilds', { method: 'POST', body: JSON.stringify({ name: name.trim() }) });
        const created = 'guild' in result ? result.guild : result;
        await onDone({ guildId: created._id });
      } else if (kind === 'join-guild') {
        const cleaned = code.trim().replace(/\/$/, '').split('/').pop() || '';
        const result = await api<{ guild: Guild } | Guild>('/guilds/join', { method: 'POST', body: JSON.stringify({ code: cleaned }) });
        const joined = 'guild' in result ? result.guild : result;
        await onDone({ guildId: joined._id });
      } else if ((kind === 'create-channel' || kind === 'create-voice-channel') && guild) {
        const result = await api<{ channel: Channel } | Channel>('/guilds/' + guild._id + '/channels', { method: 'POST', body: JSON.stringify({ name: name.trim(), type: channelType, topic: topic.trim(), ...(parentId && channelType !== 'category' ? { parentId } : {}) }) });
        const created = 'channel' in result ? result.channel : result;
        await onDone({ channelId: created._id, guildId: guild._id });
      } else if (kind === 'edit-channel' && guild && channel) {
        await api('/guilds/' + guild._id + '/channels/' + channel._id, { method: 'PATCH', body: JSON.stringify({ name: name.trim(), topic: topic.trim(), permissionOverwrites: overwrites }) });
        await onDone({ channelId: channel._id, guildId: guild._id });
      } else if (kind === 'settings' && guild) {
        await api('/guilds/' + guild._id, { method: 'PATCH', body: JSON.stringify({ name: name.trim(), description: description.trim(), isPublic }) });
        await onDone({ guildId: guild._id });
      } else if (kind === 'leave' && guild) {
        await api('/guilds/' + guild._id + '/leave', { method: 'POST' });
        await onDone();
      } else if (kind === 'invite' && guild) {
        const result = await api<{ code?: string; invite?: { code: string } }>('/guilds/' + guild._id + '/invites', { method: 'POST', body: JSON.stringify({ maxAge: Number(maxAge), maxUses: Number(maxUses) }) });
        const next = result.code || result.invite?.code;
        if (!next) throw new Error('Invite code was not returned');
        setInvite(next);
      }
    });
  }

  const permissionGroups = [
    ['General', ['view_channel', 'manage_channels', 'manage_guild', 'manage_roles', 'create_invites', 'administrator']],
    ['Text', ['send_messages', 'read_history', 'add_reactions', 'manage_messages', 'mention_everyone']],
    ['Voice and members', ['connect', 'speak', 'mute_members', 'deafen_members', 'move_members', 'kick_members', 'ban_members', 'moderate_members', 'view_audit_log']]
  ] as const;

  function editRole(role: Role) {
    setSelectedRole(role); setRoleName(role.name); setRoleColor(role.color || '#99aab5');
    setRolePermissions(role.permissions || []); setConfirmDelete(false); setError('');
    setRoleMembers([]); setMembersCursor(null);
    if (guild) api<{members: User[]; nextCursor: string | null}>('/guilds/' + guild._id + '/members?limit=100')
      .then(result => { setRoleMembers(result.members || []); setMembersCursor(result.nextCursor); })
      .catch(err => setError(err.message || 'Could not load members'));
  }

  async function loadMoreMembers() {
    if (!guild || !membersCursor) return;
    await run(async () => {
      const result = await api<{members: User[]; nextCursor: string | null}>('/guilds/' + guild._id + '/members?limit=100&after=' + encodeURIComponent(membersCursor));
      setRoleMembers(previous => [...previous, ...(result.members || [])]); setMembersCursor(result.nextCursor);
    });
  }

  async function saveRole() {
    if (!guild) return;
    await run(async () => {
      const result = await api<Role | {role: Role}>('/guilds/' + guild._id + '/roles' + (selectedRole ? '/' + selectedRole._id : ''), {
        method: selectedRole ? 'PATCH' : 'POST',
        body: JSON.stringify({ name: roleName.trim(), color: roleColor, permissions: rolePermissions })
      });
      const role = 'role' in result ? result.role : result;
      setRoles(previous => selectedRole ? previous.map(r => r._id === role._id ? role : r) : [role, ...previous]);
      setSelectedRole(null); setRoleName(''); setRolePermissions([]); setRoleColor('#99aab5');
    });
  }

  async function deleteRole() {
    if (!guild || !selectedRole) return;
    await run(async () => {
      await api('/guilds/' + guild._id + '/roles/' + selectedRole._id, { method: 'DELETE' });
      setRoles(previous => previous.filter(r => r._id !== selectedRole._id));
      setSelectedRole(null); setRoleName(''); setRolePermissions([]); setConfirmDelete(false);
    });
  }

  async function toggleRoleMember(user: User) {
    if (!guild || !selectedRole) return;
    const assigned = selectedRole.memberIds?.includes(user._id);
    await run(async () => {
      await api('/guilds/' + guild._id + '/roles/' + selectedRole._id + '/members/' + user._id, { method: assigned ? 'DELETE' : 'PUT' });
      const next = { ...selectedRole, memberIds: assigned ? selectedRole.memberIds?.filter(id => id !== user._id) : [...(selectedRole.memberIds || []), user._id] };
      setSelectedRole(next); setRoles(previous => previous.map(r => r._id === next._id ? next : r));
    });
  }

  function updateOverwrite(permission: string, value: string) {
    setOverwrites(previous => {
      const found = previous.find(o => o.type === 'role' && o.id === overwriteRole);
      const target: Overwrite = found ? { ...found, allow: [...found.allow], deny: [...found.deny] } : { id: overwriteRole, type: 'role', allow: [], deny: [] };
      target.allow = target.allow.filter(p => p !== permission);
      target.deny = target.deny.filter(p => p !== permission);
      if (value === 'allow') target.allow.push(permission);
      if (value === 'deny') target.deny.push(permission);
      return [...previous.filter(o => !(o.type === 'role' && o.id === overwriteRole)), target].filter(o => o.allow.length || o.deny.length);
    });
  }

  async function deleteChannel() {
    if (!guild || !channel) return;
    await run(async () => {
      await api('/guilds/' + guild._id + '/channels/' + channel._id, { method: 'DELETE' });
      await onDone({ guildId: guild._id });
    });
  }

  async function startDM(user: User) {
    await run(async () => {
      const result = await api<{ channel: Channel }>('/social/dms', { method: 'POST', body: JSON.stringify({ userIds: [user._id] }) });
      await onDone({ channelId: result.channel._id });
    });
  }

  async function copyInvite() {
    try { await navigator.clipboard.writeText(invite); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { setError('Copy unavailable. Select and copy the code above.'); }
  }

  let body: ReactNode;
  if (kind === 'new-dm') {
    body = <>
      <p>Find a user by their username to start a direct message.</p>
      <label className={styles.field}>Find a user<input value={query} onChange={e => { setQuery(e.target.value); setError(''); }} placeholder="Search usernames" autoComplete="off" /></label>
      <div className={styles.results}>
        {searching && <span className={styles.hint}>Searching…</span>}
        {!searching && query.trim() && !users.length && <span className={styles.hint}>No users found.</span>}
        {users.map(user => <button className={styles.result} type="button" key={user._id} disabled={busy} onClick={() => void startDM(user)}>
          <span className={styles.avatar}>{user.avatar ? <img src={user.avatar} alt="" /> : (user.displayName || user.username).slice(0, 1).toUpperCase()}</span>
          <span><strong>{user.displayName || user.username}</strong><small>{user.username}</small></span>
        </button>)}
      </div>
    </>;
  } else if (kind === 'invite') {
    body = <>
      <p>Share an invite code to let people join {guild?.name || 'this server'}.</p>
      {invite ? <label className={styles.field}>Invite code<div className={styles.copyRow}><input value={invite} readOnly onFocus={e => e.target.select()} /><button type="button" onClick={() => void copyInvite()}>{copied ? 'Copied' : 'Copy'}</button></div></label>
        : <>
          <label className={styles.field}>Expire after<select value={maxAge} onChange={e => setMaxAge(e.target.value)}><option value="3600">1 hour</option><option value="86400">24 hours</option><option value="604800">7 days</option><option value="0">Never</option></select></label>
          <label className={styles.field}>Maximum uses<select value={maxUses} onChange={e => setMaxUses(e.target.value)}><option value="0">No limit</option><option value="1">1 use</option><option value="5">5 uses</option><option value="10">10 uses</option><option value="25">25 uses</option><option value="100">100 uses</option></select></label>
        </>}
    </>;
  } else if (kind === 'leave') {
    body = <p>Are you sure you want to leave <strong>{guild?.name}</strong>? You will need an invite to rejoin.</p>;
  } else if (kind === 'settings' && section === 'roles') {
    body = <>
      <div className={styles.tabs}><button type="button" onClick={() => setSection('overview')}>Overview</button><button type="button" className={styles.selected}>Roles</button></div>
      <div className={styles.roles}>{roles.map(role => <button type="button" key={role._id} className={selectedRole?._id === role._id ? styles.activeChoice : ''} onClick={() => editRole(role)}><i style={{ background: role.color || '#99aab5' }} />{role.name}</button>)}</div>
      {selectedRole && <button type="button" className={styles.newRole} onClick={() => { setSelectedRole(null); setRoleName(''); setRoleColor('#99aab5'); setRolePermissions([]); setConfirmDelete(false); }}>Create a new role</button>}
      <label className={styles.field}>Role name<input value={roleName} maxLength={100} required onChange={e => setRoleName(e.target.value)} placeholder="Role name" /></label>
      <label className={styles.field}>Role color<input type="color" value={roleColor} onChange={e => setRoleColor(e.target.value)} /></label>
      {permissionGroups.map(([group, permissions]) => <fieldset key={group} className={styles.permissions}>
        <legend>{group} permissions</legend>
        {permissions.map(permission => <label key={permission}><span>{permission.replaceAll('_', ' ')}</span><input type="checkbox" checked={rolePermissions.includes(permission)} onChange={e => setRolePermissions(previous => e.target.checked ? [...previous, permission] : previous.filter(p => p !== permission))} /></label>)}
      </fieldset>)}
      {selectedRole && selectedRole.name !== '@everyone' && <>
        <fieldset className={styles.permissions}><legend>Members</legend>
          {roleMembers.map(user => <label key={user._id}><span>{user.displayName || user.username}</span><input type="checkbox" disabled={busy} checked={!!selectedRole.memberIds?.includes(user._id)} onChange={() => void toggleRoleMember(user)} /></label>)}
          {membersCursor && <button type="button" className={styles.newRole} disabled={busy} onClick={() => void loadMoreMembers()}>Load more members</button>}
        </fieldset>
        <button type="button" className={styles.danger} onClick={() => confirmDelete ? void deleteRole() : setConfirmDelete(true)}>{confirmDelete ? 'Confirm delete role' : 'Delete role'}</button>
      </>}
    </>;
  } else {
    body = <>
      {kind === 'create-guild' && <p>Give your new community a name. You can change it later.</p>}
      {kind === 'join-guild' && <p>Enter an invite code or link to join a community.</p>}
      {kind === 'settings' && <div className={styles.tabs}><button type="button" className={styles.selected}>Overview</button><button type="button" onClick={() => setSection('roles')}>Roles</button></div>}
      {kind === 'join-guild' ? <label className={styles.field}>Invite code<input value={code} onChange={e => setCode(e.target.value)} required placeholder="Enter invite code" /></label> : <>
        <label className={styles.field}>{kind === 'create-guild' || kind === 'settings' ? 'Server name' : 'Channel name'}
          <input value={name} onChange={e => setName(e.target.value)} required maxLength={kind === 'create-guild' || kind === 'settings' ? 100 : 80} placeholder={kind === 'create-guild' ? 'My server' : 'Enter a name'} />
        </label>
        {kind === 'settings' && <>
          <label className={styles.field}>Server description <span className={styles.optional}>Optional</span><textarea value={description} maxLength={500} onChange={e => setDescription(e.target.value)} rows={3} placeholder="Describe your community" /></label>
          <label className={styles.publicToggle}><span><strong>Public discovery</strong><small>Allow people to find this server in discovery.</small></span><input type="checkbox" checked={isPublic} onChange={e => setIsPublic(e.target.checked)} /></label>
        </>}
        {(kind === 'create-channel' || kind === 'create-voice-channel') && <fieldset className={styles.choices}><legend>Channel type</legend>
          {channelKinds.filter(c => !parentId || c.type !== 'category').map(({type, label, icon, description}) => <label key={type} className={channelType === type ? styles.activeChoice : ''}>
            <span className={styles.typeIcon}>{icon}</span>
            <span><strong>{label}</strong><small>{description}</small></span>
            <input type="radio" name="channelType" checked={channelType === type} onChange={() => setChannelType(type)} />
          </label>)}
        </fieldset>}
        {(kind === 'create-channel' || kind === 'create-voice-channel' || kind === 'edit-channel') && <label className={styles.field}>Channel topic <span className={styles.optional}>Optional</span><textarea value={topic} maxLength={1024} onChange={e => setTopic(e.target.value)} placeholder="What is this channel for?" rows={3} /></label>}
        {kind === 'edit-channel' && roles.length > 0 && <fieldset className={styles.permissions}>
          <legend>Channel permissions</legend>
          <label className={styles.field}>Role<select value={overwriteRole} onChange={e => setOverwriteRole(e.target.value)}>
            {roles.map(role => <option key={role._id} value={role._id}>{role.name}</option>)}
          </select></label>
          {['view_channel', 'send_messages', 'read_history', 'add_reactions', 'connect', 'speak'].map(permission => {
            const target = overwrites.find(o => o.type === 'role' && o.id === overwriteRole);
            const value = target?.allow.includes(permission) ? 'allow' : target?.deny.includes(permission) ? 'deny' : 'inherit';
            return <label key={permission}><span>{permission.replaceAll('_', ' ')}</span><select className={styles.permissionSelect} value={value} onChange={e => updateOverwrite(permission, e.target.value)}>
              <option value="inherit">Inherit</option><option value="allow">Allow</option><option value="deny">Deny</option>
            </select></label>;
          })}
        </fieldset>}
        {kind === 'edit-channel' && <button type="button" className={styles.deleteChannel} disabled={busy} onClick={() => confirmDelete ? void deleteChannel() : setConfirmDelete(true)}>{confirmDelete ? 'Confirm delete channel' : 'Delete channel'}</button>}
      </>}
    </>;
  }

  const submitLabel = kind === 'create-guild' ? 'Create server' : kind === 'join-guild' ? 'Join server' : (kind === 'create-channel' || kind === 'create-voice-channel') ? 'Create channel' : kind === 'invite' ? invite ? 'Done' : 'Generate invite' : kind === 'leave' ? 'Leave server' : kind === 'settings' && section === 'roles' ? selectedRole ? 'Save role' : 'Create role' : 'Save changes';
  return <div className={styles.backdrop} onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div className={styles.panel} role="dialog" aria-modal="true" aria-labelledby="action-dialog-title" ref={panel}>
      <div className={styles.heading}><h2 id="action-dialog-title">{kind === 'create-channel' && channelType === 'category' ? 'Create category' : titles[kind]}</h2><button type="button" className={styles.close} aria-label="Close dialog" onClick={onClose}>×</button></div>
      <form onSubmit={e => {
        if (kind === 'settings' && section === 'roles') {
          e.preventDefault();
          if (!guild) return;
          void saveRole();
        } else if (kind === 'invite' && invite) { e.preventDefault(); onClose(); }
        else void submit(e);
      }}>
        <div className={styles.body}>{body}{error && <div className={styles.error} role="alert">{error}</div>}</div>
        <div className={styles.footer}>
          <button type="button" className={styles.cancel} onClick={onClose}>Cancel</button>
          {kind !== 'new-dm' && <button type="submit" className={kind === 'leave' ? styles.danger : styles.primary} disabled={busy}>{busy ? 'Working…' : submitLabel}</button>}
        </div>
      </form>
    </div>
  </div>;
}
