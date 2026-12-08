import type { Metadata, Viewport } from "next";
import { Mona_Sans } from "next/font/google";
import { Providers } from "@/components/Providers";
import { TopBar } from "@/components/TopBar";
import "./globals.css";

const mona = Mona_Sans({ variable: "--font-mona", subsets: ["latin"], axes: ["wdth"] });

export const metadata: Metadata = {
  title: "Pango",
  description: "Leverage on SOL, BTC and ETH with no liquidation before expiry. You can still lose your whole stake, and profit is capped at ~3x.",
};

export const viewport: Viewport = { themeColor: "#000000" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={mona.variable}>
      <body>
        <Providers>
          <TopBar />
          <main className="gut">
            <div className="max">{children}</div>
          </main>
        </Providers>
      </body>
    </html>
  );
}
