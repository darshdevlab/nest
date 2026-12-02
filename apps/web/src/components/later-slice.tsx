import { AppShell, type NavHref } from "@/components/app-shell";
import { Card } from "@/components/ui/card";

export function LaterSlice({
  href,
  title,
}: {
  href: NavHref;
  title: string;
}) {
  return (
    <AppShell title={title} active={href}>
      <Card className="w-[1040px] gap-2 rounded-[12px] border border-border px-6 py-6 shadow-[0_1px_2px_#14142B14] ring-0">
        <h2 className="text-base leading-6 font-semibold text-foreground">
          {title}
        </h2>
        <p className="text-sm leading-5 text-muted-foreground">
          This screen is stubbed for the first slice. The agent run, sandbox
          and prod gate are not wired yet.
        </p>
      </Card>
    </AppShell>
  );
}
