import type { Metadata } from "next";
import { Poppins } from "next/font/google";
import "./globals.css";

const poppins = Poppins({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-poppins",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.BETTER_AUTH_URL || "http://127.0.0.1:3210"),
  title: "Nest by CloudEagle",
  description:
    "AI-generated integration builder. Keys stay in the Tool Gateway. Code ships as a reviewed pull request.",
  icons: { icon: "/nest-app-icon.jpg" },
  openGraph: {
    title: "Nest by cloudeagle.ai",
    description: "Connect an API without handing the model the keys.",
    siteName: "Nest by cloudeagle.ai",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${poppins.variable} h-full antialiased`}>
      <body className="nest-canvas flex min-h-full flex-col">
        <script
          dangerouslySetInnerHTML={{
            __html: `try{if(localStorage.getItem("nest-theme")==="dark")document.documentElement.classList.add("dark");var m=localStorage.getItem("nest-mode");if(m)document.documentElement.setAttribute("data-nest-mode",m)}catch(e){}`,
          }}
        />
        {children}
      </body>
    </html>
  );
}
