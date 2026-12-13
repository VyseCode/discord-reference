import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Discord — Group Chat That’s All Fun & Games",
    template: "%s | Discord",
  },
  description:
    "A Discord-inspired community chat reference: servers, channels, roles, DMs, friends, voice presence, and search — all local with fictional data.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full">
      <body className="h-full antialiased">{children}</body>
    </html>
  );
}
