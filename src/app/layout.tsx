import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { cn } from "@/lib/utils";
import { RouteTransition } from "./route-transition";

const sans = Inter({ subsets: ["latin"], variable: "--font-sans" });

export const metadata: Metadata = {
  title: "Warm Path",
  description: "Find the warm path to anyone through people you already know.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={cn("h-full antialiased font-sans", sans.variable)}>
      <body className="flex min-h-full flex-col">
        <RouteTransition>{children}</RouteTransition>
      </body>
    </html>
  );
}
