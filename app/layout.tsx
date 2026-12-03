import { AuthProvider } from "@/components/session-provider";
import { Toaster } from "@/components/ui/toast";
import "./globals.css";
import type { Metadata } from "next";
import { Figtree } from "next/font/google";

const figtree = Figtree({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: {
    default: "Orbit — Automate the work you repeat every day",
    template: "%s",
  },
  description:
    "Orbit agents remember their instructions, use the tools you connect, run on a schedule, and report back when the work is done.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      {/* Margin is already reset by Tailwind's preflight; the inline style
          was fighting the token-based layout. */}
      <body className={figtree.className}>
        <AuthProvider>
          <Toaster>{children}</Toaster>
        </AuthProvider>
      </body>
    </html>
  );
}
