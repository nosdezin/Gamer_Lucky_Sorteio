import type { Metadata } from "next";
import "./globals.css";
import { SiteHeader } from "@/components/site-header";
import { PageTransition } from "@/components/page-transition";
import { DevelopmentNotice } from "@/components/development-notice";
import { getCurrentUser } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Gamer Lucky — chaves de jogos, sua próxima vitória",
  description: "Participe de sorteios de chaves de jogos em várias plataformas. Escolha seu número e acompanhe tudo com transparência.",
  applicationName: "Gamer Lucky",
  icons: {
    icon: "/icon.svg",
    shortcut: "/icon.svg",
  },
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const user = await getCurrentUser();
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <body><SiteHeader user={user} /><DevelopmentNotice /><PageTransition>{children}</PageTransition></body>
    </html>
  );
}
