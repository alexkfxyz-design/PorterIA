import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/inter-tight";
import "./globals.css";


export const metadata: Metadata = {
  title: "Conserje virtual · Edificio Playa Serena",
  description: "Reservas de áreas comunes, averías y reparaciones por WhatsApp para el Edificio Playa Serena.",
};
export const viewport: Viewport = { themeColor: "#0e0c0a", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}
