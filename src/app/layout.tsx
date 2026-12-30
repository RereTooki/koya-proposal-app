import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Koya Talent Proposals", template: "%s | Koya Talent Proposals" },
  description: "Prepare, review and approve client proposals.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-stone-50 font-sans text-stone-900 antialiased">{children}</body>
    </html>
  );
}
