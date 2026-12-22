"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Camera, FileText, FolderOpen, UserRound } from "lucide-react";
import { HR_JOB_FORM, HR_JOB_ROLES, renderJobParagraphs, type HrJobTemplate } from "@/lib/hr-job-instruction";
import { HR_FORMS } from "@/lib/hr-preview";
import { HR_PHOTO_MAX, hrWorkplace, type HrAttachment, type HrCard, type HrDraft, type HrRestaurant } from "@/lib/hr-documents";
import type { Locale } from "@/lib/i18n/core";

const endpoint = "/api/documentation";
const input = "w-full rounded-xl border border-line bg-white px-3 py-2.5 text-base text-graphite";
const panel = "rounded-2xl border border-line bg-white p-4 sm:p-6";
const primary = "rounded-xl bg-graphite px-4 py-2.5 text-sm font-medium text-white hover:bg-graphite-soft disabled:opacity-50";
const quiet = "rounded-xl border border-line px-3 py-2 text-sm font-medium disabled:opacity-50";

const locales = {
  uk: { title: "Документація", templates: "Шаблони", documents: "Документи співробітників", owner: "Лише для власника", hint: "Картки, фото та чернетки зберігаються в Continent Control. Це робочі форми, не підписані документи.", open: "Відкрити форму", add: "Створити картку", employee: "Співробітник", name: "ПІБ", position: "Посада", department: "Підрозділ", edit: "Редагувати картку", cancel: "Скасувати", saveCard: "Зберегти картку", empty: "Створи картку співробітника, щоб додати фото і заповнити бланки.", photo: "Додати / замінити фото", remove: "Прибрати фото", photoHint: "JPG, PNG, WebP або HEIC, до 4 МБ.", form: "Документ", draft: "Зберегти чернетку", saved: "Збережено", unsaved: "Є незбережені зміни", loading: "Завантаження…", busy: "Збереження…", error: "Не вдалося виконати дію. Спробуй ще раз.", reload: "Оновити дані", conflict: "Чернетку змінили в іншій вкладці. Скопіюй свої зміни й онови сторінку.", photoError: "Не вдалося прочитати фото. Спробуй JPG до 4 МБ.", tooLarge: "Фото завелике. Вибери файл до 4 МБ.", stored: "Чернетка збережена", date: "Оновлено" },
  ru: { title: "Документация", templates: "Шаблоны", documents: "Документы сотрудников", owner: "Только для владельца", hint: "Карточки, фото и черновики хранятся в Continent Control. Это рабочие формы, не подписанные документы.", open: "Открыть форму", add: "Создать карточку", employee: "Сотрудник", name: "ФИО", position: "Должность", department: "Подразделение", edit: "Редактировать карточку", cancel: "Отмена", saveCard: "Сохранить карточку", empty: "Создай карточку сотрудника, чтобы добавить фото и заполнить бланки.", photo: "Добавить / заменить фото", remove: "Убрать фото", photoHint: "JPG, PNG, WebP или HEIC, до 4 МБ.", form: "Документ", draft: "Сохранить черновик", saved: "Сохранено", unsaved: "Есть несохранённые изменения", loading: "Загрузка…", busy: "Сохранение…", error: "Не удалось выполнить действие. Попробуй ещё раз.", reload: "Обновить данные", conflict: "Черновик изменился в другой вкладке. Скопируй свои правки и обнови страницу.", photoError: "Не удалось прочитать фото. Попробуй JPG до 4 МБ.", tooLarge: "Фото слишком большое. Выбери файл до 4 МБ.", stored: "Черновик сохранён", date: "Обновлено" },
  en: { title: "Documentation", templates: "Templates", documents: "Employee documents", owner: "Owner only", hint: "Cards, photos and drafts are stored in Continent Control. These are editable drafts, not signed documents.", open: "Open form", add: "Create employee card", employee: "Employee", name: "Full name", position: "Position", department: "Department", edit: "Edit card", cancel: "Cancel", saveCard: "Save card", empty: "Create an employee card to add a photo and fill out a form.", photo: "Add / replace photo", remove: "Remove photo", photoHint: "JPG, PNG, WebP or HEIC, up to 4 MB.", form: "Document", draft: "Save draft", saved: "Saved", unsaved: "Unsaved edits", loading: "Loading…", busy: "Saving…", error: "Something went wrong. Please try again.", reload: "Reload data", conflict: "This draft changed in another tab. Copy your edits and refresh.", photoError: "Unable to read the photo. Try a JPG under 4 MB.", tooLarge: "Choose an image up to 4 MB.", stored: "Draft saved", date: "Updated" },
} as const;

const filesText = {
  uk: { download: "Скачати Word", xlsx: "Скачати Excel", blank: "Скачати бланк", noDraft: "Ще не заповнено", draft: "Є чернетка", remove: "Видалити картку", removed: "Картку видалено",
    warning: "Фото, вкладення та всі чернетки цієї картки буде видалено без відновлення. Обліковий запис не зміниться." },
  ru: { download: "Скачать Word", xlsx: "Скачать Excel", blank: "Скачать бланк", noDraft: "Ещё не заполнен", draft: "Есть черновик", remove: "Удалить карточку", removed: "Карточка удалена",
    warning: "Фото, вложения и все черновики этой карточки будут удалены без восстановления. Учётная запись не изменится." },
  en: { download: "Download Word", xlsx: "Download Excel", blank: "Download blank form", noDraft: "Not filled out", draft: "Draft saved", remove: "Delete card", removed: "Card deleted",
    warning: "Photos, attachments and all drafts for this card will be permanently deleted. The login account will not change." },
} as const;

const attachmentText = {
  uk: { heading: "Фото документів", kind: "Тип документа", sanitary: "Санітарна книжка", other: "Інший документ",
    name: "Назва або номер сторінки", add: "Додати фото", open: "Відкрити фото", empty: "Фото документів ще немає.",
    hint: "Додавайте сторінки по одній. Фото зберігаються у картці співробітника окремо від чернеток Word та Excel.",
    sanitaryEmpty: "Ще немає фото", capture: "Сфотографувати сторінку", nameRequired: "Вкажіть назву документа.", page: "Фото", addForForm: "Прикріпити фото" },
  ru: { heading: "Фото документов", kind: "Тип документа", sanitary: "Санитарная книжка", other: "Другой документ",
    name: "Название или номер страницы", add: "Добавить фото", open: "Открыть фото", empty: "Фото документов пока нет.",
    hint: "Добавляй страницы по одной. Фото хранятся в карточке сотрудника отдельно от черновиков Word и Excel.",
    sanitaryEmpty: "Фото пока нет", capture: "Сфотографировать страницу", nameRequired: "Укажи название документа.", page: "Фото", addForForm: "Прикрепить фото" },
  en: { heading: "Document photos", kind: "Document type", sanitary: "Sanitary booklet", other: "Other document",
    name: "Title or page number", add: "Add photo", open: "Open photo", empty: "No document photos yet.",
    hint: "Add one page at a time. Photos are stored in the employee card separately from Word and Excel drafts.",
    sanitaryEmpty: "No photos yet", capture: "Take page photo", nameRequired: "Enter a document title.", page: "Photo", addForForm: "Attach photo" },
} as const;

type CardInfo = { drafts: HrDraft[]; hasPhoto: boolean; attachments?: HrAttachment[] };
type Person = Pick<HrCard, "name" | "position" | "department"> & { workplace: string };
type Fields = Record<string, string>;
const blank: Person = { name: "", position: "", department: "", workplace: "" };
const workplaceText = {
  uk: { label: "Місце роботи", accounting: "Бухгалтерія", none: "Не призначено", all: "Усі місця роботи", noMatches: "Тут ще немає співробітників." },
  ru: { label: "Место работы", accounting: "Бухгалтерия", none: "Не назначено", all: "Все места работы", noMatches: "Здесь пока нет сотрудников." },
  en: { label: "Workplace", accounting: "Accounting", none: "Not assigned", all: "All workplaces", noMatches: "No employees in this workplace." },
} as const;

class HrRequestError extends Error {}
async function call<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", credentials: "same-origin", ...options });
  const body = await res.json();
  if (!res.ok) throw new HrRequestError(body.error ?? "hr_storage_error");
  return body as T;
}
const post = <T,>(body: Record<string, unknown>) => call<T>(endpoint, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

export function HrDocuments({ locale, canManage = true, restaurantScoped = false, jobTemplates = [] }: { locale: Locale; canManage?: boolean; restaurantScoped?: boolean; jobTemplates?: HrJobTemplate[] }) {
  const t = locales[locale] ?? locales.uk;
  const ft = filesText[locale] ?? filesText.uk;
  const at = attachmentText[locale] ?? attachmentText.uk;
  const wt = workplaceText[locale] ?? workplaceText.uk;
  const [tab, setTab] = useState<"templates" | "documents">("templates");
  const [cards, setCards] = useState<HrCard[]>([]);
  const [restaurants, setRestaurants] = useState<HrRestaurant[]>([]);
  const [workplaceFilter, setWorkplaceFilter] = useState("all");
  const [selected, setSelected] = useState("");
  const [cardLoads, setCardLoads] = useState(0);
  const [detailLoads, setDetailLoads] = useState(0);
  const [listLoaded, setListLoaded] = useState(false);
  const [detail, setDetail] = useState<(CardInfo & { id: string }) | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [cardEditor, setCardEditor] = useState<"create" | "edit" | null>(null);
  const [person, setPerson] = useState<Person>(blank);
  const [formId, setFormId] = useState(HR_FORMS[0].id);
  const [local, setLocal] = useState<Record<string, Fields>>({});
  const [status, setStatus] = useState("");
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [photoStamp, setPhotoStamp] = useState(0);
  const photoPicker = useRef<HTMLInputElement>(null);
  const formPanel = useRef<HTMLFormElement>(null);
  const attachmentsPanel = useRef<HTMLElement>(null);
  const attachmentPicker = useRef<HTMLInputElement>(null);
  const sanitaryCamera = useRef<HTMLInputElement>(null);
  const [attachmentType, setAttachmentType] = useState("sanitary");
  const [attachmentTitle, setAttachmentTitle] = useState("");
  const attachmentKinds = [...HR_FORMS.map(({ id, title }) => ({ id, title })),
    { id: "sanitary", title: at.sanitary }, { id: "other", title: at.other }];
  const attachmentKindName = (id: string) => attachmentKinds.find((item) => item.id === id)?.title ?? at.other;

  useEffect(() => {
    const controller = new AbortController();
    call<{ cards: HrCard[]; restaurants: HrRestaurant[] }>(endpoint, { signal: controller.signal }).then((out) => {
      if (controller.signal.aborted) return;
      setCards(out.cards);
      setRestaurants(out.restaurants ?? []);
      setSelected((prior) => out.cards.some((card) => card.id === prior) ? prior : out.cards[0]?.id ?? "");
      setListLoaded(true);
    }).catch(() => { if (!controller.signal.aborted) { setStatus(t.error); setFailed(true); } });
    return () => controller.abort();
  }, [cardLoads, t.error]);

  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    call<CardInfo>(`${endpoint}?card=${selected}`, { signal: controller.signal }).then((out) => {
      if (!controller.signal.aborted) setDetail({ ...out, id: selected });
    }).catch(() => { if (!controller.signal.aborted) { setStatus(t.error); setFailed(true); } });
    return () => controller.abort();
  }, [selected, detailLoads, t.error]);

  const visibleCards = cards.filter((item) => workplaceFilter === "all" || hrWorkplace(item) === workplaceFilter);
  const card = visibleCards.find((item) => item.id === selected);
  const workplaceName = (option: string) => option === "accounting" ? wt.accounting : restaurants.find(({ id }) => id === option)?.name ?? wt.none;
  function filterBy(option: string) {
    setWorkplaceFilter(option); setAttachmentTitle("");
    if (!cards.some((item) => item.id === selected && (option === "all" || hrWorkplace(item) === option))) {
      setSelected(cards.find((item) => option === "all" || hrWorkplace(item) === option)?.id ?? "");
    }
    setCardEditor(null); setConfirmDelete(false); clearStatus();
  }
  const info = detail?.id === selected ? detail : null;
  const sanitaryPhotos = info?.attachments?.filter((file) => file.document_key === "sanitary") ?? [];
  const form = HR_FORMS.find(({ id }) => id === formId) ?? HR_FORMS[0];
  const key = `${selected}:${form.id}`;
  const saved = info?.drafts.find((doc) => doc.form_key === form.id);
  const values = local[key] ?? saved?.fields ?? { name: card?.name ?? "", position: card?.position ?? "", department: card?.department || (card && hrWorkplace(card) ? workplaceName(hrWorkplace(card)) : "") };
  const jobTemplate = jobTemplates.find((template) => template.role_key === values.jobRole);
  function clearStatus() { setStatus(""); setFailed(false); }
  async function mutate(fn: () => Promise<void>, success: string) {
    if (busy) return;
    setBusy(true); clearStatus();
    try { await fn(); setStatus(success); }
    catch (err) {
      const code = err instanceof HrRequestError ? err.message : "";
      setFailed(true);
      setStatus(code === "hr_conflict" ? t.conflict : code === "hr_photo_too_large" ? t.tooLarge : code === "hr_invalid_photo" ? t.photoError : t.error);
    } finally { setBusy(false); }
  }
  function openEditor(mode: "create" | "edit") {
    setTab("documents"); clearStatus(); setConfirmDelete(false); setCardEditor(mode);
    setPerson(mode === "edit" && card
      ? { name: card.name, position: card.position, department: card.department, workplace: hrWorkplace(card) }
      : { ...blank, workplace: workplaceFilter === "all" ? (restaurantScoped ? restaurants[0]?.id ?? "" : "") : workplaceFilter });
  }
  function saveCard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const command = cardEditor === "edit" ? { action: "edit", card: selected, ...person } : { action: "create", ...person };
    void mutate(async () => {
      const result = await post<{ card: HrCard }>(command);
      setCards((old) => [...old.filter(({ id }) => id !== result.card.id), result.card]
        .sort((a, b) => a.name.localeCompare(b.name, "uk")));
      if (workplaceFilter !== "all" && hrWorkplace(result.card) !== workplaceFilter) setWorkplaceFilter("all");
      setSelected(result.card.id); setAttachmentTitle(""); setCardEditor(null);
    }, t.saved);
  }
  function saveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!card || !info) return;
    const fields = Object.fromEntries(form.fields.map(([field]) => [field, values[field] ?? ""]));
    void mutate(async () => {
      const result = await post<{ draft: HrDraft }>({ action: "draft", card: card.id,
        form: form.id, revision: saved?.revision ?? 0, fields });
      setDetail((old) => old?.id === card.id ? { ...old, drafts: [...old.drafts.filter((doc) => doc.form_key !== form.id), result.draft] } : old);
      setLocal((old) => { const next = { ...old }; delete next[key]; return next; });
    }, t.stored);
  }
  function changePhoto(file?: File) {
    if (!card || !info || !file) return;
    if (file.size > HR_PHOTO_MAX) { setFailed(true); setStatus(t.tooLarge); return; }
    const body = new FormData(); body.set("card", card.id); body.set("photo", file);
    void mutate(async () => {
      await call(endpoint, { method: "POST", body });
      setDetail((old) => old?.id === card.id ? { ...old, hasPhoto: true } : old);
      setPhotoStamp(Date.now());
    }, t.saved);
  }
  function attachDocumentPhoto(file?: File, kind = attachmentType, title = attachmentTitle) {
    if (!card || !info || !file || busy) return;
    if (kind === "other" && !title.trim()) { setFailed(true); setStatus(at.nameRequired); return; }
    if (file.size > HR_PHOTO_MAX) { setFailed(true); setStatus(t.tooLarge); return; }
    const body = new FormData();
    body.set("card", card.id); body.set("photo", file);
    body.set("document_key", kind); body.set("title", title.trim());
    void mutate(async () => {
      const result = await call<{ attachment: HrAttachment }>(endpoint, { method: "POST", body });
      setDetail((old) => old?.id === card.id ? { ...old, attachments: [...(old.attachments ?? []), result.attachment] } : old);
      setAttachmentTitle("");
    }, t.saved);
  }
  function selectAttachmentType(id: string) {
    if (busy) return;
    setAttachmentType(id); setAttachmentTitle(""); clearStatus();
    requestAnimationFrame(() => attachmentsPanel.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
  }
  function selectForm(id: string) {
    setFormId(id); clearStatus();
    requestAnimationFrame(() => formPanel.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
  }
  function deleteCard() {
    if (!card || cardEditor !== "edit" || !confirmDelete) return;
    const id = card.id;
    void mutate(async () => {
      await post({ action: "deleteCard", card: id, confirmed: true });
      const remaining = cards.filter((entry) => entry.id !== id);
      setCards(remaining); setSelected(remaining.find((item) => workplaceFilter === "all" || hrWorkplace(item) === workplaceFilter)?.id ?? ""); setDetail(null);
      setLocal((old) => Object.fromEntries(Object.entries(old).filter(([key]) => !key.startsWith(id + ":"))));
      setCardEditor(null); setConfirmDelete(false);
    }, ft.removed);
  }
  function removePhoto() {
    if (!card || !info) return;
    void mutate(async () => {
      await post({ action: "removePhoto", card: card.id });
      setDetail((old) => old?.id === card.id ? { ...old, hasPhoto: false } : old);
    }, t.saved);
  }

  return <div className="mx-auto max-w-5xl space-y-5">
    <header>
      <span className="inline-flex items-center gap-2 rounded-full bg-canvas px-3 py-1 text-xs font-semibold"><FolderOpen className="size-4" />{canManage ? t.owner : t.title}</span>
      <h1 className="mt-2 text-2xl font-bold sm:text-3xl">{t.title}</h1>
      <p className="mt-2 text-sm text-muted">{t.hint}</p>
    </header>
    <div className="grid grid-cols-2 gap-2 rounded-2xl bg-canvas p-1.5" aria-label={t.title}>
      {(["templates", "documents"] as const).map((value) => <button type="button" key={value}
        aria-pressed={tab === value} disabled={busy} onClick={() => { setTab(value); clearStatus(); }}
        className={`rounded-xl px-2 py-2.5 text-sm font-medium ${tab === value ? "bg-white shadow-sm" : "text-muted"}`}>{t[value]}</button>)}
    </div>
    {tab === "templates" ? <ul className="grid gap-3 sm:grid-cols-2">
      {HR_FORMS.map((item) => <li className={`${panel} flex flex-col items-start justify-between gap-3`} key={item.id}>
        <h2 className="flex gap-2 font-semibold"><FileText className="size-5 shrink-0 text-muted" />{item.title}</h2>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={quiet} onClick={() => { setFormId(item.id); setTab("documents"); clearStatus(); }}>{t.open}</button>
          {item.id !== HR_JOB_FORM && <>
            <a className={quiet} href={`${endpoint}?download=${item.id}`} download>{ft.download}</a>
            <a className={quiet} href={`${endpoint}?download=${item.id}&format=xlsx`} download>{ft.xlsx}</a>
          </>}
        </div>
      </li>)}
    </ul> : <>
      <section className={`${panel} space-y-3`}>
        <label className="block space-y-1 text-sm font-medium">
          <span>{wt.label}</span>
          <select className={input} disabled={busy} value={workplaceFilter} onChange={(e) => filterBy(e.target.value)}>
            <option value="all">{wt.all}</option>{!restaurantScoped && <option value="accounting">{wt.accounting}</option>}
            {restaurants.map(({ id, name }) => <option value={id} key={id}>{name}</option>)}
            {!restaurantScoped && <option value="">{wt.none}</option>}
          </select>
        </label>
        <div className="flex flex-wrap items-center justify-between gap-3">
          {card ? <label className="min-w-0 flex-1 space-y-1 text-sm font-medium"><span>{t.employee}</span>
            <select className={input} disabled={busy} value={selected} onChange={(e) => { setSelected(e.target.value); setAttachmentTitle(""); setCardEditor(null); setConfirmDelete(false); clearStatus(); }}>
              {visibleCards.map((entry) => <option key={entry.id} value={entry.id}>{entry.name} · {workplaceName(hrWorkplace(entry))}</option>)}
            </select></label> : <p className="text-sm text-muted">{listLoaded ? (cards.length ? wt.noMatches : t.empty) : t.loading}</p>}
          <button type="button" disabled={busy || !listLoaded || (restaurantScoped && !restaurants.length)} className={primary} onClick={() => openEditor("create")}>{t.add}</button>
        </div>
        {cardEditor ? <form onSubmit={saveCard} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            {(["name", "position", "department"] as const).map((field) => <label key={field} className="space-y-1 text-sm font-medium">
              <span>{t[field]}</span>
              <input className={input} disabled={busy} value={person[field]} required={field === "name"} minLength={field === "name" ? 2 : undefined}
                maxLength={field === "name" ? 200 : 150} onChange={(e) => setPerson((old) => ({ ...old, [field]: e.target.value }))} />
            </label>)}
          </div>
          <label className="block space-y-1 text-sm font-medium">
            <span>{wt.label}</span>
            <select className={input} disabled={busy || confirmDelete || (restaurantScoped && restaurants.length === 1)} value={person.workplace}
              onChange={(e) => setPerson((old) => ({ ...old, workplace: e.target.value }))}>
              {!restaurantScoped && <><option value="">{wt.none}</option><option value="accounting">{wt.accounting}</option></>}
              {restaurants.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <div className="flex flex-wrap gap-2"><button disabled={busy || confirmDelete} className={primary}>{t.saveCard}</button>
            <button type="button" disabled={busy} className={quiet} onClick={() => { setCardEditor(null); setConfirmDelete(false); }}>{t.cancel}</button>
            {canManage && cardEditor === "edit" && card && !confirmDelete && <button type="button" disabled={busy}
              className={`${quiet} text-red-700`} onClick={() => { clearStatus(); setConfirmDelete(true); }}>{ft.remove}</button>}
          </div>
          {canManage && confirmDelete && card && <div role="alert" className="space-y-2 rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900">
            <p><strong>{card.name}</strong>. {ft.warning}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} className="rounded-xl bg-red-700 px-3 py-2 font-semibold text-white disabled:opacity-50" onClick={deleteCard}>{ft.remove}</button>
              <button type="button" disabled={busy} className={quiet} onClick={() => setConfirmDelete(false)}>{t.cancel}</button>
            </div>
          </div>}
        </form> : card && <div className="flex items-center gap-4">
          <div className="grid size-24 shrink-0 place-items-center overflow-hidden rounded-2xl bg-canvas text-muted">
            {info?.hasPhoto ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`${endpoint}?photo=${card.id}&v=${photoStamp}`} alt={card.name} className="size-full object-cover" />
            ) : <UserRound className="size-10" />}
          </div>
          <div className="space-y-2">
            <p className="text-sm"><strong>{wt.label}:</strong> {workplaceName(hrWorkplace(card))}</p>
            <input ref={photoPicker} type="file" className="hidden" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
              onChange={(e) => { changePhoto(e.target.files?.[0]); e.target.value = ""; }} />
            <button type="button" disabled={!info || busy} onClick={() => photoPicker.current?.click()} className="flex items-center gap-2 text-sm font-semibold disabled:opacity-50"><Camera className="size-4" />{t.photo}</button>
            <p className="text-xs text-muted">{t.photoHint}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={quiet} disabled={busy} onClick={() => openEditor("edit")}>{t.edit}</button>
              {canManage && info?.hasPhoto && <button type="button" className={quiet} disabled={busy} onClick={removePhoto}>{t.remove}</button>}
            </div>
          </div>
        </div>}
      </section>
      {card && info && !cardEditor && <section className={`${panel} space-y-3`}>
        <h2 className="text-lg font-semibold">{t.templates}</h2>
        <ul className="divide-y divide-line">
          {HR_FORMS.map((item) => {
            const draft = info.drafts.find((doc) => doc.form_key === item.id);
            const photos = info.attachments?.filter((file) => file.document_key === item.id) ?? [];
            const editing = Boolean(local[`${card.id}:${item.id}`]);
            return <li key={item.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
              <div className="min-w-0">
                <p className="font-medium">{item.title}</p>
                <p className="text-xs text-muted">{editing ? t.unsaved : draft ? ft.draft : ft.noDraft} · {at.page}: {photos.length}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy} aria-pressed={formId === item.id} className={quiet} onClick={() => selectForm(item.id)}>{t.open}</button>
                <button type="button" disabled={busy} className={quiet} onClick={() => selectAttachmentType(item.id)}>{at.addForForm}</button>
                {draft && !editing && <>
                  <a className={quiet} href={`${endpoint}?download=${item.id}&card=${card.id}`} download>{ft.download}</a>
                  <a className={quiet} href={`${endpoint}?download=${item.id}&card=${card.id}&format=xlsx`} download>{ft.xlsx}</a>
                </>}
              </div>
              {photos.length > 0 && <ul className="flex w-full flex-wrap gap-2" aria-label={item.title}>
                {photos.map((file, index) => <li key={file.id}>
                  <a className={`${quiet} inline-block`} href={`${endpoint}?attachment=${file.id}`} target="_blank" rel="noopener noreferrer">{file.title || `${at.page} ${index + 1}`}</a>
                </li>)}
              </ul>}
            </li>;
          })}
          <li className="space-y-2 py-3">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div>
                <p className="font-medium">{at.sanitary}</p>
                {!sanitaryPhotos.length && <p className="text-xs text-muted">{at.sanitaryEmpty}</p>}
              </div>
              <input key={card.id} ref={sanitaryCamera} type="file" className="hidden" accept="image/*" capture="environment"
                aria-label={at.capture} onChange={(e) => { attachDocumentPhoto(e.target.files?.[0], "sanitary", ""); e.target.value = ""; }} />
              <button type="button" className={quiet} disabled={busy} onClick={() => sanitaryCamera.current?.click()}>{at.capture}</button>
            </div>
            {sanitaryPhotos.length > 0 && <ul className="flex flex-wrap gap-2" aria-label={at.sanitary}>
              {sanitaryPhotos.map((file, index) => <li key={file.id}>
                <a className={`${quiet} inline-block`} href={`${endpoint}?attachment=${file.id}`} target="_blank" rel="noopener noreferrer">{file.title || `${at.page} ${index + 1}`}</a>
              </li>)}
            </ul>}
          </li>
        </ul>
      </section>}
      {card && info && !cardEditor && <section ref={attachmentsPanel} className={`${panel} space-y-4 scroll-mt-4`}>
        <h2 className="text-lg font-semibold">{at.heading}</h2>
        <p className="text-sm text-muted">{at.hint}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1 text-sm font-medium"><span>{at.kind}</span>
            <select className={input} disabled={busy} value={attachmentType} onChange={(e) => { setAttachmentType(e.target.value); setAttachmentTitle(""); clearStatus(); }}>
              {attachmentKinds.map(({ id, title }) => <option value={id} key={id}>{title}</option>)}
            </select>
          </label>
          <label className="block space-y-1 text-sm font-medium"><span>{at.name}</span>
            <input className={input} value={attachmentTitle} disabled={busy} maxLength={140} required={attachmentType === "other"}
              onChange={(e) => { setAttachmentTitle(e.target.value); clearStatus(); }} />
          </label>
        </div>
        <input ref={attachmentPicker} type="file" className="hidden" aria-label={at.add}
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
          onChange={(e) => { attachDocumentPhoto(e.target.files?.[0]); e.target.value = ""; }} />
        <button type="button" className={primary} disabled={busy} onClick={() => {
          if (attachmentType === "other" && !attachmentTitle.trim()) { setFailed(true); setStatus(at.nameRequired); return; }
          attachmentPicker.current?.click();
        }}>{at.add}</button>
        <span className="ml-2 text-xs text-muted">{t.photoHint}</span>
        {info.attachments?.length ? <ul className="divide-y divide-line">
          {info.attachments.map((file, index) => <li key={file.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className="min-w-0 break-words text-sm"><strong>{attachmentKindName(file.document_key)}</strong> · {file.title || `${at.page} ${index + 1}`}</span>
            <a className={quiet} href={`${endpoint}?attachment=${file.id}`} target="_blank" rel="noopener noreferrer">{at.open}</a>
          </li>)}
        </ul> : <p className="text-sm text-muted">{at.empty}</p>}
        {(busy || status) && <p role={failed ? "alert" : "status"} className="text-sm">{busy ? t.busy : status}</p>}
      </section>}
      {card && info && !cardEditor && <form ref={formPanel} className={`${panel} space-y-4 scroll-mt-4`} onSubmit={saveDraft}>
        <h2 className="text-lg font-semibold">{form.title}</h2>
        <label className={`${quiet} inline-flex cursor-pointer items-center gap-2`}>
          <Camera className="size-4" />{at.addForForm}
          <input key={key} type="file" className="sr-only" disabled={busy || (form.id === HR_JOB_FORM && !jobTemplate)}
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
            onChange={(e) => { attachDocumentPhoto(e.target.files?.[0], form.id, form.id === HR_JOB_FORM ? jobTemplate?.title ?? "" : ""); e.target.value = ""; }} />
        </label>
        <ul className="flex flex-wrap gap-2">
          {info.attachments?.filter((file) => file.document_key === form.id).map((file, index) =>
            <li key={file.id}><a className={quiet} href={`${endpoint}?attachment=${file.id}`} target="_blank" rel="noopener noreferrer">{file.title || `${at.page} ${index + 1}`}</a></li>)}
        </ul>
        <div className="grid gap-4 sm:grid-cols-2">
          {form.fields.map(([field, label, kind]) => {
            if (form.id === HR_JOB_FORM && ((["protocolNumber", "protocolDate"].includes(field) && values.jobRole !== "director") || (field === "appointment" && values.jobRole === "director"))) return null;
            const options = { disabled: busy, className: input, value: values[field] ?? "", maxLength: kind === "area" ? 2500 : 300 };
            const change = (value: string) => { setLocal((old) => ({ ...old, [key]: { ...values, [field]: value } })); clearStatus(); };
            return <label className={`block space-y-1 text-sm font-medium ${kind === "area" ? "sm:col-span-2" : ""}`} key={field}>
              <span>{label}</span>
              {kind === "role" ? <select className={input} disabled={busy} required value={values[field] ?? ""} onChange={(e) => change(e.target.value)}>
                  <option value="">—</option>
                  {HR_JOB_ROLES.filter(([id]) => jobTemplates.some((entry) => entry.role_key === id)).map(([id, title]) => <option key={id} value={id}>{title}</option>)}
                </select> : kind === "area" ? <textarea {...options} rows={3} onChange={(e) => change(e.target.value)} />
                : <input {...options} type={kind === "date" ? "date" : "text"} onChange={(e) => change(e.target.value)} />}
            </label>;
          })}
        </div>
        {form.id === HR_JOB_FORM && (jobTemplate ? <section className="space-y-3 rounded-xl border border-line p-4">
          <h3 className="text-center font-bold">{form.title} · {jobTemplate.title}</h3>
          {renderJobParagraphs(jobTemplate, values).map((paragraph, index) =>
            <p className={/^[IІVX]+\./.test(paragraph) ? "font-semibold" : "text-sm whitespace-pre-wrap"} key={index}>{paragraph}</p>)}
        </section> : <p className="text-sm text-muted">{jobTemplates.length ? "Оберіть посаду, щоб переглянути інструкцію." : "Шаблони тимчасово недоступні. Оновіть сторінку."}</p>)}
        <div className="flex flex-wrap items-center gap-3">
          <button className={primary} disabled={busy || (form.id === HR_JOB_FORM && !jobTemplate)}>{t.draft}</button>
          {saved && !local[key] && <>
            <a className={quiet} href={`${endpoint}?download=${form.id}&card=${card.id}`} download>{ft.download}</a>
            <a className={quiet} href={`${endpoint}?download=${form.id}&card=${card.id}&format=xlsx`} download>{ft.xlsx}</a>
          </>}
          <span className="text-sm text-muted">{local[key] ? t.unsaved : saved ? `${t.date}: ${new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Kyiv" }).format(new Date(saved.updated_at))}` : ""}</span>
        </div>
      </form>}
      <div role={failed ? "alert" : "status"} className="flex flex-wrap items-center gap-3 text-sm">
        <span>{busy ? t.busy : status}</span>
        {failed && !busy && status !== t.conflict && <button type="button" className={quiet} onClick={() => { clearStatus(); setCardLoads((n) => n + 1); setDetailLoads((n) => n + 1); }}>{t.reload}</button>}
      </div>
    </>}
  </div>;
}
