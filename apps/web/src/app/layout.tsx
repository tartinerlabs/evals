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

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="mx-auto flex min-h-full w-full max-w-6xl flex-col gap-6 p-6 font-sans">
        <nav className="flex gap-4 text-sm underline-offset-4">
          <a className="hover:underline" href="/">
            Report
          </a>
          <Link className="hover:underline" href="/runs">
            Runs
          </Link>
        </nav>
        {children}
      </body>
    </html>
  );
}
