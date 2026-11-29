import type { Metadata } from "next";
import { Konkhmer_Sleokchher, Plus_Jakarta_Sans } from "next/font/google";
import { AuthProvider } from "@/providers/AuthProvider";
import { PhoneShell } from "@/components/shell/PhoneShell";
import "@/styles/globals.css";

const konkhmer = Konkhmer_Sleokchher({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-konkhmer",
});

const jakarta = Plus_Jakarta_Sans({
  weight: ["400", "500", "600", "700"],
  subsets: ["latin"],
  variable: "--font-jakarta",
});

export const metadata: Metadata = {
  title: "Unslouch",
  description: "Wearable posture monitoring and guided recovery companion",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${konkhmer.variable} ${jakarta.variable} h-full antialiased`}
    >
      <body className="unslouch-body">
        <AuthProvider>
          <PhoneShell>{children}</PhoneShell>
        </AuthProvider>
      </body>
    </html>
  );
}
