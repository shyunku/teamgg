interface PendingPageProps {
  title: string;
  description: string;
}

// Menu pages whose screens come in later subtasks (custom games #85.10, champion stats #85.9).
export default function PendingPage({ title, description }: PendingPageProps) {
  return (
    <div className="wrap">
      <div className="h2">{title}</div>
      <div className="muted">{description}</div>
      <div className="placeholder-box">{title} 화면을 준비하고 있습니다.</div>
    </div>
  );
}
