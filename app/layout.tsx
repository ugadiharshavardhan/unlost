import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Unlost — Lost doesn't mean gone.",
  description:
    "An intelligent lost and found platform that connects people with their belongings through AI-powered image, voice and description matching.",
  icons: {
    icon: "/unlost-logo.png",
    apple: "/unlost-logo.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full bg-[#F8FAFC] text-[#0F172A] font-sans flex flex-col">
        {children}
      </body>
    </html>
  );
}
