import { VoidTicket } from "@/components/ui/void-ticket";

/** Missing bet or group inside the app: the shell already has the logo and nav, so just the ticket. */
export default function AppNotFound() {
  return (
    <div className="flex flex-col items-center py-6 sm:py-12">
      <VoidTicket />
    </div>
  );
}
