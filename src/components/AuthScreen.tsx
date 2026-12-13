"use client";

import { useState, type FormEvent } from "react";
import { api } from "./api";
import type { PublicUser } from "./types";

export function AuthScreen({
  onAuthed,
}: {
  onAuthed: (user: PublicUser) => void;
}) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (mode === "register") {
        const result = await api<{ user: PublicUser }>("/api/auth/register", {
          method: "POST",
          body: JSON.stringify({
            username: username.trim(),
            displayName: displayName.trim() || undefined,
            email: email.trim(),
            password,
          }),
        });
        onAuthed(result.user);
      } else {
        const result = await api<{ user: PublicUser }>("/api/auth/login", {
          method: "POST",
          body: JSON.stringify({ email: email.trim(), password }),
        });
        onAuthed(result.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  const inputCls =
    "w-full rounded-[3px] bg-[#1e1f22] px-3 py-2.5 text-[#dbdee1] placeholder:text-[#6d6f78] outline-none focus:ring-2 focus:ring-[#00a8fc]/60";
  const labelCls =
    "mb-1.5 block text-[11px] font-bold tracking-wide text-[#b5bac1] uppercase";

  return (
    <div className="flex min-h-full items-center justify-center bg-[#5865F2] p-4">
      <div className="discord-pop w-full max-w-[480px] rounded-md bg-[#313338] px-8 py-8 shadow-2xl">
        <h1 className="text-center text-2xl font-bold text-[#f2f3f5]">
          {mode === "login" ? "Welcome back!" : "Create an account"}
        </h1>
        <p className="mt-1 text-center text-sm text-[#b5bac1]">
          {mode === "login"
            ? "We're so excited to see you again!"
            : "Join a server and start chatting in seconds."}
        </p>

        <form onSubmit={submit} className="mt-6 flex flex-col gap-4">
          {mode === "register" ? (
            <>
              <div>
                <label className={labelCls} htmlFor="auth-username">
                  Username <span className="text-[#f23f43]">*</span>
                </label>
                <input
                  id="auth-username"
                  className={inputCls}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                  minLength={2}
                  maxLength={32}
                  placeholder="e.g. nova_dev"
                  autoComplete="username"
                />
              </div>
              <div>
                <label className={labelCls} htmlFor="auth-display">
                  Display name
                </label>
                <input
                  id="auth-display"
                  className={inputCls}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={32}
                  placeholder="Nova"
                  autoComplete="name"
                />
              </div>
            </>
          ) : null}
          <div>
            <label className={labelCls} htmlFor="auth-email">
              Email <span className="text-[#f23f43]">*</span>
            </label>
            <input
              id="auth-email"
              type="email"
              className={inputCls}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              placeholder="you@example.com"
              autoComplete="email"
            />
          </div>
          <div>
            <label className={labelCls} htmlFor="auth-password">
              Password <span className="text-[#f23f43]">*</span>
            </label>
            <input
              id="auth-password"
              type="password"
              className={inputCls}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={mode === "register" ? 8 : 1}
              autoComplete={mode === "register" ? "new-password" : "current-password"}
            />
          </div>

          {error ? (
            <p role="alert" className="text-sm text-[#f23f43]">
              {error}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={busy}
            className="mt-1 rounded-[3px] bg-[#5865F2] py-2.5 font-medium text-white transition hover:bg-[#4752c4] disabled:opacity-60"
          >
            {busy ? "Please wait…" : mode === "login" ? "Log In" : "Continue"}
          </button>
        </form>

        <p className="mt-4 text-sm text-[#b5bac1]">
          {mode === "login" ? (
            <>
              Need an account?{" "}
              <button
                type="button"
                className="text-[#00a8fc] hover:underline"
                onClick={() => {
                  setMode("register");
                  setError("");
                }}
              >
                Register
              </button>
            </>
          ) : (
            <>
              Already have an account?{" "}
              <button
                type="button"
                className="text-[#00a8fc] hover:underline"
                onClick={() => {
                  setMode("login");
                  setError("");
                }}
              >
                Log in
              </button>
            </>
          )}
        </p>
        <p className="mt-3 text-[11px] leading-relaxed text-[#949ba4]">
          Local demo reference — accounts live only in your local MongoDB.
          Seeded demo login: <span className="text-[#dbdee1]">nova@demo.test</span> /{" "}
          <span className="text-[#dbdee1]">demo12345</span>
        </p>
      </div>
    </div>
  );
}
