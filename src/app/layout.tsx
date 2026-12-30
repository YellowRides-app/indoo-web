import type { Metadata, Viewport } from "next";
import { Roboto } from "next/font/google";
import "./globals.css";
import { AppProviders } from "@/components/providers/AppProviders";

const roboto = Roboto({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  variable: "--font-roboto",
});

export const metadata: Metadata = {
  title: "IndooChat Web",
  description: "Fast, end-to-end encrypted real-time messaging for IndooChat",
  manifest: "/manifest.json",
  icons: {
    // src/app/favicon.ico is linked by Next.js on its own.
    icon: "/logo.png",
    apple: "/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#0B6E69",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${roboto.variable} light`} data-theme="serene_blue" data-collection="indoo" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var m=localStorage.getItem('indoochat-brightness-mode')||localStorage.getItem('indoochat-theme')||'light';var d=(m==='dark')||(m==='system'&&window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches);var r=document.documentElement;r.classList.remove('light','dark');r.classList.add(d?'dark':'light');r.dataset.theme=d?'serene_blue_dark':'serene_blue';r.style.colorScheme=d?'dark':'light';var c=localStorage.getItem('indoochat-theme-collection');if(c&&(c!=='serene_blue'||localStorage.getItem('indoochat-brand-default')==='1'))r.dataset.collection=c;}catch(e){}`,
          }}
        />
      </head>
      <body className="antialiased selection:bg-[var(--primary)]/25" suppressHydrationWarning>
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
