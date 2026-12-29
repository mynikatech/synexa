import { importJson, manualKey, type ManualStore } from "./manual-storage";
import { isTerminal, mergeProviderCatalogue, type ManualCouncil, type Provider } from "./manual";
import { assertEvidenceTransition } from "./evidence";
import { assertAppendOnly, validateProvenance } from "./provenance";

/** Schema 1 stores each legacy council verbatim. The repository revision is separate
 * from the legacy council schema and is incremented atomically for each write. */
export const databaseName = "synexa-manual";
export const databaseVersion = 1;
type Meta = { key: "state"; schema: 1; version: number; sequence: number; providers: Provider[]; order: string[]; legacySource: string | null };
export type Inventory = { present: boolean; schema: number | null; version: number | null; sequence: number | null; councils: { id: string; reference: string; status: string; responses: number }[]; providers: number; errors: string[] };
export interface ManualRepository { load(): Promise<ManualStore>; save(next: ManualStore): Promise<ManualStore>; close(): void; }

export function inventoryLegacy(raw: string | null): Inventory {
  const result: Inventory = { present: raw !== null, schema: null, version: null, sequence: null, councils: [], providers: 0, errors: [] };
  if (raw === null) return result;
  try {
    const data = JSON.parse(raw);
    result.schema = data?.schema ?? null; result.version = data?.version ?? null; result.sequence = data?.sequence ?? null;
    if (data?.schema !== 1 || !Number.isSafeInteger(data.version) || data.version < 0 || !Number.isSafeInteger(data.sequence) || data.sequence < 0 || !Array.isArray(data.councils) || !Array.isArray(data.providers)) throw new Error("Unsupported or malformed legacy store envelope.");
    result.providers = data.providers.length;
    const ids = new Set<string>(), refs = new Set<string>(), providerIds = new Set<string>();
    for (const provider of data.providers) {
      if (!provider || typeof provider.id !== "string" || !provider.id || providerIds.has(provider.id) || typeof provider.name !== "string" || typeof provider.url !== "string" || typeof provider.enabled !== "boolean" || typeof provider.defaultMode !== "string" || typeof provider.model !== "string" || typeof provider.color !== "string" || typeof provider.initials !== "string") throw new Error("Malformed or duplicate provider in legacy store.");
      providerIds.add(provider.id);
    }
    for (const candidate of data.councils) {
      // A draft can temporarily contain an out-of-range round count while the
      // administrator edits a number field. Keep the original value intact;
      // starting a council remains guarded by the domain validator.
      const probe = candidate?.status === "DRAFT" && Number.isInteger(candidate.rounds) ? { ...candidate, rounds: Math.max(1, Math.min(5, candidate.rounds)) } : candidate;
      importJson(JSON.stringify({ format: "synexa-manual-council", schema: 1, council: probe }));
      const c = candidate as ManualCouncil;
      if (!c.id || !c.reference || ids.has(c.id) || refs.has(c.reference)) throw new Error("Duplicate or missing council ID/reference in legacy store.");
      ids.add(c.id); refs.add(c.reference);
      const participantIds = new Set<string>();
      for (const p of c.participants) { if (!p.id || participantIds.has(p.id)) throw new Error(`Duplicate or missing participant ID in ${c.reference}.`); participantIds.add(p.id); }
      const responseKeys = new Set<string>();
      const responseStatuses = ["NOT_STARTED", "PROMPT_COPIED", "DRAFT_SAVED", "SUBMITTED", "NEEDS_REVIEW"];
      for (const r of [...c.responses, c.moderator]) {
        validateProvenance(r);
        if (!responseStatuses.includes(r.status) || r.revisions.some(v => !v || typeof v.text !== "string" || typeof v.prompt !== "string" || typeof v.generatedPrompt !== "string" || typeof v.submittedAt !== "string" || !Number.isInteger(v.revision))) throw new Error(`Invalid response or revision in ${c.reference}.`);
        if (r === c.moderator) continue;
        const key = `${r.round}:${r.participantId}`; if (!participantIds.has(r.participantId) || r.round < 1 || r.round > c.rounds || responseKeys.has(key)) throw new Error(`Invalid or duplicate response in ${c.reference}.`); responseKeys.add(key);
      }
      result.councils.push({ id: c.id, reference: c.reference, status: c.status, responses: c.responses.length });
    }
  } catch (error) { result.errors.push(error instanceof Error ? error.message : "Cannot parse legacy store."); }
  return result;
}

function request<T>(req: IDBRequest<T>): Promise<T> { return new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error || new Error("IndexedDB request failed.")); }); }
function completion(tx: IDBTransaction): Promise<void> { return new Promise((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted.")); tx.onerror = () => {}; }); }
function canonical(value: unknown): unknown { if (Array.isArray(value)) return value.map(canonical); if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, canonical(v)])); return value; }
function same(a: unknown, b: unknown) { return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b)); }
function assertStore(store: ManualStore) { const inventory = inventoryLegacy(JSON.stringify(store)); if (inventory.errors.length) throw new Error(`Store validation failed: ${inventory.errors.join(" ")}`); }
async function run<T>(db: IDBDatabase, mode: IDBTransactionMode, work: (tx: IDBTransaction) => Promise<T>): Promise<T> {
  const tx = db.transaction(["meta", "councils"], mode); const done = completion(tx);
  try { const result = await work(tx); await done; return result; } catch (error) { try { tx.abort(); } catch { /* Already aborted or committed. */ } await done.catch(() => {}); throw error; }
}
function openDatabase(factory: IDBFactory, name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => { const req = factory.open(name, databaseVersion); let blocked = false;
    req.onupgradeneeded = () => { const db = req.result; if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "key" }); if (!db.objectStoreNames.contains("councils")) db.createObjectStore("councils", { keyPath: "id" }); };
    req.onblocked = () => { blocked = true; reject(new Error("IndexedDB upgrade is blocked by another tab. Close other SYNEXA tabs and retry.")); };
    req.onerror = () => reject(req.error || new Error("Cannot open IndexedDB."));
    req.onsuccess = () => { if (blocked) { req.result.close(); return; } req.result.onversionchange = () => req.result.close(); resolve(req.result); };
  });
}
async function readStore(tx: IDBTransaction): Promise<ManualStore | null> {
  const meta = await request(tx.objectStore("meta").get("state")) as Meta | undefined;
  if (!meta) return null;
  if (meta.schema !== 1 || !Number.isSafeInteger(meta.version) || !Number.isSafeInteger(meta.sequence) || !Array.isArray(meta.providers) || !Array.isArray(meta.order)) throw new Error("IndexedDB metadata is damaged or unsupported.");
  const rows = await request(tx.objectStore("councils").getAll()) as ManualCouncil[];
  const byId = new Map(rows.map(c => [c.id, c]));
  if (rows.length !== meta.order.length || new Set(meta.order).size !== meta.order.length || meta.order.some(id => !byId.has(id))) throw new Error("IndexedDB council index does not match stored records.");
  const store: ManualStore = { schema: 1, version: meta.version, sequence: meta.sequence, providers: meta.providers, councils: meta.order.map(id => byId.get(id)!) };
  assertStore(store); return store;
}
export async function openManualRepository(options: { factory: IDBFactory; storage: Pick<Storage, "getItem">; providers: Provider[]; name?: string }): Promise<{ repository: ManualRepository; inventory: Inventory; migrated: boolean }> {
  const { factory, storage, providers } = options;
  const raw = storage.getItem(manualKey);
  const inventory = inventoryLegacy(raw);
  if (inventory.errors.length) throw new Error(`Legacy inventory failed: ${inventory.errors.join(" ")} The original localStorage data was not changed.`);
  const legacy: ManualStore = raw === null ? { schema: 1, version: 0, sequence: 0, councils: [], providers } : JSON.parse(raw);
  assertStore(legacy);
  const db = await openDatabase(factory, options.name || databaseName);
  try {
    const migrated = await run(db, "readwrite", async tx => {
      const meta = await request(tx.objectStore("meta").get("state")) as Meta | undefined;
      if (meta) { if (meta.legacySource !== raw) throw new Error("Legacy localStorage has changed since migration. Automatic migration is paused to avoid overwriting either copy; export the available recovery copies before resolving the conflict."); await readStore(tx); return false; }
      if ((await request(tx.objectStore("councils").count())) !== 0) throw new Error("Incomplete IndexedDB data exists without metadata. No records were overwritten.");
      for (const council of legacy.councils) await request(tx.objectStore("councils").add(council));
      const next: Meta = { key: "state", schema: 1, version: legacy.version, sequence: legacy.sequence, providers: legacy.providers, order: legacy.councils.map(c => c.id), legacySource: raw };
      await request(tx.objectStore("meta").add(next));
      const actual = await readStore(tx);
      const storedMeta = await request(tx.objectStore("meta").get("state"));
      if (!same(actual, legacy) || !same(storedMeta, next) || storage.getItem(manualKey) !== raw) throw new Error("Migration verification failed or legacy data changed during migration. Transaction aborted.");
      return true;
    });
    if (storage.getItem(manualKey) !== raw) throw new Error("Legacy localStorage changed during initialization. Both copies were retained; export recovery data before proceeding.");
    // Add new built-in providers after verifying the original migration.
    // Update only metadata in a serialized transaction; council snapshots stay verbatim.
    await run(db, "readwrite", async tx => {
      const current = await readStore(tx);
      const meta = await request(tx.objectStore("meta").get("state")) as Meta;
      if (!current || storage.getItem(manualKey) !== meta.legacySource) throw new Error("Legacy localStorage changed during catalogue initialization.");
      const catalogue = mergeProviderCatalogue(current.providers, providers);
      if (catalogue.length === current.providers.length) return;
      const next = { ...meta, providers: catalogue, version: meta.version + 1 };
      await request(tx.objectStore("meta").put(next));
      if (!same(await readStore(tx), { ...current, providers: catalogue, version: next.version })) throw new Error("Provider catalogue update verification failed. Transaction aborted.");
    });
    const repository: ManualRepository = {
      load: async () => { const value = await run(db, "readonly", readStore); if (!value) throw new Error("IndexedDB state is missing."); return value; },
      save: async next => { assertStore(next); return run(db, "readwrite", async tx => {
        const current = await readStore(tx); const meta = await request(tx.objectStore("meta").get("state")) as Meta;
        if (storage.getItem(manualKey) !== meta.legacySource) throw new Error("Legacy localStorage changed after migration. Export your unsaved work and the legacy backup before resolving the conflict.");
        if (!current || current.version !== next.version) throw new Error("Another tab changed this data. Export your unsaved work and reload before continuing.");
        if (current.councils.some(c => !next.councils.some(n => n.id === c.id))) throw new Error("Refusing to remove existing councils from storage.");
        for (const council of next.councils) { const old = current.councils.find(c => c.id === council.id); if (old) {
          if (isTerminal(old) && !same(old, council)) throw new Error("Completed and cancelled councils are immutable.");
          if (old.status === "PAUSED" && !same(old, council)) {
            const resumed = old.pausedFrom || (old.currentRound === 0 ? "MODERATION_PENDING" : "IN_DISCUSSION");
            // Only resume/cancel is permitted. No edits may be bundled with the transition.
            const allowed = council.status === "CANCELLED" ? { ...old, status: "CANCELLED", updatedAt: council.updatedAt } :
              council.status === resumed ? { ...old, status: resumed, pausedFrom: undefined, updatedAt: council.updatedAt } : null;
            if (!allowed || !same(allowed, council)) throw new Error("Paused councils are read-only until resumed.");
          }
          assertEvidenceTransition(old, council);
          assertAppendOnly(old.moderator, council.moderator); for (const response of old.responses) { const replacement = council.responses.find(r => r.round === response.round && r.participantId === response.participantId); if (response.provenance && !replacement) throw new Error("Existing provenance cannot be removed."); if (replacement) assertAppendOnly(response, replacement); } } if (!old || !same(old, council)) await request(tx.objectStore("councils").put(council)); }
        const saved: ManualStore = { ...next, version: next.version + 1 };
        await request(tx.objectStore("meta").put({ ...meta, version: saved.version, sequence: saved.sequence, providers: saved.providers, order: saved.councils.map(c => c.id) } satisfies Meta));
        if (!same(await readStore(tx), saved)) throw new Error("Save verification failed. Transaction aborted.");
        return saved;
      }); },
      close: () => db.close(),
    };
    return { repository, inventory, migrated };
  } catch (error) { db.close(); throw error; }
}
/** Read committed IndexedDB data without migration or writes, for recovery only. */
export async function readIndexedRecovery(factory: IDBFactory, name = databaseName): Promise<ManualStore | null> { const db = await openDatabase(factory, name); try { return await run(db, "readonly", readStore); } finally { db.close(); } }
