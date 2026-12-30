"use client";

export default function StorefrontIndexPage() {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center px-6 py-16">
      <div className="w-full max-w-lg text-center space-y-6">
        <div className="overflow-hidden rounded-3xl border border-white/10 bg-slate-900 shadow-2xl">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/chinchilla.jpg"
            alt="A chinchilla eating a carrot"
            className="w-full h-auto object-cover"
          />
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            Whatever you&apos;re looking for isn&apos;t here
          </h1>
          <p className="text-slate-400 text-base sm:text-lg">
            but here&apos;s a chinchilla eating a carrot for you.
          </p>
        </div>
      </div>
    </div>
  );
}
