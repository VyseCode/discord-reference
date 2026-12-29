'use client';

import { useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, Eye, EyeOff } from 'lucide-react';
import { api } from '../lib/api';
import type { User } from '../lib/types';
import styles from './AuthScreen.module.css';

type Props = {
  onAuthenticated: (user: User) => Promise<void> | void;
  initialMode?: 'login' | 'register';
  onBack?: () => void;
  onSwitchMode?: (mode: 'login'|'register') => void;
};

function BrandMark() {
  return (
    <svg viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <path d="M9 11a5 5 0 0 1 5-5h13a5 5 0 0 1 5 5v9a5 5 0 0 1-5 5h-7l-6 5v-5a5 5 0 0 1-5-5V11Z" fill="currentColor" />
      <path d="M6 16v9a6 6 0 0 0 6 6h2v4l6-4h7a6 6 0 0 0 6-6" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M15 15h11M15 19h7" stroke="#635BFF" strokeWidth="2.3" strokeLinecap="round" />
    </svg>
  );
}

export default function AuthScreen({ onAuthenticated, initialMode = 'login', onBack, onSwitchMode }: Props) {
  const [register, setRegister] = useState(initialMode === 'register');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function switchMode() {
    if (onSwitchMode) { onSwitchMode(register ? 'login' : 'register'); return; }
    setRegister(value => !value);
    setError('');
    setVisible(false);
    setPassword('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const result = await api<{ user: User }>(register ? '/auth/register' : '/auth/login', {
        method: 'POST',
        body: JSON.stringify(register
          ? { email: email.trim(), username: username.trim(), password }
          : { email: email.trim(), password }),
      });
      await onAuthenticated(result.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className={styles.screen}>
      <div className={styles.ambient} aria-hidden="true" />
      <header className={styles.header}>
        <button className={styles.brand} type="button" onClick={onBack} disabled={!onBack} aria-label="Cordspace home">
          <span className={styles.mark}><BrandMark /></span><span>Cordspace</span>
        </button>
        {onBack && <button className={styles.back} type="button" onClick={onBack}><ArrowLeft size={16} /> Back to home</button>}
      </header>
      <section className={styles.card} aria-labelledby="auth-title">
        <div className={styles.eyebrow}><span /> YOUR WORKSPACE</div>
        <h1 id="auth-title">{register ? 'Create your account' : 'Welcome back'}</h1>
        <p className={styles.subtitle}>{register ? 'Get started with Cordspace and bring your community together.' : 'Sign in to pick up where your community left off.'}</p>
        <form onSubmit={submit} className={styles.form}>
          {register && <label className={styles.field}>
            <span>Username</span>
            <input value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" required minLength={2} maxLength={32} placeholder="Choose a username" />
          </label>}
          <label className={styles.field}>
            <span>{register ? 'Email address' : 'Email or username'}</span>
            <input type={register ? 'email' : 'text'} value={email} onChange={e => setEmail(e.target.value)} autoComplete={register ? 'email' : 'username'} required placeholder={register ? 'you@example.com' : 'Enter your email or username'} />
          </label>
          <label className={styles.field}>
            <span>Password</span>
            <div className={styles.password}>
              <input type={visible ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} autoComplete={register ? 'new-password' : 'current-password'} required minLength={register ? 8 : undefined} placeholder={register ? 'At least 8 characters' : 'Enter your password'} />
              <button type="button" aria-label={visible ? 'Hide password' : 'Show password'} aria-pressed={visible} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={18} /> : <Eye size={18} />}</button>
            </div>
          </label>
          {error && <p className={styles.error} role="alert">{error}</p>}
          <button className={styles.submit} type="submit" disabled={busy}>{busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'} {!busy && <ArrowRight size={18} />}</button>
        </form>
        <p className={styles.switch}>{register ? 'Already have an account?' : 'New to Cordspace?'} <button type="button" onClick={switchMode} disabled={busy}>{register ? 'Sign in' : 'Create an account'}</button></p>
      </section>
    </main>
  );
}
