import type { Metadata, Viewport } from "next";
import { Mona_Sans } from "next/font/google";
import { Providers } from "@/components/Providers";
import { TopBar } from "@/components/TopBar";
import "./globals.css";

const mona = Mona_Sans({ variable: "--font-mona", subsets: ["latin"], axes: ["wdth"] });

export const metadata: Metadata = {
  title: "turbo.trade",
  description: "Leverage on SOL and BTC without liquidation. Your max loss is the collateral you put in.",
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
