import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import UpdateBanner, { UpdateSettingsCard } from "./UpdateBanner";
import { initAutoUpdater, isUserEditing, resetUpdaterForTests } from "./updater";

describe("Android & PWA auto-updater", () => {
  afterEach(() => {
    resetUpdaterForTests();
    delete window.__TAXLY_ANDROID__;
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("tracks Android download progress, ready state, and triggers installation", () => {
    const checkForUpdate = vi.fn();
    const startUpdate = vi.fn();
    window.__TAXLY_ANDROID__ = {
      getState: () =>
        JSON.stringify({
          supported: true,
          kind: "android",
          phase: "idle",
          currentVersion: "0.1.1",
          latestVersion: "",
          progress: 0,
          error: "",
        }),
      checkForUpdate,
      startUpdate,
    };

    initAutoUpdater();
    render(
      <>
        <UpdateBanner />
        <UpdateSettingsCard />
      </>,
    );

    expect(screen.getByText(/อัปเดตแอปอัตโนมัติ · รุ่น 0.1.1/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ตรวจอัปเดต" }));
    expect(checkForUpdate).toHaveBeenCalledWith(true);

    act(() => {
      window.dispatchEvent(
        new CustomEvent("taxly-android-update", {
          detail: {
            phase: "downloading",
            currentVersion: "0.1.1",
            latestVersion: "0.1.1+14.abc1234",
            progress: 48,
            error: "",
          },
        }),
      );
    });
    expect(screen.getByText(/กำลังดาวน์โหลดอัปเดต \(0.1.1\+14.abc1234\) 48%/)).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(
        new CustomEvent("taxly-android-update", {
          detail: {
            phase: "ready",
            currentVersion: "0.1.1",
            latestVersion: "0.1.1+14.abc1234",
            progress: 100,
            error: "",
          },
        }),
      );
    });

    const installButtons = screen.getAllByRole("button", { name: "ติดตั้งตอนนี้" });
    expect(installButtons.length).toBeGreaterThan(0);
    fireEvent.click(installButtons[0]);
    expect(startUpdate).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "ซ่อนแจ้งเตือนอัปเดต" }));
    expect(screen.queryByText(/เสร็จแล้ว พร้อมติดตั้ง/)).not.toBeInTheDocument();
  });

  it("detects when the user is actively editing an input or open modal", () => {
    expect(isUserEditing()).toBe(false);
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    expect(isUserEditing()).toBe(true);
    input.blur();
    expect(isUserEditing()).toBe(false);

    const dialog = document.createElement("dialog");
    dialog.setAttribute("open", "");
    document.body.appendChild(dialog);
    expect(isUserEditing()).toBe(true);
  });
});
