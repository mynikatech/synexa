import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "SYNEXA — Where Intelligence Connects", description: "One question. Many minds." };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body>{children}</body></html>; }
