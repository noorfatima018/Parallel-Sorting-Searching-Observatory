import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CS-424 Topic 4 | Parallel Sorting & Searching Observatory",
  description:
    "Interactive Next.js dashboard and live multi-core Python runner for CS-424 Parallel Sorting and Searching.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-slate-50 text-slate-900 font-sans">
        {children}
      </body>
    </html>
  );
}
