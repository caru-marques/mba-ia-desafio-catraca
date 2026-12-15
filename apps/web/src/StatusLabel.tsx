const LABELS: Record<string, string> = {
  draft: 'rascunho',
  published: 'publicado',
  cancelled: 'cancelado',
};

export function StatusLabel({ status }: { status: string }) {
  return <span className={`status status-${status}`}>{LABELS[status] ?? status}</span>;
}
