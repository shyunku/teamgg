export type PageId = "home" | "live" | "custom" | "stats" | "settings";

const menu: { id: PageId; label: string }[] = [
  { id: "home", label: "홈" },
  { id: "live", label: "LIVE" },
  { id: "custom", label: "내전" },
  { id: "stats", label: "챔피언 통계" },
];

interface MenuBarProps {
  page: PageId;
  connected: boolean;
  onSelect: (page: PageId) => void;
}

export default function MenuBar({ page, connected, onSelect }: MenuBarProps) {
  return (
    <nav className="menubar">
      <div className="menubar-inner">
        {menu.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            className={`tab${page === id ? " on" : ""}${id === "live" ? " live-tab" : ""}`}
            data-page={id}
            aria-current={page === id ? "page" : undefined}
            onClick={() => onSelect(id)}
          >
            {label}
            {id === "live" && connected && <span className="live" aria-label="클라이언트 연결됨" />}
          </button>
        ))}
      </div>
    </nav>
  );
}
