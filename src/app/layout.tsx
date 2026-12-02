import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { cookies } from "next/headers";
import { Archivo, Instrument_Serif } from "next/font/google";
import { TimezoneSync } from "@/components/timezone-sync";
import { Toaster } from "@/components/ui/toast";
import { APP_NAME, APP_TAGLINE } from "@/lib/brand";
import "./globals.css";

// The slip is printed in Archivo: its width axis runs from the condensed
// headlines (wdth 66) to the regular text (wdth 100).
const archivo = Archivo({
  variable: "--font-archivo",
  subsets: ["latin"],
  axes: ["wdth"],
  style: ["normal", "italic"],
});
// The people talk in Instrument Serif italic: greetings, notes, trash talk.
const instrument = Instrument_Serif({
  variable: "--font-instrument",
  subsets: ["latin"],
  weight: "400",
  style: ["italic"],
});

export const metadata: Metadata = {
  title: { default: `${APP_NAME} — ${APP_TAGLINE}`, template: `%s · ${APP_NAME}` },
  description: "Make bets and predictions with friends. Track who really sees the future — and play against Claude.",
  applicationName: APP_NAME,
  appleWebApp: { capable: true, title: APP_NAME, statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#eceef3" },
    { media: "(prefers-color-scheme: dark)", color: "#0b0e1c" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Render every page per request, never as a prebuilt file: the CSP nonce that
  // lets Next's scripts run (see src/proxy.ts) is different on every request.
  await connection();
  // A theme picked on the profile page; otherwise the device setting decides.
  const picked = (await cookies()).get("theme")?.value;
  const theme = picked === "light" || picked === "dark" ? picked : undefined;
  return (
    <html lang="en" className={`${archivo.variable} ${instrument.variable} antialiased`} data-theme={theme}>
      <body>
        <Toaster>
          <div className="relative z-10">{children}</div>
        </Toaster>
        <TimezoneSync />
      </body>
    </html>
  );
}
