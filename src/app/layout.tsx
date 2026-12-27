import type { Metadata, Viewport } from "next";
import { Barlow, Barlow_Condensed, Cinzel, Source_Sans_3, Space_Grotesk, Space_Mono } from "next/font/google";
import "./globals.css";
import "./theme-pit-boss.css";
import "./theme-midnight.css";
import "./theme-bar.css";
import "./theme-look.css";
import "./theme-learn.css";
import "./theme-home.css";
import "./theme-landscape.css";
import "./strategy-builder.css";
import { StoreProvider } from "@/lib/store";
import { Shell } from "@/components/Shell";
import { LOOK_BOOT_SCRIPT } from "@/lib/look";

const display = Cinzel({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["600", "700"],
});

const ui = Source_Sans_3({
  variable: "--font-ui",
  subsets: ["latin"],
  weight: ["400", "600", "700"],
});

const barlow = Barlow({
  variable: "--font-barlow",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  display: "swap",
});

const barlowCondensed = Barlow_Condensed({
  variable: "--font-barlow-condensed",
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  display: "swap",
});

const grotesk = Space_Grotesk({
  variable: "--font-grotesk",
  subsets: ["latin"],
  display: "swap",
});

const spaceMono = Space_Mono({
  variable: "--font-space-mono",
  subsets: ["latin"],
  weight: ["400", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Craps",
  description: "Live-table craps companion. Step away, tap the roll, glance the table.",
  appleWebApp: { capable: true, title: "Craps", statusBarStyle: "black-translucent" },
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = {
  themeColor: "#050505",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  interactiveWidget: "overlays-content",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${display.variable} ${ui.variable} ${barlow.variable} ${barlowCondensed.variable} ${grotesk.variable} ${spaceMono.variable} dir-A h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full">
        <script dangerouslySetInnerHTML={{ __html: LOOK_BOOT_SCRIPT }} />
        <StoreProvider>
          <Shell>{children}</Shell>
        </StoreProvider>
      </body>
    </html>
  );
}
