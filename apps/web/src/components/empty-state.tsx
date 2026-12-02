export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-[12px] border border-dashed border-border bg-white px-6 py-16 text-center" data-testid="empty-state">
      <p className="text-base font-medium text-foreground">{title}</p>
      <p className="mx-auto mt-2 max-w-md text-sm leading-5 text-muted-foreground">{body}</p>
    </div>
  );
}
