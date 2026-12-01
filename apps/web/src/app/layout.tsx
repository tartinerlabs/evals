import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Evals",
  description: "Coding-agent eval results",
};

const links = [
  { href: "/", label: "Evals" },
  { href: "/benchmarks", label: "Benchmarks" },
  { href: "/runs", label: "Runs" },
] as const;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-white font-sans text-neutral-900 dark:bg-black dark:text-neutral-100">
        <header className="sticky top-0 z-10 border-b border-neutral-200 bg-white/80 backdrop-blur dark:border-neutral-800 dark:bg-black/80">
          <nav className="mx-auto flex h-14 w-full max-w-6xl items-center gap-6 px-6 text-sm">
            <Link className="font-semibold tracking-tight" href="/">
              Evals
            </Link>
            <span className="text-neutral-300 dark:text-neutral-700">/</span>
            {links.map(({ href, label }) => (
              <Link
                className="text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
                href={href}
                key={href}
              >
                {label}
              </Link>
            ))}
            <a
              className="ml-auto text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
              href="/report"
            >
              Full report
            </a>
          </nav>
        </header>
        <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-6 py-12">
          {children}
        </div>
      </body>
    </html>
  );
}
