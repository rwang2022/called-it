import Link from "next/link";
import { Logo } from "@/components/ui/logo";
import { VoidTicket } from "@/components/ui/void-ticket";

/** Unknown URL outside the app shell: full-screen, with the logo as the way back. */
export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4 py-12">
      <Link href="/home" className="mb-10 animate-fade">
        <Logo />
      </Link>
      <VoidTicket />
    </div>
  );
}
