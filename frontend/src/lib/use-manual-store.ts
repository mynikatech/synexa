"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { initialProviders } from "./manual";
import { loadStore, manualKey, type ManualStore } from "./manual-storage";
import { inventoryLegacy, openManualRepository, readIndexedRecovery, type ManualRepository } from "./manual-repository";

export type SaveState = "loading" | "migrating" | "saved" | "saving" | "error" | "legacy-read-only";

/** Coalesces keystrokes, serializes commits, and retains unsaved text in memory on failure. */
export function useManualStore() {
  const [store, setStore] = useState<ManualStore | null>(null);
  const [state, setState] = useState<SaveState>("loading");
  const [error, setError] = useState("");
  const [report, setReport] = useState("");
  const repo = useRef<ManualRepository | null>(null);
  const current = useRef<ManualStore | null>(null);
  const committed = useRef<ManualStore | null>(null);
  const busy = useRef(false);
  const dirty = useRef(false);
  const failed = useRef(false);
  const mounted = useRef(false);

  const pump = useCallback(async () => {
    if (busy.current || failed.current || !repo.current || !committed.current) return;
    busy.current = true;
    while (dirty.current && current.current && repo.current && committed.current) {
      dirty.current = false;
      const snapshot = current.current;
      try {
        const saved = await repo.current.save({ ...snapshot, version: committed.current.version });
        committed.current = saved;
        if (current.current === snapshot) { current.current = saved; if (mounted.current) setStore(saved); }
        else if (current.current) { current.current = { ...current.current, version: saved.version }; dirty.current = true; if (mounted.current) setStore(current.current); }
      } catch (e) {
        dirty.current = true; failed.current = true;
        if (mounted.current) { setState("error"); setError(`${e instanceof Error ? e.message : "IndexedDB save failed."} Changes remain in this tab only. Export the unsaved backup before reloading.`); }
        break;
      }
    }
    busy.current = false;
    if (!failed.current && mounted.current) { setState("saved"); setError(""); }
  }, []);

  useEffect(() => {
    let disposed = false; mounted.current = true; setState("migrating");
    (async () => {
      try {
        const opened = await openManualRepository({ factory: indexedDB, storage: localStorage, providers: initialProviders });
        if (disposed) { opened.repository.close(); return; }
        repo.current = opened.repository;
        const loaded = await opened.repository.load();
        if (disposed) { opened.repository.close(); return; }
        const inventory = opened.inventory.councils.map(c => `${c.reference}: ${c.status}, ${c.responses} responses`).join("; ");
        current.current = loaded; committed.current = loaded; setStore(loaded); setState("saved"); setReport(opened.migrated ? `Storage verified: ${opened.inventory.councils.length} legacy council(s) copied; original localStorage retained.${inventory ? ` Inventory: ${inventory}.` : ""}` : `IndexedDB storage opened; original localStorage retained.${inventory ? ` Legacy inventory: ${inventory}.` : ""}`);
      } catch (e) {
        if (disposed) return;
        setError(`${e instanceof Error ? e.message : "IndexedDB unavailable."} The legacy data has not been changed. Export the legacy backup and resolve the storage issue before retrying.`);
        try { const existing = await readIndexedRecovery(indexedDB); if (disposed) return; if (existing) { current.current = existing; setStore(existing); setState("legacy-read-only"); setReport("Showing the committed IndexedDB copy for recovery; editing is disabled."); return; } } catch { /* Try the untouched legacy source next. */ }
        try { const raw = localStorage.getItem(manualKey); if (inventoryLegacy(raw).errors.length) throw new Error("Invalid legacy data"); const legacy = loadStore(localStorage, initialProviders); if (disposed) return; current.current = legacy; setStore(legacy); setState("legacy-read-only"); setReport("Showing the original legacy copy for recovery; editing is disabled."); }
        catch { if (!disposed) setState("error"); }
      }
    })();
    return () => { disposed = true; mounted.current = false; repo.current?.close(); repo.current = null; };
  }, []);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty.current || busy.current || failed.current) { event.preventDefault(); event.returnValue = ""; } };
    window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const persist = useCallback((next: ManualStore) => {
    if (!repo.current || failed.current || !committed.current) return false;
    current.current = next; setStore(next); dirty.current = true; setState("saving"); void pump(); return true;
  }, [pump]);
  const retry = useCallback(() => { if (repo.current && dirty.current) { failed.current = false; setError(""); setState("saving"); void pump(); } else window.location.reload(); }, [pump]);
  const legacyBackup = useCallback(() => { try { return localStorage.getItem(manualKey); } catch { return null; } }, []);
  return { store, state, error, report, persist, retry, legacyBackup, saved: state === "saved" };
}
