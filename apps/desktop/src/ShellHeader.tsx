import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Brand } from "./components";
import AreaSwitcher from "./AreaSwitcher";

type Tab<V extends string> = { id: V; label: string; short?: string; icon: LucideIcon };

/** Shared green app bar: brand, area switch, tools, then the section tabs. */
export default function ShellHeader<V extends string>({
  area,
  onSwitchArea,
  tabs,
  view,
  onNavigate,
  label,
  quickAction,
  children,
}: {
  area: "tax" | "ledger";
  onSwitchArea?: () => void;
  tabs: readonly Tab<V>[];
  view: string;
  onNavigate: (view: V) => void;
  label: string;
  quickAction?: { label: string; short: string; icon: LucideIcon; onClick: () => void };
  children: ReactNode;
}) {
  return (
    <header className="tx-header">
      <div className="tx-header-bar">
        <Brand />
        {onSwitchArea && <AreaSwitcher area={area} onSwitch={onSwitchArea} />}
        <div className="tx-tools">{children}</div>
      </div>
      {quickAction && (
        <button
          type="button"
          className="tx-rail-action"
          aria-label={quickAction.label}
          onClick={quickAction.onClick}
        >
          <quickAction.icon size={18} aria-hidden="true" />
          <span aria-hidden="true">{quickAction.short}</span>
        </button>
      )}
      <nav className="tx-tabs" aria-label={label}>
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-label={item.label}
            aria-current={view === item.id ? "page" : undefined}
            className={view === item.id ? "active" : ""}
            onClick={() => onNavigate(item.id)}
          >
            <item.icon size={18} aria-hidden="true" />
            <span className="tx-tab-full">{item.label}</span>
            <span className="tx-tab-short" aria-hidden="true">
              {item.short ?? item.label}
            </span>
          </button>
        ))}
      </nav>
    </header>
  );
}
