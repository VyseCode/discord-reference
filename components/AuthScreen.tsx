'use client';

import { useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import type { User } from '../lib/types';
import styles from './AuthScreen.module.css';

type Props = { onAuthenticated: (user: User) => Promise<void> | void };

function BrandMark() {
  return (
    <svg viewBox="0 0 48 36" fill="currentColor" aria-hidden="true">
      <path d="M39.4 3.2A37 37 0 0 0 30.2.4l-1.1 2.2a34 34 0 0 0-10.2 0L17.8.4a38 38 0 0 0-9.2 2.8C2.8 11.8 1.2 20.2 2 28.5a38 38 0 0 0 11.3 5.7l2.4-3.9a24 24 0 0 1-3.6-1.7l.9-.7c6.9 3.2 15.2 3.2 22 0l.9.7a25 25 0 0 1-3.6 1.7l2.4 3.9a38 38 0 0 0 11.3-5.7c.9-9.6-1.5-17.9-6.6-25.3ZM16.6 22.8c-2.1 0-3.8-1.9-3.8-4.3s1.7-4.3 3.8-4.3 3.8 1.9 3.8 4.3-1.7 4.3-3.8 4.3Zm14.8 0c-2.1 0-3.8-1.9-3.8-4.3s1.7-4.3 3.8-4.3 3.8 1.9 3.8 4.3-1.7 4.3-3.8 4.3Z" />
    </svg>
  );
}

function Eye({ visible }: { visible: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {visible ? <><path d="m3 3 18 18" /><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.2A11 11 0 0 1 12 5c5.5 0 9 5 10 7a17 17 0 0 1-3.2 4.2M6.2 6.2A19 19 0 0 0 2 12c1 2 4.5 7 10 7 1.4 0 2.7-.3 3.8-.9" /></> : <><path d="M2 12c1-2 4.5-7 10-7s9 5 10 7c-1 2-4.5 7-10 7S3 14 2 12Z" /><circle cx="12" cy="12" r="3" /></>}
    </svg>
  );
}

export default function AuthScreen({ onAuthenticated }: Props) {
  const [register, setRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function switchMode() {
    setRegister(!register);
    setError('');
    setVisible(false);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const result = await api<{ user: User }>(register ? '/auth/register' : '/auth/login', {
        method: 'POST',
        body: JSON.stringify(register ? { email: email.trim(), username: username.trim(), password } : { email: email.trim(), password }),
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
      <div className={styles.brand}><BrandMark /><span>Discord</span></div>
      <div className={styles.orbOne} aria-hidden="true" />
      <div className={styles.orbTwo} aria-hidden="true" />
      <section className={styles.card} aria-labelledby="auth-title">
        <div className={styles.cardMark}><BrandMark /></div>
        <h1 id="auth-title">{register ? 'Create an account' : 'Welcome back!'}</h1>
        <p className={styles.subtitle}>{register ? 'Join your friends and find your community.' : "We're so excited to see you again!"}</p>
        <form onSubmit={submit} className={styles.form}>
          {register && <label className={styles.field}>
            <span>Username <b>*</b></span>
            <input value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" required minLength={2} maxLength={32} placeholder="Choose a username" />
          </label>}
          <label className={styles.field}>
            <span>{register ? 'Email' : 'Email or username'} <b>*</b></span>
            <input type={register ? 'email' : 'text'} value={email} onChange={e => setEmail(e.target.value)} autoComplete={register ? 'email' : 'username'} required placeholder={register ? 'you@example.com' : 'Enter your email or username'} />
          </label>
          <label className={styles.field}>
            <span>Password <b>*</b></span>
            <div className={styles.password}>
              <input type={visible ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} autoComplete={register ? 'new-password' : 'current-password'} required minLength={register ? 8 : undefined} placeholder={register ? 'At least 8 characters' : 'Enter your password'} />
              <button type="button" aria-label={visible ? 'Hide password' : 'Show password'} onClick={() => setVisible(!visible)}><Eye visible={visible} /></button>
            </div>
          </label>
          {error && <p className={styles.error} role="alert">{error}</p>}
          <button className={styles.submit} type="submit" disabled={busy}>{busy ? 'Please wait…' : register ? 'Create Account' : 'Log In'}</button>
          <p className={styles.switch}>{register ? 'Already have an account?' : 'Need an account?'} <button type="button" onClick={switchMode} disabled={busy}>{register ? 'Log in' : 'Register'}</button></p>
        </form>
      </section>
    </main>
  );
}
