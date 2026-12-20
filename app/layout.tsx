import type { Metadata } from "next";
import { Courier_Prime, Source_Serif_4, Work_Sans } from "next/font/google";
import "./globals.css";

const work = Work_Sans({ variable: "--font-work", subsets: ["latin"] });
const serif = Source_Serif_4({ variable: "--font-serif4", subsets: ["latin"] });
const courier = Courier_Prime({ variable: "--font-courier", subsets: ["latin"], weight: ["400", "700"] });

export const metadata: Metadata = {
  title: "InsureCore",
  description: "Quotes, policies and claims on one desk.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${work.variable} ${serif.variable} ${courier.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
