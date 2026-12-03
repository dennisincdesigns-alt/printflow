import { PrintFlowLogo } from "@/components/shell/logos";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-navy p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -left-24 top-24 h-96 w-96 rounded-full bg-electric/30 blur-3xl" />
        <div className="absolute -bottom-24 right-0 h-96 w-96 rounded-full bg-violet/30 blur-3xl" />
        <PrintFlowLogo className="relative" />
        <div className="relative max-w-md">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sky-300">Probottlers × Giraffe</p>
          <h1 className="mt-4 text-4xl font-semibold leading-tight tracking-tight">Printing requests, production and costs — in one flow.</h1>
          <p className="mt-4 text-slate-300">Submit artwork, approve quotations, follow every print run and branding job and keep a live consolidated cost sheet.</p>
          <div className="mt-10 grid grid-cols-3 gap-3 text-sm">
            {["Itemised quotes", "Proof approval", "Live cost sheet"].map((t) => (
              <div key={t} className="rounded-xl border border-white/10 bg-white/5 px-3 py-3 backdrop-blur">{t}</div>
            ))}
          </div>
        </div>
        <p className="relative text-xs text-slate-400">© {new Date().getFullYear()} PrintFlow</p>
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <PrintFlowLogo className="mb-10 lg:hidden" />
          {children}
        </div>
      </div>
    </div>
  );
}
