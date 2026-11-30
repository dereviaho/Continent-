"use client";
import { createContext, useContext, useMemo } from "react";
import { makeT, type Locale, type TFunction } from "./core";

const Ctx = createContext<{ locale: Locale; t: TFunction }>({ locale: "uk", t: makeT("uk") });

export function I18nProvider({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  const value = useMemo(() => ({ locale, t: makeT(locale) }), [locale]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useT() {
  return useContext(Ctx);
}
