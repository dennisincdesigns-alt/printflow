"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { Brand, Category, Company, Currency, Profile, TaxRate } from "@/lib/types";
import { companyOf } from "@/lib/permissions";
import { signedUrl } from "@/lib/storage";

interface Ctx {
  me: Profile;
  company: "probottlers" | "giraffe";
  companies: Company[];
  brands: Brand[];
  categories: Category[];
  currencies: Currency[];
  taxRates: TaxRate[];
  people: Record<string, Profile & { company_kind: "probottlers" | "giraffe" | null }>;
  avatarUrls: Record<string, string>;
  logoUrls: Record<string, string>;
  reloadRefs: () => Promise<void>;
}

const AppCtx = createContext<Ctx | null>(null);

export function AppProvider({ me, children }: { me: Profile; children: React.ReactNode }) {
  const [state, setState] = useState<Omit<Ctx, "me" | "company" | "reloadRefs">>({
    companies: [], brands: [], categories: [], currencies: [], taxRates: [], people: {}, avatarUrls: {}, logoUrls: {},
  });

  const reloadRefs = useCallback(async () => {
    const sb = supabaseBrowser();
    const [companies, brands, categories, currencies, taxRates, people] = await Promise.all([
      sb.from("companies").select("*"),
      sb.from("brands").select("*").order("sort_order").order("name"),
      sb.from("print_categories").select("*").order("sort_order").order("name"),
      sb.from("currencies").select("*").order("code"),
      sb.from("tax_rates").select("*").order("rate", { ascending: false }),
      sb.from("profiles").select("*"),
    ]);
    const comps = (companies.data ?? []) as Company[];
    const kindById = Object.fromEntries(comps.map((c) => [c.id, c.kind]));
    const peopleMap = Object.fromEntries(((people.data ?? []) as Profile[]).map((p) => [p.id, { ...p, company_kind: p.company_id ? kindById[p.company_id] ?? null : null }]));

    const avatarUrls: Record<string, string> = {};
    await Promise.all(Object.values(peopleMap).filter((p) => p.avatar_path).map(async (p) => {
      const u = await signedUrl(p.avatar_path!); if (u) avatarUrls[p.id] = u;
    }));
    const logoUrls: Record<string, string> = {};
    await Promise.all([...comps.filter((c) => c.logo_path).map((c) => ({ id: c.kind as string, path: c.logo_path! })),
      ...((brands.data ?? []) as Brand[]).filter((b) => b.logo_path).map((b) => ({ id: b.id, path: b.logo_path! }))]
      .map(async ({ id, path }) => { const u = await signedUrl(path); if (u) logoUrls[id] = u; }));

    setState({
      companies: comps, brands: (brands.data ?? []) as Brand[], categories: (categories.data ?? []) as Category[],
      currencies: (currencies.data ?? []) as Currency[], taxRates: (taxRates.data ?? []) as TaxRate[],
      people: peopleMap, avatarUrls, logoUrls,
    });
  }, []);

  useEffect(() => { reloadRefs(); }, [reloadRefs]);

  const value = useMemo<Ctx>(() => ({ ...state, me, company: companyOf(me.role)!, reloadRefs }), [state, me, reloadRefs]);
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

export function useApp() {
  const c = useContext(AppCtx);
  if (!c) throw new Error("useApp outside AppProvider");
  return c;
}
