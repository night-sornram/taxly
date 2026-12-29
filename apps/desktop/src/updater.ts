import { useSyncExternalStore } from "react";
import { isDesktop } from "./api";

export type UpdatePhase =
  | "idle"
  | "checking"
  | "available"
  | "downloading"
  | "ready"
  | "permission_needed"
  | "up_to_date"
  | "error";

export interface UpdateState {
  supported: boolean;
  kind: "android" | "pwa" | "none";
  phase: UpdatePhase;
  currentVersion: string;
  latestVersion: string;
  progress: number;
  error: string;
  dismissedKey: string;
}

interface AndroidBridge {
  getState: () => string;
  checkForUpdate: (manual: boolean) => void;
  startUpdate: () => void;
}

declare global {
  interface Window {
    __TAXLY_ANDROID__?: AndroidBridge;
  }
}

const DEFAULT_STATE: UpdateState = {
  supported: false,
  kind: "none",
  phase: "idle",
  currentVersion: "",
  latestVersion: "",
  progress: 0,
  error: "",
  dismissedKey: "",
};

let state: UpdateState = { ...DEFAULT_STATE };
const listeners = new Set<() => void>();
let initialized = false;
let swRegistration: ServiceWorkerRegistration | null = null;
let waitingWorker: ServiceWorker | null = null;
let lastSwCheckAt = 0;

function emit(patch: Partial<UpdateState>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

export function isUserEditing(): boolean {
  if (typeof document === "undefined") return false;
  if (document.querySelector("dialog[open]")) return true;
  const active = document.activeElement;
  if (!active || active === document.body) return false;
  return active.matches('input, textarea, select, [contenteditable="true"]');
}

function parseAndroidPayload(raw: unknown): Partial<UpdateState> | null {
  try {
    const data = (typeof raw === "string" ? JSON.parse(raw) : raw) as Record<string, unknown>;
    if (!data || typeof data !== "object") return null;
    const phase = (data.phase as UpdatePhase) || "idle";
    return {
      supported: true,
      kind: "android",
      phase,
      currentVersion: typeof data.currentVersion === "string" ? data.currentVersion : "",
      latestVersion: typeof data.latestVersion === "string" ? data.latestVersion : "",
      progress: typeof data.progress === "number" ? data.progress : 0,
      error: typeof data.error === "string" ? data.error : "",
    };
  } catch {
    return null;
  }
}

function tryPromoteWaitingWorker(force = false) {
  if (!waitingWorker) return;
  if (!force && isUserEditing()) {
    emit({
      supported: true,
      kind: "pwa",
      phase: "ready",
      latestVersion: "รุ่นใหม่",
      progress: 100,
      error: "",
    });
    return;
  }
  waitingWorker.postMessage("SKIP_WAITING");
}

function watchWaitingWorker(worker: ServiceWorker) {
  waitingWorker = worker;
  tryPromoteWaitingWorker(false);
}

export function initAutoUpdater() {
  if (initialized || typeof window === "undefined") return;
  initialized = true;

  const bridge = window.__TAXLY_ANDROID__;
  if (bridge) {
    const initial = parseAndroidPayload(bridge.getState());
    if (initial) emit(initial);
    else emit({ supported: true, kind: "android" });

    window.addEventListener("taxly-android-update", (event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      const parsed = parseAndroidPayload(detail);
      if (parsed) emit(parsed);
    });

    window.setTimeout(() => {
      try {
        bridge.checkForUpdate(false);
      } catch {
        // Ignore bridge transient errors.
      }
    }, 2000);

    window.addEventListener("online", () => {
      try {
        bridge.checkForUpdate(false);
      } catch {
        // Ignore bridge transient errors.
      }
    });
    return;
  }

  if (import.meta.env.PROD && !isDesktop() && "serviceWorker" in navigator) {
    emit({ supported: true, kind: "pwa", phase: "idle" });
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloading = false;

    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController || reloading) return;
      reloading = true;
      window.location.reload();
    });

    // When a modal closes or focus leaves an input, apply any queued PWA update automatically.
    window.addEventListener(
      "focusout",
      () => {
        if (waitingWorker) {
          window.setTimeout(() => tryPromoteWaitingWorker(false), 150);
        }
      },
      true,
    );

    const checkSw = (force = false) => {
      const now = Date.now();
      if (!force && now - lastSwCheckAt < 5 * 60 * 1000) return;
      lastSwCheckAt = now;
      if (swRegistration) {
        void swRegistration.update().catch(() => {});
      }
    };

    const register = () => {
      void navigator.serviceWorker
        .register("/sw.js", { updateViaCache: "none" })
        .then((reg) => {
          swRegistration = reg;
          if (reg.waiting && navigator.serviceWorker.controller) {
            watchWaitingWorker(reg.waiting);
          }
          reg.addEventListener("updatefound", () => {
            const installing = reg.installing;
            if (!installing) return;
            installing.addEventListener("statechange", () => {
              if (installing.state === "installed" && navigator.serviceWorker.controller) {
                watchWaitingWorker(installing);
              }
            });
          });
        })
        .catch(() => {});
    };

    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") checkSw(false);
    });
    window.addEventListener("online", () => checkSw(true));
    window.setInterval(() => checkSw(false), 30 * 60 * 1000);
  }
}

export function checkForAppUpdate() {
  const bridge = typeof window !== "undefined" ? window.__TAXLY_ANDROID__ : undefined;
  if (bridge) {
    emit({ dismissedKey: "" });
    bridge.checkForUpdate(true);
    return;
  }
  if (swRegistration) {
    emit({ phase: "checking", error: "", dismissedKey: "" });
    void swRegistration
      .update()
      .then(() => {
        if (swRegistration?.waiting && navigator.serviceWorker.controller) {
          watchWaitingWorker(swRegistration.waiting);
        } else if (!waitingWorker) {
          emit({ phase: "up_to_date" });
        }
      })
      .catch(() => {
        emit({ phase: "error", error: "ตรวจสอบอัปเดตไม่สำเร็จ กรุณาลองใหม่เมื่อออนไลน์" });
      });
  }
}

export function applyAppUpdate() {
  const bridge = typeof window !== "undefined" ? window.__TAXLY_ANDROID__ : undefined;
  if (bridge) {
    bridge.startUpdate();
    return;
  }
  if (waitingWorker) {
    tryPromoteWaitingWorker(true);
  }
}

export function dismissAppUpdate() {
  const key = `${state.kind}:${state.latestVersion || state.phase}`;
  emit({ dismissedKey: key });
}

export function resetUpdaterForTests() {
  state = { ...DEFAULT_STATE };
  initialized = false;
  swRegistration = null;
  waitingWorker = null;
  lastSwCheckAt = 0;
  listeners.clear();
}

export function useAppUpdater() {
  const snapshot = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
    () => DEFAULT_STATE,
  );
  const currentKey = `${snapshot.kind}:${snapshot.latestVersion || snapshot.phase}`;
  const visible =
    snapshot.supported &&
    snapshot.dismissedKey !== currentKey &&
    (snapshot.phase === "available" ||
      snapshot.phase === "downloading" ||
      snapshot.phase === "ready" ||
      snapshot.phase === "permission_needed");

  return {
    ...snapshot,
    visible,
    checkNow: checkForAppUpdate,
    applyUpdate: applyAppUpdate,
    dismiss: dismissAppUpdate,
  };
}
