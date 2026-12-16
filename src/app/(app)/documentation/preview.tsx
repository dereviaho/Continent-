"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Camera, FileText, FolderOpen, UserRound } from "lucide-react";
import { HR_FORMS, HR_SAMPLE_CARDS, isHrPreviewPhoto } from "@/lib/hr-preview";
import type { Locale } from "@/lib/i18n/core";

type Values = Record<string, string>;
const words = {
  uk: ["Документація", "Шаблони", "Документи співробітників", "Перегляд для власника", "Лише вигадані дані. Фото і чернетки залишаються в цій вкладці до її закриття або оновлення.", "Співробітник", "Додати тестове фото", "Прибрати фото", "Виберіть JPG, PNG або WebP до 8 МБ.", "Зберегти тестову чернетку", "Чернетку збережено в цій вкладці", "Відкрити форму", "Оберіть документ", "Заповнення форми", "Не завантажуйте справжні документи чи фото."],
  ru: ["Документация", "Шаблоны", "Документы сотрудников", "Просмотр для владельца", "Только вымышленные данные. Фото и черновики остаются в этой вкладке до её закрытия или обновления.", "Сотрудник", "Добавить тестовое фото", "Убрать фото", "Выбери JPG, PNG или WebP до 8 МБ.", "Сохранить тестовый черновик", "Черновик сохранён в этой вкладке", "Открыть форму", "Выбери документ", "Заполнение формы", "Не загружай настоящие документы или фото."],
  en: ["Documentation", "Templates", "Employee documents", "Owner preview", "Sample data only. Photos and drafts stay in this tab until it is closed or refreshed.", "Employee", "Add a test photo", "Remove photo", "Choose a JPG, PNG or WebP up to 8 MB.", "Save sample draft", "Draft saved in this tab", "Open form", "Choose a document", "Fill out form", "Do not upload actual documents or photos."],
} as const;
const input = "w-full rounded-xl border border-line bg-white px-3 py-2.5 text-base text-graphite";
const panel = "rounded-2xl border border-line bg-white p-4 sm:p-6";
const action = "rounded-xl bg-graphite px-4 py-2.5 text-sm font-medium text-white hover:bg-graphite-soft";

export function HrPreview({ locale }: { locale: Locale }) {
  const w = words[locale] ?? words.uk;
  const [tab, setTab] = useState<"templates" | "employees">("templates");
  const [cardId, setCardId] = useState<string>(HR_SAMPLE_CARDS[0].id);
  const [formId, setFormId] = useState(HR_FORMS[0].id);
  const [edits, setEdits] = useState<Record<string, Values>>({});
  const [drafts, setDrafts] = useState<Record<string, Values>>({});
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const photoUrls = useRef(new Map<string, string>());
  const photoInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const urls = photoUrls.current;
    return () => { urls.forEach((url) => URL.revokeObjectURL(url)); };
  }, []);

  const card = HR_SAMPLE_CARDS.find((item) => item.id === cardId) ?? HR_SAMPLE_CARDS[0];
  const form = HR_FORMS.find((item) => item.id === formId) ?? HR_FORMS[0];
  const key = `${card.id}:${form.id}`;
  const values = edits[key] ?? drafts[key] ?? { name: card.name, position: card.position, department: card.department };
  const photo = photos[card.id];

  function selectTab(next: "templates" | "employees") { setTab(next); setMessage(""); }
  function changeField(field: string, value: string) {
    setEdits((last) => ({ ...last, [key]: { ...values, [field]: value } }));
    setMessage("");
  }
  function changePhoto(file?: File) {
    if (file && !isHrPreviewPhoto(file)) { setMessage(w[8]); return; }
    const prior = photoUrls.current.get(card.id);
    if (prior) URL.revokeObjectURL(prior);
    if (file) {
      const url = URL.createObjectURL(file);
      photoUrls.current.set(card.id, url);
      setPhotos((old) => ({ ...old, [card.id]: url }));
    } else {
      photoUrls.current.delete(card.id);
      setPhotos((old) => ({ ...old, [card.id]: "" }));
    }
    setMessage("");
  }
  function chosenPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) changePhoto(file);
    event.target.value = "";
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <header>
        <span className="inline-flex items-center gap-2 rounded-full bg-doubt px-3 py-1 text-xs font-semibold text-graphite"><FolderOpen className="size-4" />{w[3]}</span>
        <h1 className="mt-2 text-2xl font-bold sm:text-3xl">{w[0]}</h1>
        <p className="mt-2 text-sm text-muted">{w[4]} <strong>{w[14]}</strong></p>
      </header>
      <div className="grid grid-cols-2 gap-2 rounded-2xl bg-canvas p-1.5" aria-label={w[0]}>
        {(["templates", "employees"] as const).map((item, i) => <button type="button" key={item} aria-pressed={tab === item} onClick={() => selectTab(item)} className={`rounded-xl px-2 py-2.5 text-sm font-medium ${tab === item ? "bg-white shadow-sm" : "text-muted"}`}>{w[i + 1]}</button>)}
      </div>
      {tab === "templates" ? (
        <ul className="grid gap-3 sm:grid-cols-2">
          {HR_FORMS.map((item, i) => <li key={item.id} className={`${panel} flex flex-col justify-between gap-4`}>
            <div className="flex items-start gap-3"><FileText className="mt-0.5 size-5 shrink-0 text-muted" /><div><span className="text-xs text-muted">{String(i + 1).padStart(2, "0")}</span><h2 className="text-base font-semibold">{item.title}</h2></div></div>
            <button type="button" className={`${action} self-start`} onClick={() => { setFormId(item.id); selectTab("employees"); }}>{w[11]}</button>
          </li>)}
        </ul>
      ) : (
        <>
          <section className={`${panel} grid gap-4 sm:grid-cols-[9rem_1fr]`}>
            <div className="flex items-start gap-3 sm:flex-col">
              <div className="grid size-24 shrink-0 place-items-center overflow-hidden rounded-2xl bg-canvas text-muted">
                {photo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={photo} className="size-full object-cover" alt={card.name} />
                ) : <UserRound className="size-10" />}
              </div>
              <div className="space-y-2">
                <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={chosenPhoto} />
                <button type="button" onClick={() => photoInput.current?.click()} className="flex items-center gap-1.5 text-left text-sm font-semibold"><Camera className="size-4 shrink-0" />{w[6]}</button>
                {photo && <button type="button" className="block text-sm text-muted underline" onClick={() => changePhoto()}>{w[7]}</button>}
              </div>
            </div>
            <div className="space-y-3">
              <label className="block space-y-1 text-sm font-medium"><span>{w[5]}</span>
                <select className={input} value={card.id} onChange={(e) => { setCardId(e.target.value); setMessage(""); }}>
                  {HR_SAMPLE_CARDS.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.position}</option>)}
                </select>
              </label>
              <label className="block space-y-1 text-sm font-medium"><span>{w[12]}</span>
                <select className={input} value={form.id} onChange={(e) => { setFormId(e.target.value); setMessage(""); }}>
                  {HR_FORMS.map((item) => <option key={item.id} value={item.id}>{item.title}{drafts[`${card.id}:${item.id}`] ? " ✓" : ""}</option>)}
                </select>
              </label>
            </div>
          </section>
          <form className={`${panel} space-y-4`} onSubmit={(e) => { e.preventDefault(); setDrafts((old) => ({ ...old, [key]: { ...values } })); setMessage(w[10]); }}>
            <div><p className="text-xs text-muted">{w[13]}</p><h2 className="text-lg font-bold">{form.title}</h2></div>
            <div className="grid gap-4 sm:grid-cols-2">
              {form.fields.map(([field, label, kind]) => (
                <label className={`block space-y-1 text-sm font-medium ${kind === "area" ? "sm:col-span-2" : ""}`} key={field}>
                  <span>{label}</span>
                  {kind === "area"
                    ? <textarea rows={3} className={input} value={values[field] ?? ""} onChange={(e) => changeField(field, e.target.value)} />
                    : <input type={kind === "date" ? "date" : "text"} className={input} value={values[field] ?? ""} onChange={(e) => changeField(field, e.target.value)} />}
                </label>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" className={action}>{w[9]}</button>
              <p role="status" className="text-sm text-muted">{message}</p>
            </div>
          </form>
        </>
      )}
    </div>
  );
}
