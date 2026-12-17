"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";

export default function HrActivate() {
  const [token, setToken] = useState("");
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const value = window.location.hash.slice(1);
    if (/^[a-f0-9]{64}$/.test(value)) setToken(value);
    if (window.location.hash) window.history.replaceState(window.history.state, "", window.location.pathname);
    setReady(true);
  }, []);
  async function activate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || busy) return;
    if (password !== again) { setError("Паролі не збігаються."); return; }
    if (password.length < 12 || new TextEncoder().encode(password).length > 72) {
      setError("Оберіть пароль від 12 символів, не довший за 72 байти.");
      return;
    }
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/hr-activate", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      if (!response.ok) {
        setError(response.status === 410 ? "Посилання прострочено або вже використано. Попросіть нове у керівника."
          : "Не вдалося встановити пароль. Якщо помилка повторюється, зверніться до керівника.");
        return;
      }
      setPassword(""); setAgain(""); setToken(""); setSuccess(true);
    } catch {
      setError("Не вдалося зв’язатися із сервером. Спробуйте ще раз.");
    } finally { setBusy(false); }
  }
  return <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center p-5">
    <section className="space-y-4 rounded-2xl border border-line bg-white p-5">
      <p className="text-xs font-bold tracking-wider">CONTINENT CONTROL</p>
      <h1 className="text-2xl font-semibold">Доступ до документації</h1>
      {success ? <p>Пароль встановлено. <Link className="underline" href="/login?next=%2Fdocumentation">Увійти в Continent Control</Link></p>
        : !ready ? <p>Перевіряємо посилання…</p>
        : !token ? <p>Відкрийте повне посилання для першого входу, яке надав керівник.</p>
        : <form onSubmit={activate} className="space-y-4">
          <p className="text-sm text-muted">Встановіть свій пароль. Посилання можна використати лише один раз.</p>
          <label className="block space-y-1 text-sm font-medium">Новий пароль
            <input className="block w-full rounded-xl border border-line px-3 py-2 text-base" type="password" minLength={12}
              maxLength={72} autoComplete="new-password" required disabled={busy} value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <label className="block space-y-1 text-sm font-medium">Повторіть пароль
            <input className="block w-full rounded-xl border border-line px-3 py-2 text-base" type="password" minLength={12}
              maxLength={72} autoComplete="new-password" required disabled={busy} value={again} onChange={(e) => setAgain(e.target.value)} />
          </label>
          <button disabled={busy} className="rounded-xl bg-graphite px-4 py-3 text-sm font-semibold text-white disabled:opacity-60">
            {busy ? "Збереження…" : "Встановити пароль"}
          </button>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        </form>}
    </section>
  </main>;
}
