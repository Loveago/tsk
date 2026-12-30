import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "Results Checker — BECE & WASSCE",
  description:
    "Order your BECE (GHS 10), WASSCE (GHS 20), or combined (GHS 30) results checker online and receive an instant payment receipt.",
  icons: {
    icon: [{ url: "/store/icon.svg", type: "image/svg+xml" }],
    shortcut: "/store/icon.svg",
  },
};

export const viewport: Viewport = {
  themeColor: "#0F2942",
};

export default function ResultsLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="min-h-screen bg-[#F7F8FA] text-[#0F2942] antialiased selection:bg-[#0F2942] selection:text-white">
      {children}
    </div>
  );
}
