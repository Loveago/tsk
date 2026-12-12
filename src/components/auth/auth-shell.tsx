"use client";

import Link from "next/link";
import { BrandLogo } from "@/components/brand-logo";
import { useBrand } from "@/components/brand-context";

export function AuthShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const brand = useBrand();
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-10 dark:bg-slate-950">
      <div className="mb-6">
        <BrandLogo size="lg" />
      </div>
      <div className="w-full max-w-md rounded-2xl border border-slate-100 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-8">
        <h1 className="text-xl font-bold tracking-tight">{title}</h1>
        {subtitle && (
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>
        )}
        <div className="mt-6">{children}</div>
      </div>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5 text-xs text-slate-400">
        <span>{brand.footerText}</span>
        <span>·</span>
        <Link href="/terms" className="hover:underline">Terms</Link>
        <span>·</span>
        <Link href="/privacy" className="hover:underline">Privacy</Link>
        <span>·</span>
        <Link href="/refund" className="hover:underline">Refund Policy</Link>
      </div>
    </div>
  );
}

export function AuthFooterLink({
  href,
  prompt,
  cta,
}: {
  href: string;
  prompt: string;
  cta: string;
}) {
  return (
    <p className="mt-5 text-center text-sm text-slate-500 dark:text-slate-400">
      {prompt}{" "}
      <Link href={href} className="font-medium text-brand-600 hover:underline dark:text-brand-400">
        {cta}
      </Link>
    </p>
  );
}
