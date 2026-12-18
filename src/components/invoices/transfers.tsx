"use client";

import Decimal from "decimal.js";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { api, errorText, newIdempotencyKey } from "@/lib/client-api";
import { kyivDay } from "@/lib/invoice-export-date";
import { useT } from "@/lib/i18n/client";

const units = ["кг", "л", "шт"] as const;
type Unit = typeof units[number];
type Item = { name: string; quantity: string; unit: Unit; profit_code: string; unit_price: string; discount_amount: string };
type Choice = { id: string; name: string; canSend: boolean };
type Transfer = { id: string; source_restaurant_id: string; destination_restaurant_id: string; transfer_date: string; received_at: string | null; canReceive: boolean; transfer_number: string | null; note: string | null; total_amount: string | null; items: (Omit<Item, "quantity" | "profit_code" | "unit_price" | "discount_amount"> & { quantity: number | string; profit_code: string | null; unit_price: string | null; discount_amount: string | null; line_total: string | null })[] };
type Balance = { restaurant_id: string; name: string; profit_code: string | null; unit: Unit; incoming: number | string; outgoing: number | string; net: number | string };
type TransferData = { restaurants: Choice[]; transfers: Transfer[]; month: string; balances: Balance[] };
const blank = (): Item => ({ name: "", quantity: "", unit: "кг", profit_code: "", unit_price: "", discount_amount: "" });
const today = () => kyivDay();

export function Transfers({ onClose, focusTransfer }: { onClose: () => void; focusTransfer?: { id: string; month: string } }) {
  const { t } = useT();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const linkedArticle = useRef<HTMLElement>(null);
  useEffect(() => { if (!focusTransfer) titleRef.current?.focus(); }, [focusTransfer]);
  const [data, setData] = useState<TransferData | null>(null);
  const [month, setMonth] = useState(() => focusTransfer?.month ?? today().slice(0, 7));
  const [reload, setReload] = useState(0);
  const [verification, setVerification] = useState<{ id: string; amounts: string[] } | null>(null);
  const [receiving, setReceiving] = useState<string | null>(null);
  const [receiveError, setReceiveError] = useState<{ id: string; error: unknown } | null>(null);
  const [readError, setReadError] = useState<unknown>(null);
  const [writeError, setWriteError] = useState<unknown>(null);
  const [notice, setNotice] = useState(false);
  const [saving, setSaving] = useState(false);
  const [requestId, setRequestId] = useState("");
  const [source, setSource] = useState("");
  const [destination, setDestination] = useState("");
  const [date, setDate] = useState(today);
  const [number, setNumber] = useState("");
  const [note, setNote] = useState("");
  const [items, setItems] = useState<Item[]>([blank()]);
  useEffect(() => {
    let active = true;
    const q = new URLSearchParams({ month });
    if (focusTransfer?.month === month) q.set("focus", focusTransfer.id);
    api<TransferData>(`/api/transfers?${q}`).then((result) => {
      if (!active) return;
      setData(result);
      setReadError(null);
      const eligible = result.restaurants.filter((r) => r.canSend);
      setSource((current) => eligible.some((r) => r.id === current) ? current : eligible.length === 1 ? eligible[0].id : "");
    }).catch((e) => { if (active) setReadError(e); });
    return () => { active = false; };
  }, [month, reload, focusTransfer]);
  const linkedId = data?.transfers.find(({ id }) => id === focusTransfer?.id)?.id;
  useEffect(() => { if (linkedId) linkedArticle.current?.focus(); }, [linkedId]);

  const restaurants = data?.restaurants ?? [];
  const eligible = restaurants.filter((r) => r.canSend);
  const name = (id: string) => restaurants.find((r) => r.id === id)?.name ?? t("transfer.unknown");
  const quantity = (value: string) => value.replace(/\s/g, "").replace(",", ".");
  const setItem = (index: number, change: Partial<Item>) => {
    setRequestId("");
    setItems((rows) => rows.map((row, i) => i === index ? { ...row, ...change } : row));
  };
  const numberValid = (value: string) => /^\d{1,9}(\.\d{1,4})?$/.test(quantity(value));
  function lineValue(row: Item) {
    if (!numberValid(row.quantity) || !numberValid(row.unit_price) || (row.discount_amount.trim() && !numberValid(row.discount_amount))) return null;
    return new Decimal(quantity(row.quantity)).times(quantity(row.unit_price)).toDecimalPlaces(2).minus(quantity(row.discount_amount) || 0);
  }
  const ready = restaurants.some((r) => r.id === source && r.canSend)
    && restaurants.some((r) => r.id === destination) && source !== destination && date
    && items.every((row) => row.name.trim() && /^\d{1,9}(\.\d{1,4})?$/.test(quantity(row.quantity)) && Number(quantity(row.quantity)) > 0
      && (row.unit !== "шт" || Number.isInteger(Number(quantity(row.quantity))))
      && (!row.unit_price.trim() || numberValid(row.unit_price))
      && (!row.discount_amount.trim() || (!!row.unit_price.trim() && /^\d{1,9}(\.\d{1,2})?$/.test(quantity(row.discount_amount))))
      && !lineValue(row)?.isNegative());

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready || saving) return;
    setSaving(true);
    setWriteError(null);
    setNotice(false);
    const key = requestId || newIdempotencyKey();
    setRequestId(key);
    try {
      await api<{ id: string }>("/api/transfers", { body: {
        request_id: key, source_restaurant_id: source, destination_restaurant_id: destination, transfer_date: date, transfer_number: number.trim() || undefined, note: note.trim() || undefined,
        items: items.map((row) => ({ ...row, name: row.name.trim(), quantity: quantity(row.quantity), profit_code: row.profit_code.trim() || null, unit_price: quantity(row.unit_price) || null, discount_amount: quantity(row.discount_amount) || null })),
      } });
      setRequestId("");
      setItems([blank()]);
      setNumber("");
      setNote("");
      setNotice(true);
      setMonth(date.slice(0, 7));
      setReload((n) => n + 1);
    } catch (e) {
      setWriteError(e);
    } finally {
      setSaving(false);
    }
  }

  function matches(value: string, expected: string | number) {
    return numberValid(value) && new Decimal(quantity(value)).eq(expected);
  }

  async function receive(entry: Transfer) {
    const id = entry.id;
    if (receiving || !entry.canReceive || entry.received_at || verification?.id !== id ||
      !entry.items.every((row, i) => matches(verification.amounts[i], row.quantity))) return;
    setReceiving(id);
    setReceiveError(null);
    try {
      const result = await api<{ received_at: string }>("/api/transfers/receive", { body: { id, actual_quantities: verification.amounts.map(quantity) } });
      setVerification(null);
      setData((current) => current && ({ ...current, transfers: current.transfers.map((entry) =>
        entry.id === id ? { ...entry, received_at: result.received_at, canReceive: false } : entry) }));
      setReload((n) => n + 1);
    } catch (error) {
      setReceiveError({ id, error });
    } finally {
      setReceiving(null);
    }
  }

  return (
    <section aria-labelledby="transfer-title" className="mt-4 space-y-5 rounded-2xl border border-line bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 id="transfer-title" tabIndex={-1} ref={titleRef} className="font-semibold">{t("transfer.title")}</h2>
        <Button type="button" variant="ghost" disabled={saving} onClick={onClose}>{t("common.close")}</Button>
      </div>
      {restaurants.some((r) => r.canSend) ? (
        <form onSubmit={submit} className="space-y-3">
          <fieldset disabled={saving} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-sm"><span>{t("transfer.source")}</span>
                <Select required disabled={eligible.length === 1} value={source} onChange={(e) => { const value = e.target.value; setSource(value); if (destination === value) setDestination(""); setRequestId(""); }}>
                  <option value="">—</option>
                  {eligible.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </Select>
              </label>
              <label className="space-y-1 text-sm"><span>{t("transfer.destination")}</span>
                <Select required value={destination} onChange={(e) => { setDestination(e.target.value); setRequestId(""); }}>
                  <option value="">—</option>
                  {restaurants.filter((r) => r.id !== source).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </Select>
              </label>
            </div>
            <label className="block space-y-1 text-sm"><span>{t("inv.date")}</span><Input required type="date" value={date} onChange={(e) => { setDate(e.target.value); setRequestId(""); }} /></label>
            <label className="block space-y-1 text-sm"><span>{t("transfer.number")}</span><Input maxLength={100} value={number} onChange={(e) => { setNumber(e.target.value); setRequestId(""); }} /></label>
            {items.map((row, i) => (
              <div key={i} className="space-y-2 rounded-xl border border-line p-3">
                <label className="block space-y-1 text-sm"><span>{t("inv.product")} {i + 1}</span><Input required maxLength={300} value={row.name} onChange={(e) => setItem(i, { name: e.target.value })} /></label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1 text-sm"><span>{t("inv.qty")}</span><Input required inputMode={row.unit === "шт" ? "numeric" : "decimal"} value={row.quantity} onChange={(e) => setItem(i, { quantity: e.target.value })} /></label>
                  <label className="space-y-1 text-sm"><span>{t("inv.unit")}</span><Select value={row.unit} onChange={(e) => setItem(i, { unit: e.target.value as Unit })}>{units.map((u) => <option key={u}>{u}</option>)}</Select></label>
                </div>
                <label className="block space-y-1 text-sm"><span>{t("transfer.optionalCode")}</span><Input maxLength={100} value={row.profit_code} onChange={(e) => setItem(i, { profit_code: e.target.value })} /></label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1 text-sm"><span>{t("transfer.price")}</span><Input inputMode="decimal" value={row.unit_price} onChange={(e) => setItem(i, { unit_price: e.target.value })} /></label>
                  <label className="space-y-1 text-sm"><span>{t("transfer.discount")}</span><Input inputMode="decimal" value={row.discount_amount} onChange={(e) => setItem(i, { discount_amount: e.target.value })} /></label>
                </div>
                {lineValue(row)?.isNegative() ? <p role="alert" className="text-xs text-up">{t("transfer.discountLarge")}</p> : lineValue(row) !== null && <p className="text-sm">{t("transfer.amount")}: {lineValue(row)?.toFixed(2)}</p>}
                {items.length > 1 && <Button type="button" variant="ghost" onClick={() => { setItems(items.filter((_, j) => j !== i)); setRequestId(""); }}>{t("common.delete")} {i + 1}</Button>}
              </div>
            ))}
            <label className="block space-y-1 text-sm"><span>{t("transfer.note")}</span><Input maxLength={500} value={note} onChange={(e) => { setNote(e.target.value); setRequestId(""); }} /></label>
            <p className="text-xs text-muted">{t("transfer.quantityHint")}</p>
            <Button type="button" variant="ghost" disabled={items.length >= 100} onClick={() => { setItems([...items, blank()]); setRequestId(""); }}>{t("transfer.add")}</Button>
          </fieldset>
          <Button type="submit" disabled={!ready || saving}>{t(saving ? "upload.sending" : "transfer.confirm")}</Button>
          {writeError != null && <p role="alert" className="text-sm text-up">{errorText(t, writeError)}</p>}
          {notice && <p role="status" className="text-sm">{t("transfer.saved")}</p>}
        </form>
      ) : data && <p className="text-sm text-muted">{t("transfer.readOnly")}</p>}
      <label className="block space-y-1 text-sm"><span>{t("transfer.month")}</span><Input type="month" value={month} onChange={(e) => { if (/^\d{4}-\d{2}$/.test(e.target.value)) setMonth(e.target.value); }} /></label>
      {readError != null && <div role="alert" className="text-sm text-up">{errorText(t, readError)} <Button type="button" variant="ghost" onClick={() => { setReadError(null); setReload((n) => n + 1); }}>{t("transfer.retry")}</Button></div>}
      {data?.month === month ? (
        <>
          <div className="space-y-3">
            <h3 className="font-semibold">{t("transfer.balance")}</h3>
            {!data.balances.length && <p className="text-sm text-muted">{t("transfer.none")}</p>}
            {restaurants.filter((r) => data.balances.some((b) => b.restaurant_id === r.id)).map((r) => (
              <div className="space-y-2" key={r.id}><h4 className="text-sm font-medium">{r.name}</h4>
                <ul className="divide-y divide-line rounded-xl border border-line px-3">
                  {data.balances.filter((b) => b.restaurant_id === r.id).map((b) => (
                    <li key={JSON.stringify([b.profit_code, b.name, b.unit])} className="space-y-1 py-2 text-sm">
                      <p>{b.name}{b.profit_code && <span className="text-muted"> · {b.profit_code}</span>}</p>
                      <dl className="grid grid-cols-3 gap-2 text-xs">
                        <div><dt>{t("transfer.in")}</dt><dd>{b.incoming} {b.unit}</dd></div>
                        <div><dt>{t("transfer.out")}</dt><dd>{b.outgoing} {b.unit}</dd></div>
                        <div><dt>{t("transfer.net")}</dt><dd>{b.net} {b.unit}</dd></div>
                      </dl>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="space-y-2"><h3 className="font-semibold">{t("transfer.recent")}</h3>
            {!data.transfers.length && <p className="text-sm text-muted">{t("transfer.none")}</p>}
            {data.transfers.map((entry) => (
              <article className="scroll-mt-4 rounded-xl border border-line p-3 text-sm" key={entry.id}
                ref={entry.id === linkedId ? linkedArticle : undefined} tabIndex={entry.id === linkedId ? -1 : undefined}>
                <div className="font-medium">{name(entry.source_restaurant_id)} → {name(entry.destination_restaurant_id)}</div>
                <time className="text-xs text-muted" dateTime={entry.transfer_date}>{entry.transfer_date}</time>
                {entry.transfer_number && <span className="ml-2 text-xs text-muted">№ {entry.transfer_number}</span>}
                {entry.note && <p className="mt-1 text-xs text-muted">{entry.note}</p>}
                <ul className="mt-2 space-y-1">{entry.items.map((row, i) => <li key={i}>{row.name} · {row.quantity} {row.unit}{row.profit_code ? ` · ${row.profit_code}` : ""}{row.unit_price != null && ` · ${t("transfer.price")}: ${row.unit_price}`}{row.discount_amount != null && ` · ${t("transfer.discount")}: ${row.discount_amount}`}{row.line_total != null && ` · ${t("transfer.amount")}: ${row.line_total}`}</li>)}</ul>
                {entry.total_amount != null && <p className="mt-2 font-medium">{t("transfer.amount")}: {entry.total_amount}</p>}
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span role="status" className={entry.received_at ? "font-medium" : "text-muted"}>{entry.received_at ? `✓ ${t("transfer.received")}` : t("transfer.unacknowledged")}</span>
                  {!entry.received_at && entry.canReceive && <Button type="button" variant="ghost" disabled={receiving !== null} onClick={() => { setReceiveError(null); setVerification(verification?.id === entry.id ? null : { id: entry.id, amounts: entry.items.map(() => "") }); }}>{t(verification?.id === entry.id ? "common.close" : "transfer.checkReceipt")}</Button>}
                </div>
                {verification?.id === entry.id && !entry.received_at && entry.canReceive && (
                  <fieldset disabled={receiving !== null} className="mt-3 space-y-2 rounded-xl border border-line p-3">
                    <legend className="px-1 text-sm font-medium">{t("transfer.actualQty")}</legend>
                    {entry.items.map((row, i) => (
                      <label className="block space-y-1 text-sm" key={i}>
                        <span>{i + 1}. {row.name} · {t("transfer.expected")}: {row.quantity} {row.unit}</span>
                        <Input inputMode={row.unit === "шт" ? "numeric" : "decimal"} value={verification.amounts[i]} onChange={(e) => {
                          const value = e.target.value;
                          setVerification((current) => current?.id === entry.id
                            ? { ...current, amounts: current.amounts.map((amount, j) => j === i ? value : amount) } : current);
                        }} />
                      </label>
                    ))}
                    {entry.items.some((row, i) => verification.amounts[i].trim() && !matches(verification.amounts[i], row.quantity)) && (
                      <p role="status" className="text-xs text-muted">{t("transfer.mismatch")}</p>
                    )}
                    <Button type="button" disabled={!entry.items.length || !entry.items.every((row, i) => matches(verification.amounts[i], row.quantity))} onClick={() => receive(entry)}>
                      {t(receiving === entry.id ? "upload.sending" : "transfer.markReceived")}
                    </Button>
                  </fieldset>
                )}
                {receiveError?.id === entry.id && <p role="alert" className="text-sm text-up">{errorText(t, receiveError.error)}</p>}
              </article>
            ))}
          </div>
        </>
      ) : readError == null && <p role="status" className="text-sm text-muted">{t("transfer.loading")}</p>}
    </section>
  );
}
