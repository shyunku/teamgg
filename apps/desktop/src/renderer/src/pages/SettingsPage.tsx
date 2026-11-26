import type { AppSettings } from "../../../shared/ipc";

interface SettingsPageProps {
  settings: AppSettings | null;
  onChange: (patch: Partial<AppSettings>) => void;
}

const options: { key: keyof AppSettings; label: string; description: string }[] = [
  { key: "closeToTray", label: "창을 닫으면 트레이로 숨기기", description: "창 닫기(✕)를 눌러도 앱은 트레이에서 계속 실행됩니다." },
  { key: "showOnChampSelect", label: "챔피언 선택이 시작되면 창 띄우기", description: "트레이로 숨겨 둔 상태에서도 앞으로 나옵니다." },
];

export default function SettingsPage({ settings, onChange }: SettingsPageProps) {
  return (
    <div className="wrap narrow">
      <div className="h2">설정</div>
      <div className="card set">
        {options.map((option) => (
          <label key={option.key} className="line">
            <div>
              {option.label}
              <small>{option.description}</small>
            </div>
            <input
              type="checkbox"
              role="switch"
              className="sw"
              disabled={!settings}
              checked={settings?.[option.key] ?? false}
              onChange={(event) => onChange({ [option.key]: event.currentTarget.checked })}
            />
          </label>
        ))}
      </div>
    </div>
  );
}
