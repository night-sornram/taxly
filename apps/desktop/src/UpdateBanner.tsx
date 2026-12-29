import { ArrowDownToLine, Check, RefreshCw, Sparkles, X } from "lucide-react";
import { Button } from "./components";
import { useAppUpdater } from "./updater";

export default function UpdateBanner() {
  const updater = useAppUpdater();
  if (!updater.visible) return null;

  const isDownloading = updater.phase === "downloading";
  const isPermission = updater.phase === "permission_needed";
  const versionText = updater.latestVersion ? ` (${updater.latestVersion})` : "";

  const title = isDownloading
    ? `กำลังดาวน์โหลดอัปเดต${versionText} ${updater.progress}%`
    : isPermission
      ? "อนุญาตการติดตั้งจาก Taxly เพื่ออัปเดตแอป"
      : updater.phase === "ready"
        ? updater.kind === "pwa"
          ? "มีอัปเดตใหม่ของ Taxly พร้อมใช้งาน"
          : `ดาวน์โหลด Taxly${versionText} เสร็จแล้ว พร้อมติดตั้ง`
        : `มีอัปเดตใหม่ของ Taxly${versionText}`;

  const actionLabel = isPermission
    ? "เปิดการตั้งค่า"
    : updater.phase === "ready"
      ? updater.kind === "pwa"
        ? "อัปเดตตอนนี้"
        : "ติดตั้งตอนนี้"
      : "อัปเดตตอนนี้";

  return (
    <aside className="update-banner" role="status" aria-live="polite">
      <div className="update-banner-main">
        <span className="update-banner-icon" aria-hidden="true">
          {isDownloading ? <ArrowDownToLine size={18} /> : <Sparkles size={18} />}
        </span>
        <div className="update-banner-text">
          <strong>{title}</strong>
          {isDownloading && (
            <div className="progress-track update-progress" aria-hidden="true">
              <span style={{ width: `${Math.max(4, updater.progress)}%` }} />
            </div>
          )}
        </div>
        {!isDownloading && (
          <Button onClick={updater.applyUpdate} className="update-banner-cta">
            {actionLabel}
          </Button>
        )}
        <button
          type="button"
          className="icon-button update-banner-close"
          aria-label="ซ่อนแจ้งเตือนอัปเดต"
          onClick={updater.dismiss}
        >
          <X size={16} />
        </button>
      </div>
    </aside>
  );
}

export function UpdateSettingsCard() {
  const updater = useAppUpdater();
  if (!updater.supported) return null;

  const checking = updater.phase === "checking";
  const downloading = updater.phase === "downloading";
  const actionable =
    updater.phase === "available" ||
    updater.phase === "ready" ||
    updater.phase === "permission_needed";

  const statusText =
    updater.phase === "checking"
      ? "กำลังตรวจสอบเวอร์ชันล่าสุด…"
      : updater.phase === "downloading"
        ? `กำลังดาวน์โหลดอัปเดต ${updater.latestVersion} (${updater.progress}%)`
        : updater.phase === "ready"
          ? updater.kind === "pwa"
            ? "ดาวน์โหลดรุ่นใหม่แล้ว พร้อมรีเฟรชเพื่อใช้งาน"
            : `ดาวน์โหลดเวอร์ชัน ${updater.latestVersion} แล้ว พร้อมติดตั้ง`
          : updater.phase === "available"
            ? `พบเวอร์ชันใหม่ ${updater.latestVersion}`
            : updater.phase === "permission_needed"
              ? "กรุณาอนุญาตการติดตั้งอัปเดตจาก Taxly ในการตั้งค่าระบบ"
              : updater.phase === "up_to_date"
                ? "คุณกำลังใช้เวอร์ชันล่าสุดแล้ว"
                : updater.phase === "error"
                  ? updater.error || "ตรวจสอบอัปเดตไม่สำเร็จ"
                  : "ตรวจและดาวน์โหลดอัปเดตใหม่อัตโนมัติเมื่อออนไลน์";

  return (
    <section className="card update-card" aria-label="การอัปเดตแอป">
      <div className="update-card-body">
        <span className="soft-icon" aria-hidden="true">
          {updater.phase === "up_to_date" ? <Check size={20} /> : <RefreshCw size={20} />}
        </span>
        <div>
          <h2>
            อัปเดตแอปอัตโนมัติ
            {updater.currentVersion ? ` · รุ่น ${updater.currentVersion}` : ""}
          </h2>
          <p role="status">{statusText}</p>
        </div>
      </div>
      {actionable ? (
        <Button onClick={updater.applyUpdate}>
          <ArrowDownToLine size={16} />
          {updater.phase === "permission_needed"
            ? "เปิดการตั้งค่า"
            : updater.phase === "ready" && updater.kind === "android"
              ? "ติดตั้งตอนนี้"
              : "อัปเดตตอนนี้"}
        </Button>
      ) : (
        <Button variant="secondary" disabled={checking || downloading} onClick={updater.checkNow}>
          <RefreshCw size={15} className={checking ? "spin" : ""} />
          {checking ? "กำลังตรวจ…" : downloading ? `${updater.progress}%` : "ตรวจอัปเดต"}
        </Button>
      )}
    </section>
  );
}
