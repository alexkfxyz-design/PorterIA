import Experience from "@/components/Experience";

export default function Home() {
  return <Experience waNumber={process.env.NEXT_PUBLIC_WHATSAPP_NUMBER} />;
}
