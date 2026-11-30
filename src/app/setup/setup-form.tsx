"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";

export function SetupForm({ demoMode }: { demoMode: boolean }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(body: Record<string, unknown>) {
    setLoading(true);
    setMsg(null);
    const res = await fetch("/api/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    setLoading(false);
    if (res.ok) setMsg({ ok: true, text: "Готово. Тепер увійдіть у систему." });
    else setMsg({ ok: false, text: `Помилка: ${json.error ?? res.status}` });
  }

  return (
    <div className="space-y-5">
      <form className="space-y-3 rounded-2xl border border-line bg-white p-5" onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        submit({
          action: "bootstrap", token: f.get("token"), organization_name: f.get("org"), owner_name: f.get("name"),
          owner_email: f.get("email"), owner_password: f.get("password"), create_restaurants: f.get("rest") === "on",
        });
      }}>
        <div className="text-sm font-medium">Робоча організація</div>
        <Field label="SETUP_TOKEN"><Input name="token" type="password" required /></Field>
        <Field label="Назва організації"><Input name="org" required defaultValue="Continent" /></Field>
        <Field label="ПІБ керівника"><Input name="name" required /></Field>
        <Field label="Email керівника"><Input name="email" type="email" required /></Field>
        <Field label="Пароль (мін. 10 символів)"><Input name="password" type="password" minLength={10} required autoComplete="new-password" /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="rest" defaultChecked /> Створити 5 ресторанів мережі</label>
        <Button disabled={loading} className="w-full">Створити</Button>
      </form>
      {demoMode ? (
        <form className="space-y-3 rounded-2xl border border-line bg-white p-5" onSubmit={(e) => {
          e.preventDefault();
          submit({ action: "seed_demo", token: new FormData(e.currentTarget).get("token") });
        }}>
          <div className="text-sm font-medium">Демо-середовище: тестові дані</div>
          <p className="text-xs text-muted">5 ресторанів, 10 постачальників, 50 товарів, 30 накладних, 3 тестові користувачі (пароль — DEMO_PASSWORD).</p>
          <Field label="SETUP_TOKEN"><Input name="token" type="password" required /></Field>
          <Button disabled={loading} variant="outline" className="w-full">Заповнити демо-даними</Button>
        </form>
      ) : null}
      {msg ? <p className={msg.ok ? "rounded-lg bg-down-soft p-3 text-sm text-down" : "rounded-lg bg-up-soft p-3 text-sm text-up"}>{msg.text}</p> : null}
    </div>
  );
}
