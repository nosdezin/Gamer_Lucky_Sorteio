import type { Metadata } from "next";
import "./globals.css";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: "Sorteio — sua chance começa aqui",
  description: "Participe de sorteios transparentes e acompanhe seus números.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <body><SiteHeader />{children}</body>
    </html>
  );
}
