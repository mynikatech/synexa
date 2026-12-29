import { describe, expect, it, vi } from "vitest";
import { IDBFactory, IDBObjectStore } from "fake-indexeddb";
import { emptyResponse, initialProviders, newManual, participant, validateManual, type ManualCouncil } from "./manual";
import { manualKey, type ManualStore } from "./manual-storage";
import { inventoryLegacy, openManualRepository, readIndexedRecovery } from "./manual-repository";

// Synthetic data only: no private council content is included in these fixtures.
function fixture(): ManualStore {
  const a = newManual("SYN-000001"), b = newManual("SYN-000002");
  a.title = "Synthetic completed council"; a.topic = "Synthetic topic A"; a.status = "COMPLETED"; a.completedAt = "2026-01-02T00:00:00.000Z";
  const p = a.participants[0];
  a.responses = [{ ...emptyResponse(p.id, 1, "Synthetic provider", "Model A"), draft: "Answer | one\n|---|---|", submitted: "Answer | one\n|---|---|", status: "SUBMITTED", generatedPrompt: "Generated prompt", actualPrompt: "Edited prompt", promptEdit: "Edited prompt", submittedAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-02T00:00:00.000Z", sourceUrl: "https://example.test/", editorialNotes: "Synthetic note", verificationNotes: "Synthetic verification", revisions: [{ text: "Old response", prompt: "Old prompt", generatedPrompt: "Old generated", submittedAt: "2025-12-31T00:00:00.000Z", revision: 1 }] }];
  a.moderator = { ...emptyResponse("moderator", 0), submitted: "Synthetic assessment", draft: "Synthetic assessment", status: "SUBMITTED" };
  b.title = "Synthetic paused council"; b.topic = "Synthetic topic B"; b.status = "PAUSED"; b.pausedFrom = "IN_DISCUSSION"; b.currentRound = 2; b.currentParticipant = b.participants[1].id;
  return { schema: 1, version: 14, sequence: 2, councils: [a, b], providers: structuredClone(initialProviders) };
}
function editableFixture() { const f = fixture(); f.councils[0].status = "UNDER_REVIEW"; f.councils[0].completedAt = ""; return f; }
function source(raw: string | null) { return { getItem: (key: string) => key === manualKey ? raw : null }; }
function open(factory: IDBFactory, raw: string | null, name = "test") { return openManualRepository({ factory, storage: source(raw), providers: initialProviders, name }); }

describe("legacy inventory", () => {
  it("is read-only and reports records without including response text", () => { const raw = JSON.stringify(fixture()); const i = inventoryLegacy(raw); expect(i.errors).toEqual([]); expect(i.councils.map(c => c.reference)).toEqual(["SYN-000001", "SYN-000002"]); expect(JSON.stringify(i)).not.toContain("Old response"); expect(raw).toBe(JSON.stringify(JSON.parse(raw))); });
  it("rejects malformed data and duplicate references and responses", () => { expect(inventoryLegacy("{").errors).not.toHaveLength(0); const f = fixture(); f.councils[1].reference = f.councils[0].reference; expect(inventoryLegacy(JSON.stringify(f)).errors.join()).toMatch(/Duplicate/); const g = fixture(); g.councils[0].responses.push(structuredClone(g.councils[0].responses[0])); expect(inventoryLegacy(JSON.stringify(g)).errors.join()).toMatch(/duplicate response/); });
});
describe("migration and repository", () => {
  it("migrates all fields and verifies readback without writing legacy data", async () => { const f = fixture(), raw = JSON.stringify(f), factory = new IDBFactory(); const storage = { getItem: () => raw, setItem: () => { throw new Error("Legacy write attempted"); } }; const { repository, migrated } = await openManualRepository({ factory, storage, providers: initialProviders }); expect(migrated).toBe(true); expect(await repository.load()).toEqual(f); expect(storage.getItem()).toBe(raw); repository.close(); });
  it("is idempotent after edits and does not restore old values", async () => { const raw = JSON.stringify(editableFixture()), factory = new IDBFactory(); const first = await open(factory, raw); const c = await first.repository.load(); c.councils[0].title = "Updated after migration"; const saved = await first.repository.save(c); first.repository.close(); const second = await open(factory, raw); expect(second.migrated).toBe(false); expect(await second.repository.load()).toEqual(saved); second.repository.close(); });
  it("serializes simultaneous first migrations without duplicating councils", async () => { const raw = JSON.stringify(fixture()), factory = new IDBFactory(); const [a, b] = await Promise.all([open(factory, raw), open(factory, raw)]); expect([a.migrated, b.migrated].sort()).toEqual([false, true]); expect((await a.repository.load()).councils).toHaveLength(2); a.repository.close(); b.repository.close(); });
  it("initializes an empty store with defaults and retains it on reopening", async () => { const factory = new IDBFactory(); const first = await open(factory, null); expect((await first.repository.load()).councils).toEqual([]); first.repository.close(); const second = await open(factory, null); expect(second.migrated).toBe(false); expect((await second.repository.load()).providers).toEqual(initialProviders); second.repository.close(); });
  it("saves an incomplete draft without normalizing or discarding its values", async () => { const factory = new IDBFactory(); const { repository } = await open(factory, null); const store = await repository.load(); const draft = newManual("SYN-000001"); draft.rounds = 0; draft.wordLimit = 0; store.sequence = 1; store.councils.push(draft); await repository.save(store); const loaded = await repository.load(); expect(loaded.councils[0].rounds).toBe(0); expect(loaded.councils[0].wordLimit).toBe(0); repository.close(); });
  it("aborts an interrupted migration and permits a clean retry", async () => { const raw = JSON.stringify(fixture()), factory = new IDBFactory(); let reads = 0; const storage = { getItem: () => ++reads === 1 ? raw : "changed" }; await expect(openManualRepository({ factory, storage, providers: initialProviders })).rejects.toThrow(/verification failed|changed during migration/i); const retry = await open(factory, raw); expect(retry.migrated).toBe(true); expect(await retry.repository.load()).toEqual(JSON.parse(raw)); retry.repository.close(); });
  it("detects changed legacy data and leaves IndexedDB and legacy intact", async () => { const raw = JSON.stringify(fixture()), factory = new IDBFactory(); const first = await open(factory, raw); first.repository.close(); const changed = JSON.parse(raw); changed.councils[0].title = "Changed outside IndexedDB"; await expect(open(factory, JSON.stringify(changed))).rejects.toThrow(/changed since migration/); const again = await open(factory, raw); expect(await again.repository.load()).toEqual(JSON.parse(raw)); again.repository.close(); });
  it("blocks writes when an older tab changes legacy data after initialization", async () => { const raw = JSON.stringify(fixture()), factory = new IDBFactory(); let value = raw; const { repository } = await openManualRepository({ factory, storage: { getItem: () => value }, providers: initialProviders }); const snapshot = await repository.load(); value = JSON.stringify({ ...fixture(), version: 99 }); await expect(repository.save(snapshot)).rejects.toThrow(/Legacy localStorage changed/); expect(await repository.load()).toEqual(JSON.parse(raw)); repository.close(); });
  it("makes the committed database available read-only when the legacy source changes", async () => { const raw = JSON.stringify(editableFixture()), factory = new IDBFactory(); const first = await open(factory, raw); const current = await first.repository.load(); current.councils[0].title = "Latest committed"; await first.repository.save(current); first.repository.close(); await expect(open(factory, "null")).rejects.toThrow(); expect((await readIndexedRecovery(factory, "test"))?.councils[0].title).toBe("Latest committed"); });
  it("preserves unknown legacy fields and does not infer provenance", async () => { const f = fixture(); const c = f.councils[0] as ManualCouncil & { legacyExtra: unknown }; c.legacyExtra = { futureField: ["unknown", 3] }; const raw = JSON.stringify(f), factory = new IDBFactory(); const { repository } = await open(factory, raw); expect(await repository.load()).toEqual(JSON.parse(raw)); repository.close(); });
  it("serializes concurrent writers and rejects a stale snapshot", async () => { const raw = JSON.stringify(editableFixture()), factory = new IDBFactory(); const one = await open(factory, raw), two = await open(factory, raw); const a = await one.repository.load(), b = await two.repository.load(); a.councils[0].title = "First"; b.councils[0].title = "Second"; const results = await Promise.allSettled([one.repository.save(a), two.repository.save(b)]); expect(results.filter(x => x.status === "fulfilled")).toHaveLength(1); expect(results.filter(x => x.status === "rejected")).toHaveLength(1); expect(["First", "Second"]).toContain((await one.repository.load()).councils[0].title); one.repository.close(); two.repository.close(); });
  it("rejects duplicate records and accidental deletion without partial writes", async () => { const raw = JSON.stringify(fixture()), factory = new IDBFactory(); const { repository } = await open(factory, raw); const initial = await repository.load(); const missing = { ...initial, councils: initial.councils.slice(1) }; await expect(repository.save(missing)).rejects.toThrow(/remove existing/); const duplicate = { ...initial, councils: [...initial.councils, structuredClone(initial.councils[0])] }; await expect(repository.save(duplicate)).rejects.toThrow(/Duplicate/); expect(await repository.load()).toEqual(initial); repository.close(); });
  it("propagates storage access and unavailable database failures", async () => { const factory = new IDBFactory(); await expect(openManualRepository({ factory, storage: { getItem: () => { throw new Error("denied"); } }, providers: initialProviders })).rejects.toThrow("denied"); const bad = { open: () => { throw new Error("unavailable"); } } as unknown as IDBFactory; await expect(openManualRepository({ factory: bad, storage: source(null), providers: initialProviders })).rejects.toThrow("unavailable"); });
  it("aborts a failed transaction and permits retry without losing committed data", async () => { const factory = new IDBFactory(), raw = JSON.stringify(editableFixture()); const { repository } = await open(factory, raw); const before = await repository.load(); const changed = structuredClone(before); changed.councils[0].title = "Unsaved"; const spy = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => { throw new DOMException("Quota exceeded", "QuotaExceededError"); }); try { await expect(repository.save(changed)).rejects.toThrow(/Quota/); } finally { spy.mockRestore(); } expect(await repository.load()).toEqual(before); expect((await repository.save(changed)).councils[0].title).toBe("Unsaved"); repository.close(); });
  it("refuses pre-existing orphan records rather than overwriting them", async () => { const factory = new IDBFactory(); const req = factory.open("orphan", 1); req.onupgradeneeded = () => { req.result.createObjectStore("meta", { keyPath: "key" }); req.result.createObjectStore("councils", { keyPath: "id" }); }; const db = await new Promise<IDBDatabase>((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); }); await new Promise<void>((resolve, reject) => { const tx = db.transaction("councils", "readwrite"); tx.objectStore("councils").put({ id: "orphan" } as ManualCouncil); tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error); }); db.close(); await expect(open(factory, null, "orphan")).rejects.toThrow(/without metadata/); });
});

describe("Indian provider catalogue upgrade", () => {
  const indianIds = ["sarvam", "krutrim", "hanooman", "bharatgpt"];
  function oldStore() {
    const store = fixture();
    store.providers = store.providers.filter(p => !indianIds.includes(p.id));
    store.providers[0] = { ...store.providers[0], enabled: false, model: "My model", url: "https://example.test/custom" };
    store.providers.push({ ...store.providers[1], id: "my-custom", name: "My custom AI", url: "https://example.test/chat" });
    for (const c of store.councils) c.providerSnapshot = structuredClone(store.providers);
    return store;
  }
  it("adds new providers automatically when opening an existing database, once only", async () => {
    const old = oldStore(), raw = JSON.stringify(old), factory = new IDBFactory();
    const first = await openManualRepository({ factory, storage: source(raw), providers: old.providers, name: "catalogue" });
    expect(await first.repository.load()).toEqual(old);
    first.repository.close();
    const [a, b] = await Promise.all([open(factory, raw, "catalogue"), open(factory, raw, "catalogue")]);
    const upgraded = await a.repository.load();
    expect(upgraded.version).toBe(old.version + 1);
    expect(upgraded.providers.slice(0, old.providers.length)).toEqual(old.providers);
    expect(upgraded.providers.slice(old.providers.length).map(p => p.id)).toEqual(indianIds);
    expect(upgraded.councils).toEqual(old.councils);
    expect(await b.repository.load()).toEqual(upgraded);
    const sarvam = upgraded.providers.find(p => p.id === "sarvam")!;
    sarvam.enabled = false; sarvam.model = "locally chosen";
    const saved = await a.repository.save(upgraded);
    a.repository.close(); b.repository.close();
    const later = await open(factory, raw, "catalogue");
    expect(await later.repository.load()).toEqual(saved);
    later.repository.close();
  });
  it("adds new catalogue entries after a verified legacy migration without rewriting the source", async () => {
    const old = oldStore(), raw = JSON.stringify(old);
    const { repository, migrated } = await open(new IDBFactory(), raw);
    expect(migrated).toBe(true);
    const updated = await repository.load();
    expect(updated.councils).toEqual(old.councils);
    expect(updated.providers.slice(0, old.providers.length)).toEqual(old.providers);
    expect(updated.providers.slice(old.providers.length).map(p => p.id)).toEqual(indianIds);
    expect(updated.sequence).toBe(old.sequence);
    expect(source(raw).getItem(manualKey)).toBe(raw);
    repository.close();
  });
  it("allows a six-participant council with Indian providers after manual access is configured", () => {
    const catalogue = structuredClone(initialProviders);
    catalogue.find(p => p.id === "krutrim")!.enabled = true;
    const c = newManual("SYN-000003", catalogue);
    c.title = "Independent council"; c.topic = "Compare different viewpoints";
    c.participants.push(participant("sarvam", 4), participant("krutrim", 5));
    expect(c.participants).toHaveLength(6);
    expect(validateManual(c)).toBeNull();
    expect(c.providerSnapshot.find(p => p.id === "sarvam")?.url).toBe("https://indus.sarvam.ai/");
    expect(initialProviders.find(p => p.id === "krutrim")?.enabled).toBe(false);
    c.participants[5].providerId = "hanooman";
    expect(validateManual(c)).toMatch(/enabled provider/);
  });
});
