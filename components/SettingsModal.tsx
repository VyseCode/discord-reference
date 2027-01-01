"use client";

import { useEffect, useRef, useState } from "react";
import { X, UserRound, Paintbrush, Headphones, Shield, Bell, Accessibility, Camera, Eye, EyeOff, Mic, Check, ChevronDown, Volume2 } from "lucide-react";
import { api } from "@/lib/api";
import type { Status, User } from "@/lib/types";
import styles from "./SettingsModal.module.css";

type Props = { user: User; onClose: () => void; onAccount?: () => void; accountLabel?: string; onUpdated: (user: User) => Promise<void> | void };
type Tab = "account" | "appearance" | "voice" | "privacy" | "notifications" | "accessibility";
type Preferences = {
  theme: "dark" | "light" | "system"; compact: boolean; messageFontSize: number;
  allowDirectMessages: boolean; allowFriendRequests: boolean; desktopNotifications: boolean;
  notificationSounds: boolean; showTimestamps: boolean; reducedMotion: boolean; inputDeviceId: string;
  outputDeviceId: string; inputVolume: number; outputVolume: number;
};
const defaults: Preferences = {
  theme: "dark", compact: false, messageFontSize: 15, allowDirectMessages: true,
  allowFriendRequests: true, desktopNotifications: false, notificationSounds: true, showTimestamps: true,
  reducedMotion: false, inputDeviceId: "default", outputDeviceId: "default", inputVolume: 100, outputVolume: 100
};
const sections = [
  { id: "account", label: "My Account", icon: UserRound },
  { id: "appearance", label: "Appearance", icon: Paintbrush },
  { id: "voice", label: "Voice & Video", icon: Headphones },
  { id: "privacy", label: "Privacy & Safety", icon: Shield },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "accessibility", label: "Accessibility", icon: Accessibility },
] as const;
const patch = (path: string, body: unknown) => api<{user: User}>(path, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export default function SettingsModal({ user, onClose, onUpdated, onAccount, accountLabel }: Props) {
  const [tab, setTab] = useState<Tab>("account");
  const [name, setName] = useState(user.displayName || user.username);
  const [bio, setBio] = useState(user.bio || "");
  const [status, setStatus] = useState<Status | "invisible">(user.status === "offline" ? "invisible" : user.status || "online");
  const [customStatus, setCustomStatus] = useState(user.customStatus || "");
  const [avatar, setAvatar] = useState(user.avatar || "");
  const [prefs, setPrefs] = useState<Preferences>({ ...defaults, ...(user.settings || {}) } as Preferences);
  const [savedPrefs, setSavedPrefs] = useState<Preferences>(prefs);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [testing, setTesting] = useState(false);
  const [level, setLevel] = useState(0);
  const streamRef = useRef<MediaStream | null>(null);
  const contextRef = useRef<AudioContext | null>(null);
  const frameRef = useRef(0);
  const testGeneration = useRef(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  function stopTest() {
    testGeneration.current++;
    cancelAnimationFrame(frameRef.current);
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
    if (contextRef.current) { void contextRef.current.close().catch(() => {}); contextRef.current = null; }
    setTesting(false); setLevel(0);
  }
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); closeRef.current(); return; }
      if (e.key !== "Tab" || !dialogRef.current) return;
      const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]):not([hidden]), select:not([disabled]), textarea:not([disabled]), a[href]')).filter(el => el.getClientRects().length > 0);
      if (!items.length) return;
      if (e.shiftKey && (document.activeElement === items[0] || document.activeElement === dialogRef.current)) { e.preventDefault(); items[items.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === items[items.length - 1]) { e.preventDefault(); items[0].focus(); }
    };
    document.addEventListener("keydown", key);
    return () => { testGeneration.current++; document.removeEventListener("keydown", key); previous?.focus(); cancelAnimationFrame(frameRef.current); streamRef.current?.getTracks().forEach(t => t.stop()); if (contextRef.current) void contextRef.current.close().catch(() => {}); };
  }, []);
  useEffect(() => {
    if (tab === "voice") void navigator.mediaDevices?.enumerateDevices().then(setDevices).catch(() => {});
    else stopTest();
  // Stop the microphone when leaving the voice settings.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);
  function update<K extends keyof Preferences>(key: K, value: Preferences[K]) { setPrefs(p => ({ ...p, [key]: value })); setNotice(""); setError(""); }
  function changeTab(t: Tab) { setTab(t); setNotice(""); setError(""); }
  async function run(fn: () => Promise<void>) {
    setBusy(true); setError(""); setNotice("");
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : "Something went wrong. Please try again."); } finally { setBusy(false); }
  }
  async function saveProfile() {
    const result = await patch("/settings/profile", { displayName: name.trim(), bio, status, customStatus, avatar });
    await onUpdated(result.user); setNotice("Profile saved.");
  }
  async function savePrefs() {
    const result = await patch("/settings/preferences", prefs);
    setSavedPrefs(prefs);
    try { localStorage.setItem("discord-voice-settings", JSON.stringify(prefs)); } catch { /* Settings are still saved on the server. */ }
    document.documentElement.dataset.theme = prefs.theme;
    document.documentElement.dataset.compact = String(prefs.compact);
    document.documentElement.dataset.reducedMotion = String(prefs.reducedMotion);
    document.documentElement.style.setProperty("--message-font-size", prefs.messageFontSize + "px");
    await onUpdated(result.user); setNotice("Settings saved.");
  }
  async function uploadAvatar(file?: File) {
    if (!file) return;
    if (!file.type.startsWith("image/")) { setError("Choose an image file."); return; }
    await run(async () => {
      const form = new FormData(); form.append("file", file); form.append("kind", "avatar");
      const result = await api<{url: string}>("/uploads", { method: "POST", body: form });
      setAvatar(result.url); setNotice("Avatar uploaded. Save your profile to apply it.");
    });
  }
  async function startTest() {
    if (testing) { stopTest(); return; }
    await run(async () => {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Microphone access requires HTTPS or localhost.");
      const generation = ++testGeneration.current;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: prefs.inputDeviceId && prefs.inputDeviceId !== "default" ? { deviceId: { exact: prefs.inputDeviceId } } : true });
      if (generation !== testGeneration.current) { stream.getTracks().forEach(track => track.stop()); return; }
      streamRef.current = stream;
      const context = new AudioContext(); contextRef.current = context;
      const analyser = context.createAnalyser(); analyser.fftSize = 256;
      context.createMediaStreamSource(stream).connect(analyser);
      const values = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => { analyser.getByteFrequencyData(values); setLevel(Math.min(100, values.reduce((a,b) => a+b, 0) / values.length * 2)); frameRef.current = requestAnimationFrame(tick); };
      setTesting(true); tick();
      setDevices(await navigator.mediaDevices.enumerateDevices());
    });
  }
  const prefDirty = JSON.stringify(prefs) !== JSON.stringify(savedPrefs);
  const toggle = (label: string, description: string, key: "allowDirectMessages"|"allowFriendRequests"|"desktopNotifications"|"notificationSounds"|"showTimestamps"|"reducedMotion") =>
    <div className={styles.settingRow} key={key}><div><strong>{label}</strong><p>{description}</p></div><button type="button" role="switch" aria-checked={prefs[key]} className={styles.switch} data-on={prefs[key]} onClick={() => update(key, !prefs[key])}><span>{prefs[key] && <Check size={12}/>}</span></button></div>;
  return <div className={styles.overlay} onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div className={styles.dialog} ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="User settings">
      <aside className={styles.nav}>
        <div className={styles.navHeading}>User Settings</div>
        {sections.map(({id,label,icon:Icon}) => <button type="button" key={id} className={tab === id ? styles.active : ""} onClick={() => changeTab(id)}><Icon size={17}/>{label}</button>)}
        {onAccount && <button type="button" onClick={onAccount}><UserRound size={17}/>{accountLabel || 'Account'}</button>}
      </aside>
      <main className={styles.main}>
        <button type="button" className={styles.close} onClick={onClose} aria-label="Close settings"><X size={20}/></button>
        <div className={styles.content}>
          <h1>{sections.find(s => s.id === tab)?.label}</h1>
          {tab === "account" && <>
            <div className={styles.accountCard}>
              <div className={styles.banner}/>
              <div className={styles.accountInner}>
                <div className={styles.avatarRow}>
                  <div className={styles.avatar}>{avatar ? <img src={avatar} alt=""/> : (name || user.username).slice(0,1).toUpperCase()}</div>
                  <button type="button" className={styles.secondary} disabled={busy} onClick={() => fileRef.current?.click()}><Camera size={15}/> Change avatar</button>
                  <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={e => { void uploadAvatar(e.target.files?.[0]); e.target.value = ""; }}/>
                </div>
                <h2>{name || user.username}</h2><p className={styles.muted}>@{user.username}</p>
              </div>
            </div>
            <form onSubmit={e => { e.preventDefault(); void run(saveProfile); }}>
              <label className={styles.field}>Display name<input required maxLength={32} value={name} onChange={e => setName(e.target.value)}/></label>
              <label className={styles.field}>About me<textarea maxLength={190} rows={3} value={bio} onChange={e => setBio(e.target.value)}/></label>
              <label className={styles.field}>Status<select value={status} onChange={e => setStatus(e.target.value as Status | "invisible")}><option value="online">Online</option><option value="idle">Idle</option><option value="dnd">Do Not Disturb</option><option value="invisible">Invisible</option></select></label>
              <label className={styles.field}>Custom status<input maxLength={100} value={customStatus} onChange={e => setCustomStatus(e.target.value)}/></label>
              <button className={styles.primary} disabled={busy} type="submit">Save profile</button>
            </form>
            <div className={styles.divider}/>
            <button type="button" className={styles.disclosure} onClick={() => setPasswordOpen(!passwordOpen)}>Change password <ChevronDown size={16}/></button>
            {passwordOpen && <form onSubmit={e => { e.preventDefault(); void run(async () => {
              await api("/settings/password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ currentPassword: oldPassword, newPassword }) });
              setOldPassword(""); setNewPassword(""); setPasswordOpen(false); setNotice("Password changed.");
            }); }}>
              <label className={styles.field}>Current password<input required type={showPassword ? "text" : "password"} autoComplete="current-password" value={oldPassword} onChange={e => setOldPassword(e.target.value)}/></label>
              <label className={styles.field}>New password<input required minLength={8} type={showPassword ? "text" : "password"} autoComplete="new-password" value={newPassword} onChange={e => setNewPassword(e.target.value)}/></label>
              <button className={styles.link} type="button" onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff size={15}/> : <Eye size={15}/>} {showPassword ? "Hide" : "Show"} passwords</button>
              <button className={styles.primary} disabled={busy}>Update password</button>
            </form>}
          </>}
          {tab === "appearance" && <>
            <h3>Theme</h3><div className={styles.themeChoices}>{(["dark","light","system"] as const).map(t => <button type="button" key={t} data-selected={prefs.theme === t} onClick={() => update("theme", t)}><span className={styles.swatch} data-theme={t}/>{t[0].toUpperCase() + t.slice(1)}</button>)}</div>
            <div className={styles.divider}/><h3>Message display</h3>
            <div className={styles.settingRow}><div><strong>Compact mode</strong><p>Reduce spacing and show smaller message rows.</p></div><button type="button" role="switch" aria-checked={prefs.compact} className={styles.switch} data-on={prefs.compact} onClick={() => update("compact", !prefs.compact)}><span>{prefs.compact && <Check size={12}/>}</span></button></div>
            <label className={styles.field}>Message font size · {prefs.messageFontSize}px<input type="range" min={12} max={22} value={prefs.messageFontSize} onChange={e => update("messageFontSize", +e.target.value)}/></label>
          </>}
          {tab === "voice" && <>
            <h3>Input device</h3><label className={styles.field}>Microphone<select value={prefs.inputDeviceId} onChange={e => update("inputDeviceId", e.target.value)}><option value="default">Default</option>{devices.filter(d => d.kind === "audioinput" && d.deviceId !== "default").map((d,i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || "Microphone " + (i+1)}</option>)}</select></label>
            <label className={styles.field}>Input volume · {prefs.inputVolume}%<input type="range" min={0} max={100} value={prefs.inputVolume} onChange={e => update("inputVolume", +e.target.value)}/></label>
            <button type="button" className={styles.secondary} disabled={busy} onClick={() => void startTest()}><Mic size={15}/>{testing ? "Stop testing" : "Test microphone"}</button>
            {testing && <div className={styles.meter}><span style={{width: level + "%"}}/></div>}
            <div className={styles.divider}/><h3>Output device</h3>
            <label className={styles.field}>Speakers<select value={prefs.outputDeviceId} onChange={e => update("outputDeviceId", e.target.value)}><option value="default">Default</option>{devices.filter(d => d.kind === "audiooutput" && d.deviceId !== "default").map((d,i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || "Speaker " + (i+1)}</option>)}</select></label>
            <label className={styles.field}><span><Volume2 size={15}/> Output volume · {prefs.outputVolume}%</span><input type="range" min={0} max={100} value={prefs.outputVolume} onChange={e => update("outputVolume", +e.target.value)}/></label>
          </>}
          {tab === "privacy" && <>{toggle("Allow direct messages from server members", "Allow members of shared servers to send you direct messages.", "allowDirectMessages")}{toggle("Allow friend requests", "Allow other users to send you friend requests.", "allowFriendRequests")}</>}
          {tab === "notifications" && <>{toggle("Desktop notifications", "Receive browser notifications when supported.", "desktopNotifications")}{toggle("Notification sounds", "Play a sound for new notifications.", "notificationSounds")}
            {prefs.desktopNotifications && typeof Notification !== "undefined" && Notification.permission !== "granted" && <button type="button" className={styles.secondary} onClick={() => void Notification.requestPermission().then(p => { if (p !== "granted") { setError("Browser notifications are blocked."); update("desktopNotifications", false); } })}>Enable browser permission</button>}
          </>}
          {tab === "accessibility" && <>{toggle("Reduced motion", "Minimize interface animations.", "reducedMotion")}{toggle("Show timestamps", "Display the time alongside messages.", "showTimestamps")}</>}
          {tab !== "account" && <div className={styles.saveBar}><button type="button" className={styles.primary} disabled={busy || !prefDirty} onClick={() => void run(savePrefs)}>Save changes</button>{prefDirty && <button type="button" className={styles.secondary} onClick={() => setPrefs(savedPrefs)}>Reset</button>}</div>}
          {error && <p role="alert" className={styles.error}>{error}</p>}{notice && <p role="status" className={styles.notice}>{notice}</p>}
        </div>
      </main>
    </div>
  </div>;
}
