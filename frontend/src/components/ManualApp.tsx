"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  canComplete,
  categories,
  discussionTypes,
  duplicate,
  maxRound,
  isCouncilReadOnly,
  isTerminal,
  newManual,
  olympic,
  participant,
  progress,
  responseFor,
  roles,
  roundComplete,
  roundPlans,
  setResponse,
  validUrl,
  validateManual,
  wordCount,
  type CouncilEvidence,
  type ManualCouncil,
  type Participant,
  type Provider,
  type Response,
} from "@/lib/manual";
import {
  exportJson,
  importJson,
  markdown,
  nextReference,
} from "@/lib/manual-storage";
import { useManualStore } from "@/lib/use-manual-store";
import { moderatorPrompt, participantPrompt } from "@/lib/prompts";
import { evidenceLocked, availableEvidenceRounds, changeEvidence } from "@/lib/evidence";
import { looksLikePrompt } from "@/lib/prompt-detection";
import {
  addEditorial,
  contextReferences,
  copyPromptVersion,
  ensurePrompt,
  insertPastedText,
  mergeTextareaEdit,
  provenanceOf,
  resolvePromptSelection,
  submitCapture,
} from "@/lib/provenance";
import { ProvenanceHistory } from "./ProvenanceHistory";
import { VideoStudio } from "./VideoStudio";
import { PublishStudio } from "./PublishStudio";
import { AdminTabs } from "./AdminTabs";
import { videoEligible } from "@/lib/video";
import { splitModeratorReport } from "@/lib/spoken-dialogue";
import { localTimestamp, promptLabels } from "@/lib/provenance-display";

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
const label = (value: string) => value.replaceAll("_", " ");
const requirements = [
  "Evidence and references",
  "Counterarguments",
  "Explicit assumptions",
  "Confidence explanations",
  "Identification of uncertainties",
  "Future predictions",
];
function Field({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <label className="manual-field" data-field={title}>
      <span>{title}</span>
      {children}
    </label>
  );
}
function focusField(title: string) {
  const label = Array.from(
    document.querySelectorAll<HTMLElement>("[data-field]"),
  ).find((element) => element.dataset.field === title);
  const target = label?.querySelector<HTMLElement>("input, textarea, select");
  if (!target) return;
  // Reveal the hidden configuration/workspace tab before placing focus.
  const groups:HTMLElement[]=[];
  for(let current:HTMLElement|null=target;current;current=current.parentElement){
    if(current.hidden&&current.dataset.tabPanel)groups.unshift(current);
  }
  for(const group of groups){
    Array.from(document.querySelectorAll<HTMLButtonElement>("[data-tab-target]")).find(b=>b.dataset.tabTarget===group.dataset.tabPanel)?.click();
  }
  requestAnimationFrame(()=>{target.scrollIntoView({block:"center",behavior:"smooth"});target.focus({preventScroll:true});});
}
function problemField(message: string) {
  if (/prompt|snapshot/i.test(message)) return "Prompt used for this response";
  if (/reason/i.test(message)) return "Reason for revision";
  if (/moderator/i.test(message)) return "Moderator provider";
  if (/provider/i.test(message)) return "Provider";
  if (/participant|alias/i.test(message)) return "Public alias";
  if (/title/i.test(message)) return "Discussion title *";
  if (/topic/i.test(message)) return "Topic, question or hypothesis *";
  if (/background/i.test(message)) return "Background and context";
  if (/reference/i.test(message)) return "HTTPS URL";
  if (/round|word target/i.test(message)) return "Rounds";
  if (/category/i.test(message)) return "Category";
  return "Response editor";
}
function Buttons({ children }: { children: React.ReactNode }) {
  return <div className="manual-actions">{children}</div>;
}
function ProviderLink({ provider }: { provider?: Provider }) {
  return provider && validUrl(provider.url) ? (
    <a
      className="button secondary"
      href={provider.url}
      target="_blank"
      rel="noopener noreferrer"
    >
      Open {provider.name} ↗
    </a>
  ) : null;
}

export default function ManualApp({
  onExit,
  onSimulation,
  onBusyChange,
}: {
  onExit: () => void;
  onSimulation: () => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const {
    store,
    state,
    error: storageError,
    report,
    persist,
    retry,
    legacyBackup,
    saved,
  } = useManualStore();
  const [id, setId] = useState<string | null>(null);
  const [view, setView] = useState<
    "list" | "configure" | "workspace" | "review" | "providers" | "video" | "publish"
  >("list");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [noticeVersion, setNoticeVersion] = useState(0);
  const [blindPreview, setBlindPreview] = useState(false);
  const [edit, setEdit] = useState(false);
  const [copying, setCopying] = useState(false);
  const [videoDirty,setVideoDirty]=useState(false);
  const [publishDirty,setPublishDirty]=useState(false);
  const [publishBusy,setPublishBusy]=useState(false);
  const busy = publishBusy || copying || state === "saving" || (state === "error" && !!store);
  const locked = state === "error" || state === "legacy-read-only";
  useEffect(() => {
    onBusyChange(busy);
    return () => onBusyChange(false);
  }, [busy, onBusyChange]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timer);
  }, [notice, noticeVersion]);
  function showError(message: string) {
    setNotice("");
    setError(message);
  }
  function showNotice(message: string) {
    setError("");
    setNotice(message);
    if (message) setNoticeVersion((version) => version + 1);
  }
  function canLeave(){
    if(publishBusy)return false;
    if(view==="video"&&videoDirty)return window.confirm("Leave without saving the video draft?");
    if(view==="publish"&&publishDirty)return window.confirm("The publishing draft could not be saved. Leave and discard unsaved edits?");
    return true;
  }
  function changeView(next: typeof view) {
    if(next===view||!canLeave())return;
    setVideoDirty(false);setPublishDirty(false);
    setError("");
    setNotice("");
    setEdit(false);
    setView(next);
  }
  const council = store?.councils.find((c) => c.id === id);
  function update(c: ManualCouncil) {
    if (!store) return false;
    if (store.councils.some(x => x.id === c.id && isTerminal(x))) { showError("This council is read-only."); return false; }
    return persist({
      ...store,
      councils: store.councils.map((x) =>
        x.id === c.id ? { ...c, updatedAt: new Date().toISOString() } : x,
      ),
    });
  }
  function create(template = false) {
    if (!store) return;
    const c = newManual(nextReference(store.sequence), store.providers);
    const value = template ? olympic(c) : c;
    if (
      persist({
        ...store,
        sequence: store.sequence + 1,
        councils: [value, ...store.councils],
      })
    ) {
      setId(value.id);
      changeView("configure");
    }
  }
  function clone(c: ManualCouncil) {
    if (!store) return;
    const d = duplicate(c, nextReference(store.sequence));
    if (
      persist({
        ...store,
        sequence: store.sequence + 1,
        councils: [d, ...store.councils],
      })
    ) {
      setId(d.id);
      changeView("configure");
    }
  }
  function importFile(file: File) {
    if (!store) return;
    file.text().then((text) => {
      try {
        let c = importJson(text);
        const exists = store.councils.some(
          (x) => x.id === c.id || x.reference === c.reference,
        );
        if (
          exists &&
          !window.confirm(
            "This council already exists. Import it as a separate copy?",
          )
        )
          return;
        const seq = store.sequence + 1;
        if (exists)
          c = {
            ...c,
            id: crypto.randomUUID(),
            reference: nextReference(store.sequence),
          };
        const sequence = exists
          ? seq
          : Math.max(
              store.sequence,
              Number(c.reference.match(/^SYN-(\d+)$/)?.[1] || 0),
            );
        if (persist({ ...store, sequence, councils: [c, ...store.councils] })) {
          setId(c.id);
          changeView(c.status === "DRAFT" ? "configure" : "workspace");
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Import failed.");
      }
    });
  }
  const updateProvider = (p: Provider) => {
    if (store)
      persist({
        ...store,
        providers: store.providers.map((x) => (x.id === p.id ? p : x)),
      });
  };
  return (
    <section className="inner manual">
      <button className="back" disabled={busy} onClick={()=>{if(canLeave())onExit();}}>
        ← SYNEXA home
      </button>
      <div className="page-title">
        <div>
          <div className="eyebrow">MANUAL COUNCILS · BROWSER LOCAL</div>
          <h1>
            {view === "providers"
              ? "Provider catalogue"
              : view === "list"
                ? "Manual Councils"
                : council?.title || "New Manual Council"}
            <span>.</span>
          </h1>
          <p>
            Prepare prompts, collect responses, and guide a discussion yourself.
          </p>
        </div>
        <span className="badge">MANUAL COUNCIL</span>
      </div>
      <div role="status" className="manual-help">
        {state === "migrating" || state === "loading"
          ? "Checking and verifying local council storage…"
          : state === "saving"
            ? "Saving to IndexedDB…"
            : state === "saved"
              ? "Saved in IndexedDB"
              : state === "legacy-read-only"
                ? "Recovery view — read only"
                : "Storage error — changes may be unsaved"}{" "}
        {report}
      </div>
      {storageError && (
        <div className="manual-alert" role="alert">
          {storageError}
          <Buttons>
            <button className="button secondary" onClick={retry}>
              Retry storage
            </button>
            {store && (
              <button
                className="button secondary"
                onClick={() =>
                  download(
                    "synexa-unsaved-recovery.json",
                    JSON.stringify(store, null, 2),
                    "application/json",
                  )
                }
              >
                Export current recovery data
              </button>
            )}
            <button
              className="button secondary"
              onClick={() => {
                const raw = legacyBackup();
                if (raw !== null)
                  download(
                    "synexa-legacy-recovery.json",
                    raw,
                    "application/json",
                  );
                else
                  setError(
                    "No readable legacy data is available in this browser.",
                  );
              }}
            >
              Export original legacy data
            </button>
            {store?.councils.map((c) => (
              <button
                key={c.id}
                className="button secondary"
                onClick={() =>
                  download(
                    `${c.reference}-recovery.json`,
                    exportJson(c),
                    "application/json",
                  )
                }
              >
                Export {c.reference}
              </button>
            ))}
          </Buttons>
        </div>
      )}
      {error && (
        <div className="manual-alert" role="alert">
          {error}
          <button onClick={() => setError("")}>Dismiss</button>
        </div>
      )}
      {notice && (
        <div className="manual-notice" role="status">
          {notice}
          <button onClick={() => setNotice("")}>Dismiss</button>
        </div>
      )}
      {!store && !error && !storageError && <p>Loading local councils…</p>}
      {council && view!=="list" && view!=="providers" && <div className="admin-section-nav">
        <button type="button" className="button secondary" disabled={busy} onClick={()=>changeView("list")}>← Councils</button>
        <AdminTabs group="council" label="Council sections" value={view} disabled={busy} tabs={[
          {id:"configure",label:"Setup",disabled:council.status!=="DRAFT"},
          {id:"workspace",label:"Discussion",disabled:council.status==="DRAFT"},
          {id:"review",label:"Review",disabled:council.status==="DRAFT"},
          {id:"video",label:"Video studio",disabled:!videoEligible(council)},
          {id:"publish",label:"Publishing",disabled:!videoEligible(council)||locked}
        ]} onChange={changeView}/>
      </div>}
      {view === "list" && store && (
        <>
          <Buttons>
            <button
              className="button"
              disabled={locked}
              onClick={() => create()}
            >
              + New Manual Council
            </button>
            <button className="button secondary" onClick={onSimulation}>
              New Simulation
            </button>
            <button
              className="button secondary"
              disabled={locked}
              onClick={() => create(true)}
            >
              Load Olympic template
            </button>
            <button
              className="button secondary"
              onClick={() => changeView("providers")}
            >
              Provider catalogue
            </button>
            <label className="button secondary file-button">
              Import private JSON
              <input
                type="file"
                disabled={locked}
                accept="application/json,.json"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) importFile(f);
                  e.target.value = "";
                }}
              />
            </label>
          </Buttons>
          <p className="manual-help">
            The template creates an editable draft without responses. JSON
            backups contain private prompts, notes and conversation URLs.
          </p>
          {store.councils.length === 0 ? (
            <div className="empty">
              <h2>No manual councils yet.</h2>
              <p>Create a council or load the Olympic template to begin.</p>
            </div>
          ) : (
            <div className="admin-table-scroll">
              <table className="admin-table">
                <thead><tr><th>Reference</th><th>Council</th><th>Status</th><th>Participants</th><th>Rounds</th><th>Action</th></tr></thead>
                <tbody>{store.councils.map(c=><tr key={c.id}>
                  <td>{c.reference}</td><td><strong>{c.title||"Untitled draft"}</strong></td><td><span className="badge">{label(c.status)}</span></td><td>{c.participants.length}</td><td>{c.rounds}</td>
                  <td><button className="admin-tab" onClick={()=>{setId(c.id);changeView(c.status==="DRAFT"?"configure":"workspace");}}>Open →</button></td>
                </tr>)}</tbody>
              </table>
            </div>
          )}
        </>
      )}
      {view === "providers" && store && (
        <>
          <button className="back" onClick={() => changeView("list")}>
            ← Manual councils
          </button>
          <fieldset disabled={locked}>
            <p className="manual-help">
              Changes apply to new drafts. Existing councils keep their provider
              snapshots. URLs must be HTTPS; no credentials or prompts are sent
              in links.
            </p>
            {store.providers.map((p) => (
              <div className="panel provider-editor" key={p.id}>
                <Field title="Provider name">
                  <input
                    value={p.name}
                    onChange={(e) =>
                      updateProvider({ ...p, name: e.target.value })
                    }
                  />
                </Field>
                <Field title="Chat URL">
                  <input
                    value={p.url}
                    onChange={(e) =>
                      updateProvider({ ...p, url: e.target.value })
                    }
                  />
                </Field>
                <Field title="Default model (optional)">
                  <input
                    value={p.model}
                    onChange={(e) =>
                      updateProvider({ ...p, model: e.target.value })
                    }
                  />
                </Field>
                <Field title="Default execution mode">
                  <select
                    value={p.defaultMode}
                    onChange={(e) =>
                      updateProvider({
                        ...p,
                        defaultMode: e.target.value as Provider["defaultMode"],
                      })
                    }
                  >
                    <option>Manual</option>
                    <option>Simulation</option>
                  </select>
                </Field>
                <Field title="Initials">
                  <input
                    value={p.initials}
                    maxLength={4}
                    onChange={(e) =>
                      updateProvider({ ...p, initials: e.target.value })
                    }
                  />
                </Field>
                <Field title="Display colour">
                  <input
                    type="color"
                    value={p.color}
                    onChange={(e) =>
                      updateProvider({ ...p, color: e.target.value })
                    }
                  />
                </Field>
                <label>
                  <input
                    type="checkbox"
                    checked={p.enabled}
                    onChange={(e) =>
                      updateProvider({ ...p, enabled: e.target.checked })
                    }
                  />{" "}
                  Enabled
                </label>
                {!validUrl(p.url) && (
                  <span className="warning">
                    Enter a valid HTTPS URL before using this provider.
                  </span>
                )}
              </div>
            ))}
            <button
              className="button secondary"
              onClick={() =>
                persist({
                  ...store,
                  providers: [
                    ...store.providers,
                    {
                      id: crypto.randomUUID(),
                      name: "Custom provider",
                      url: "https://",
                      enabled: false,
                      defaultMode: "Manual",
                      model: "",
                      color: "#8de8ea",
                      initials: "CP",
                    },
                  ],
                })
              }
            >
              + Add custom provider
            </button>
          </fieldset>
        </>
      )}
      {council && view === "configure" && (
        <fieldset
          disabled={locked}
          onChangeCapture={() => {
            if (error) setError("");
            if (notice) setNotice("");
          }}
        >
          <Configuration
            c={council}
            error={error}
            update={update}
            onBack={() => changeView("list")}
            onStart={() => {
              const problem = validateManual(council);
              if (problem) {
                showError(problem);
                focusField(problemField(problem));
                return;
              }
              if (update({ ...council, status: "IN_DISCUSSION" })) {
                changeView("workspace");
                showNotice(
                  "Council started. Copy each prompt into a separate external conversation.",
                );
              }
            }}
          />
        </fieldset>
      )}
      {council && view === "workspace" && (
        <fieldset
          disabled={locked || copying}
          onChangeCapture={() => {
            if (error) setError("");
            if (notice) setNotice("");
          }}
        >
          <Workspace
            key={council.id}
            c={council}
            error={error}
            saved={saved}
            update={update}
            setError={showError}
            setNotice={showNotice}
            edit={edit}
            setEdit={setEdit}
            copying={copying}
            setCopying={setCopying}
            onBack={() => changeView("list")}
            onReview={() => changeView("review")}
            onDuplicate={() => clone(council)}
          />
        </fieldset>
      )}
      {council && view === "review" && (
        <Review
          c={council}
          readOnly={locked || !saved}
          blind={blindPreview}
          setBlind={setBlindPreview}
          update={update}
          onBack={() => changeView("workspace")}
          onVideo={() => changeView("video")}
          onPublish={() => changeView("publish")}
        />
      )}
      {council && view === "publish" && council.status === "COMPLETED" && (
        <PublishStudio key={council.id} c={council} onBack={() => changeView("review")} onDirtyChange={setPublishDirty} onBusyChange={setPublishBusy} />
      )}
      {council && view === "video" && videoEligible(council) && (
        <VideoStudio key={council.id} c={council} onBack={() => changeView("review")} onDirtyChange={setVideoDirty} />
      )}
    </section>
  );
}

function Configuration({
  c,
  error,
  update,
  onBack,
  onStart,
}: {
  c: ManualCouncil;
  error: string;
  update: (c: ManualCouncil) => boolean;
  onBack: () => void;
  onStart: () => void;
}) {
  const [section,setSection]=useState<"details"|"evidence"|"participants"|"rounds">("details");
  const [selectedParticipant,setSelectedParticipant]=useState(c.participants[0]?.id??"");
  const activeParticipant=c.participants.some(p=>p.id===selectedParticipant)?selectedParticipant:c.participants[0]?.id??"";
  const set = (patch: Partial<ManualCouncil>) => update({ ...c, ...patch });
  const setP = (p: Participant) =>
    set({ participants: c.participants.map((x) => (x.id === p.id ? p : x)) });
  const move = (i: number, delta: number) => {
    const next = [...c.participants];
    const j = i + delta;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    set({ participants: next });
  };
  const preset = (count: number, rounds: number, wordLimit: number) => {
    const ps = [...c.participants];
    while (ps.length < count)
      ps.push(
        participant(
          c.providerSnapshot.filter((p) => p.enabled)[
            ps.length % c.providerSnapshot.filter((p) => p.enabled).length
          ]?.id || "",
          ps.length,
        ),
      );
    set({ participants: ps.slice(0, count), rounds, wordLimit });
  };
  return (
    <>
      <button className="back" onClick={onBack}>
        ← Manual councils
      </button>
      <p className="manual-help">
        Draft changes are saved locally as you type. Starting locks the
        configuration; duplicate the council to make substantial changes later.
      </p>
      <AdminTabs group="setup" label="Council setup sections" value={section} onChange={setSection} tabs={[
        {id:"details",label:"Discussion details"},{id:"evidence",label:"Evidence & references"},{id:"participants",label:"Participants"},{id:"rounds",label:"Rounds & moderation"}
      ]}/>
      <div className="manual-config">
        <div className="panel manual-stack" hidden={section!=="details"} data-tab-panel="setup:details">
          <h2>Discussion details</h2>
          <Field title="Discussion title *">
            <input
              maxLength={200}
              value={c.title}
              onChange={(e) => set({ title: e.target.value })}
            />
          </Field>
          <Field title="Topic, question or hypothesis *">
            <textarea
              maxLength={5000}
              value={c.topic}
              onChange={(e) => set({ topic: e.target.value })}
            />
          </Field>
          <Field title="Background and context">
            <textarea
              maxLength={20000}
              value={c.background}
              onChange={(e) => set({ background: e.target.value })}
            />
          </Field>
          <div className="manual-columns">
            <Field title="Category">
              <select
                value={c.category}
                onChange={(e) => set({ category: e.target.value })}
              >
                {categories.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </Field>
            <Field title="Discussion type">
              <select
                value={c.discussionType}
                onChange={(e) => set({ discussionType: e.target.value })}
              >
                {discussionTypes.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </Field>
            <Field title="Language">
              <input
                value={c.language}
                onChange={(e) => set({ language: e.target.value })}
                placeholder="English or Hindi"
              />
            </Field>
          </div>
          <Field title="Supporting facts, statistics, assumptions, questions and constraints">
            <textarea
              value={c.supporting}
              onChange={(e) => set({ supporting: e.target.value })}
            />
          </Field>
        </div>
        <div className="panel manual-stack" hidden={section!=="evidence"} data-tab-panel="setup:evidence">
          <h3>Structured evidence (optional)</h3>
          <p className="manual-help">
            Administrator-supplied claims are not independently verified by
            Synexa. Introduce evidence from a selected round onward; later
            rounds and moderation will receive it.
          </p>
          {(c.evidence || []).map((item, i) => (
            <div className="participant-config" key={item.id}>
              <div className="manual-row">
                <strong>Evidence {i + 1}</strong>
                <button
                  className="button secondary"
                  onClick={() =>
                    set({
                      evidence: (c.evidence || []).filter(
                        (v) => v.id !== item.id,
                      ),
                    })
                  }
                >
                  Remove
                </button>
              </div>
              <Field title="Evidence title">
                <input
                  maxLength={160}
                  value={item.title}
                  onChange={(e) =>
                    set({
                      evidence: (c.evidence || []).map((v) =>
                        v.id === item.id ? { ...v, title: e.target.value } : v,
                      ),
                    })
                  }
                />
              </Field>
              <Field title="Claim or evidence text">
                <textarea
                  maxLength={8000}
                  value={item.content}
                  onChange={(e) =>
                    set({
                      evidence: (c.evidence || []).map((v) =>
                        v.id === item.id
                          ? { ...v, content: e.target.value }
                          : v,
                      ),
                    })
                  }
                />
              </Field>
              <div className="manual-columns">
                <Field title="Source label">
                  <input
                    maxLength={200}
                    value={item.sourceLabel}
                    onChange={(e) =>
                      set({
                        evidence: (c.evidence || []).map((v) =>
                          v.id === item.id
                            ? { ...v, sourceLabel: e.target.value }
                            : v,
                        ),
                      })
                    }
                  />
                </Field>
                <Field title="HTTPS source URL">
                  <input
                    maxLength={2000}
                    value={item.sourceUrl}
                    onChange={(e) =>
                      set({
                        evidence: (c.evidence || []).map((v) =>
                          v.id === item.id
                            ? { ...v, sourceUrl: e.target.value }
                            : v,
                        ),
                      })
                    }
                  />
                </Field>
                <Field title="Introduce in round">
                  <select
                    value={item.introducedRound}
                    onChange={(e) =>
                      set({
                        evidence: (c.evidence || []).map((v) =>
                          v.id === item.id
                            ? { ...v, introducedRound: Number(e.target.value) }
                            : v,
                        ),
                      })
                    }
                  >
                    {Array.from(
                      { length: Math.max(1, Math.min(5, c.rounds)) },
                      (_, n) => n + 1,
                    ).map((n) => (
                      <option key={n} value={n}>
                        Round {n}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field title="Administrator review status">
                  <select
                    value={item.reviewStatus}
                    onChange={(e) =>
                      set({
                        evidence: (c.evidence || []).map((v) =>
                          v.id === item.id
                            ? {
                                ...v,
                                reviewStatus: e.target
                                  .value as CouncilEvidence["reviewStatus"],
                              }
                            : v,
                        ),
                      })
                    }
                  >
                    <option value="unreviewed">Unreviewed</option>
                    <option value="reviewed">Administrator-reviewed</option>
                    <option value="disputed">Disputed</option>
                  </select>
                </Field>
              </div>
            </div>
          ))}
          <button
            className="button secondary"
            disabled={(c.evidence || []).length >= 24}
            onClick={() =>
              set({
                evidence: [
                  ...(c.evidence || []),
                  {
                    id: crypto.randomUUID(),
                    title: "",
                    content: "",
                    sourceLabel: "",
                    sourceUrl: "",
                    introducedRound: 1,
                    reviewStatus: "unreviewed",
                  },
                ],
              })
            }
          >
            + Add evidence
          </button>
          <h3>Round-specific administrator briefings</h3>
          <p className="manual-help">
            Optional extra context for a particular round; the moderator
            receives the complete series.
          </p>
          {Array.from(
            { length: Math.max(1, Math.min(5, c.rounds)) },
            (_, i) => i + 1,
          ).map((n) => (
            <Field key={n} title={`Round ${n} briefing`}>
              <textarea
                maxLength={6000}
                value={
                  (c.roundBriefings || []).find((b) => b.round === n)?.text ||
                  ""
                }
                onChange={(e) =>
                  set({
                    roundBriefings: [
                      ...(c.roundBriefings || []).filter((b) => b.round !== n),
                      { round: n, text: e.target.value },
                    ],
                  })
                }
              />
            </Field>
          ))}
          <h3>Reference URLs</h3>
          {c.references.map((r, i) => (
            <div className="manual-columns" key={i}>
              <Field title="Display label">
                <input
                  value={r.label}
                  onChange={(e) =>
                    set({
                      references: c.references.map((v, n) =>
                        n === i ? { ...v, label: e.target.value } : v,
                      ),
                    })
                  }
                />
              </Field>
              <Field title="HTTPS URL">
                <input
                  value={r.url}
                  onChange={(e) =>
                    set({
                      references: c.references.map((v, n) =>
                        n === i ? { ...v, url: e.target.value } : v,
                      ),
                    })
                  }
                />
              </Field>
              <button
                className="button secondary"
                onClick={() =>
                  set({ references: c.references.filter((_, n) => n !== i) })
                }
              >
                Remove
              </button>
            </div>
          ))}
          <button
            className="button secondary"
            onClick={() =>
              set({ references: [...c.references, { label: "", url: "" }] })
            }
          >
            + Add reference
          </button>
        </div>
        <div className="panel manual-stack" hidden={section!=="participants"} data-tab-panel="setup:participants">
          <h2>Participants</h2>
          <p>
            2–8 participants. Repeated providers are allowed; aliases must be
            unique.
          </p>
          {new Set(c.participants.map((p) => p.providerId)).size !==
            c.participants.length && (
            <p className="warning">
              A provider is used more than once; use separate conversations for
              independent perspectives.
            </p>
          )}
          <AdminTabs group="setup-participant" label="Select participant to configure" value={activeParticipant} onChange={setSelectedParticipant} tabs={c.participants.map((p,i)=>({id:p.id,label:p.alias||"Participant "+(i+1)}))}/>
          {c.participants.map((p, i) => (
            <div className="participant-config" key={p.id} hidden={activeParticipant!==p.id} data-tab-panel={"setup-participant:"+p.id}>
              <div className="manual-row">
                <strong>
                  {i + 1}. {p.alias || "Participant"}
                </strong>
                <button
                  onClick={() => move(i, -1)}
                  disabled={i === 0}
                  aria-label={`Move ${p.alias} up`}
                >
                  ↑
                </button>
                <button
                  onClick={() => move(i, 1)}
                  disabled={i === c.participants.length - 1}
                  aria-label={`Move ${p.alias} down`}
                >
                  ↓
                </button>
                <button
                  onClick={() =>
                    set({
                      participants: c.participants.filter((x) => x.id !== p.id),
                    })
                  }
                  disabled={c.participants.length <= 2}
                >
                  Remove
                </button>
              </div>
              <div className="manual-columns">
                <Field title="Provider">
                  <select
                    value={p.providerId}
                    onChange={(e) => setP({ ...p, providerId: e.target.value })}
                  >
                    {c.providerSnapshot
                      .filter((v) => v.enabled)
                      .map((v) => (
                        <option value={v.id} key={v.id}>
                          {v.name}
                        </option>
                      ))}
                  </select>
                </Field>
                <Field title="Public alias">
                  <input
                    value={p.alias}
                    onChange={(e) => setP({ ...p, alias: e.target.value })}
                  />
                </Field>
                <Field title="Model (optional)">
                  <input
                    value={p.model}
                    onChange={(e) => setP({ ...p, model: e.target.value })}
                  />
                </Field>
                <Field title="Display colour">
                  <input
                    type="color"
                    value={p.color}
                    onChange={(e) => setP({ ...p, color: e.target.value })}
                  />
                </Field>
              </div>
              {c.behaviour === "assigned" && (
                <>
                  <Field title="Assigned role">
                    <select
                      value={p.role}
                      onChange={(e) => setP({ ...p, role: e.target.value })}
                    >
                      {roles.map((r) => (
                        <option key={r} value={r}>
                          {r || "None"}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field title="Role description or perspective">
                    <input
                      value={p.perspective}
                      onChange={(e) =>
                        setP({ ...p, perspective: e.target.value })
                      }
                    />
                  </Field>
                </>
              )}
              <Field title="Additional instructions">
                <input
                  value={p.instructions}
                  onChange={(e) => setP({ ...p, instructions: e.target.value })}
                />
              </Field>
            </div>
          ))}
          <button
            className="button secondary"
            disabled={c.participants.length >= 8}
            onClick={()=>{
              const added=participant(c.providerSnapshot.find(v=>v.enabled)?.id||"",c.participants.length);
              if(set({participants:[...c.participants,added]}))setSelectedParticipant(added.id);
            }}
          >
            + Add participant
          </button>
          <Field title="Participant behaviour">
            <select
              value={c.behaviour}
              onChange={(e) =>
                set({ behaviour: e.target.value as ManualCouncil["behaviour"] })
              }
            >
              <option value="independent">Independent Analysis</option>
              <option value="assigned">Assigned Perspectives</option>
            </select>
          </Field>
          <label>
            <input
              type="checkbox"
              checked={c.blind}
              onChange={(e) => set({ blind: e.target.checked })}
            />{" "}
            Blind participant identities in prompts
          </label>
          <div className="check-grid">
            {requirements.map((r) => (
              <label key={r}>
                <input
                  type="checkbox"
                  checked={c.requirements.includes(r)}
                  onChange={() =>
                    set({
                      requirements: c.requirements.includes(r)
                        ? c.requirements.filter((x) => x !== r)
                        : [...c.requirements, r],
                    })
                  }
                />{" "}
                {r}
              </label>
            ))}
          </div>
        </div>
        <div className="panel manual-stack" hidden={section!=="rounds"} data-tab-panel="setup:rounds">
          <h2>Rounds and moderation</h2>
          <Buttons>
            <button
              className="button secondary"
              onClick={() => preset(3, 1, 150)}
            >
              Quick
            </button>
            <button
              className="button secondary"
              onClick={() => preset(4, 3, 250)}
            >
              Standard
            </button>
            <button
              className="button secondary"
              onClick={() => preset(5, 5, 400)}
            >
              Deep
            </button>
          </Buttons>
          <div className="manual-columns">
            <Field title="Rounds">
              <input
                type="number"
                min={1}
                max={5}
                value={c.rounds}
                onChange={(e) => set({ rounds: Number(e.target.value) })}
              />
            </Field>
            <Field title="Words per response">
              <input
                type="number"
                min={50}
                max={1000}
                value={c.wordLimit}
                onChange={(e) => set({ wordLimit: Number(e.target.value) })}
              />
            </Field>
            <Field title="Prompt context">
              <select
                value={c.context}
                onChange={(e) =>
                  set({ context: e.target.value as ManualCouncil["context"] })
                }
              >
                <option value="all">All preceding rounds</option>
                <option value="recent">Most recent completed round</option>
              </select>
            </Field>
          </div>
          <ol>
            {(roundPlans[c.rounds] || []).map((r, i) => (
              <li key={r}>
                Round {i + 1}: {r}
              </li>
            ))}
          </ol>
          <div className="manual-columns">
            <Field title="Moderator provider">
              <select
                value={c.moderatorProvider}
                onChange={(e) => set({ moderatorProvider: e.target.value })}
              >
                {c.providerSnapshot
                  .filter((v) => v.enabled)
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
              </select>
            </Field>
            <Field title="Moderator model">
              <input
                value={c.moderatorModel}
                onChange={(e) => set({ moderatorModel: e.target.value })}
              />
            </Field>
            <Field title="Moderator target words">
              <input
                type="number"
                min={50}
                max={1000}
                value={c.moderatorWords}
                onChange={(e) =>
                  set({ moderatorWords: Number(e.target.value) })
                }
              />
            </Field>
          </div>
          <Field title="Additional moderator instructions">
            <textarea
              value={c.moderatorInstructions}
              onChange={(e) => set({ moderatorInstructions: e.target.value })}
            />
          </Field>
          <div className="workload">
            <strong>Expected workload</strong>
            <p>
              {c.participants.length} participants × {c.rounds} rounds ={" "}
              {c.participants.length * c.rounds} participant responses + 1
              moderator assessment = {c.participants.length * c.rounds + 1}{" "}
              manual interactions.
            </p>
          </div>
        </div>
        <div className="admin-footer">
          {error && (
            <p className="warning" role="alert">
              {error}
            </p>
          )}
          <Buttons>
            <button className="button secondary" onClick={onBack}>
              Save draft &amp; exit
            </button>
            <button className="button" onClick={onStart}>
              Start Manual Council →
            </button>
          </Buttons>
        </div>
      </div>
    </>
  );
}

/** Live evidence is saved explicitly, so invalid partial input never reaches IndexedDB. */
function EvidenceManager({ c, update }: { c: ManualCouncil; update: (c: ManualCouncil) => boolean }) {
  const [draft, setDraft] = useState<CouncilEvidence | null>(null);
  const [error, setError] = useState("");
  const rounds = availableEvidenceRounds(c);
  const entries = c.evidence ?? [];
  const previous = draft ? entries.find(item => item.id === draft.id) ?? null : null;
  const locked = !!previous && evidenceLocked(c, previous.introducedRound);
  const readOnly = isCouncilReadOnly(c);
  const set = (partial: Partial<CouncilEvidence>) => {
    setError("");
    setDraft(old => old ? { ...old, ...partial } : null);
  };
  function commit(before: CouncilEvidence | null, after: CouncilEvidence | null) {
    setError("");
    try {
      if (update(changeEvidence(c, before, after))) setDraft(null);
    } catch (e) { setError(e instanceof Error ? e.message : "Evidence could not be saved."); }
  }
  return (
    <div className="manual-stack">
      <h3>Structured evidence</h3>
      <p className="manual-help">Evidence is available in its introduction round and all subsequent rounds. It is not independently verified by Synexa. Once any response from that round or a later round is submitted, the entry is locked.</p>
      {entries.length === 0 && <p>No structured evidence supplied.</p>}
      {entries.map(item => (
        <article className="participant-config" key={item.id}>
          <div className="manual-row">
            <strong>{item.title}</strong>
            <span className="badge">Round {item.introducedRound} · {evidenceLocked(c, item.introducedRound) ? "Locked" : "Editable"}</span>
          </div>
          <p>{item.reviewStatus === "reviewed" ? "Administrator-reviewed (not independently verified)" : item.reviewStatus === "disputed" ? "Disputed" : "Unreviewed"}</p>
          <p className="preserve">{item.content}</p>
          {(item.sourceLabel || item.sourceUrl) && <p className="preserve">{item.sourceLabel}{item.sourceUrl && " · " + item.sourceUrl}</p>}
          {!evidenceLocked(c, item.introducedRound) && <Buttons>
            <button className="button secondary" disabled={!!draft} onClick={() => { setError(""); setDraft({...item}); }}>Edit evidence</button>
            <button className="button secondary" disabled={!!draft} onClick={() => { if (window.confirm("Remove this unused evidence? Its history will be retained.")) commit(item, null); }}>Remove evidence</button>
          </Buttons>}
        </article>
      ))}
      {!draft && <button className="button secondary" disabled={readOnly || !rounds.length || entries.length >= 24} onClick={() => {
        setError("");
        setDraft({ id: crypto.randomUUID(), title: "", content: "", sourceLabel: "", sourceUrl: "", introducedRound: rounds.includes(c.currentRound) ? c.currentRound : rounds[0], reviewStatus: "unreviewed" });
      }}>+ Add evidence</button>}
      {!rounds.length && <p className="manual-help">No rounds are currently available for new evidence.</p>}
      {draft && <div className="participant-config">
        <h3>{previous ? "Edit evidence" : "Add evidence"}</h3>
        <fieldset disabled={readOnly || locked}>
          <Field title="Evidence title"><input maxLength={160} value={draft.title} onChange={e => set({title:e.target.value})} /></Field>
          <Field title="Claim or evidence text"><textarea maxLength={8000} value={draft.content} onChange={e => set({content:e.target.value})} /></Field>
          <Field title="Source label (optional)"><input maxLength={200} value={draft.sourceLabel} onChange={e => set({sourceLabel:e.target.value})} /></Field>
          <Field title="HTTPS source URL (optional)"><input maxLength={2000} value={draft.sourceUrl} onChange={e => set({sourceUrl:e.target.value})} /></Field>
          <Field title="Introduce in round"><select value={draft.introducedRound} onChange={e => set({introducedRound:Number(e.target.value)})}>
            {rounds.map(round => <option key={round} value={round}>Round {round}</option>)}
          </select></Field>
          <Field title="Administrator review status"><select value={draft.reviewStatus} onChange={e => set({reviewStatus:e.target.value as CouncilEvidence["reviewStatus"]})}>
            <option value="unreviewed">Unreviewed</option><option value="reviewed">Administrator-reviewed</option><option value="disputed">Disputed</option>
          </select></Field>
          <button className="button" disabled={!rounds.includes(draft.introducedRound)} onClick={() => commit(previous, draft)}>Save evidence</button>
        </fieldset>
        <button className="button secondary" onClick={() => { setDraft(null); setError(""); }}>Cancel</button>
      </div>}
      {error && <p role="alert" className="warning">{error}</p>}
      {!!c.evidenceHistory?.length && <details>
        <summary>Evidence history ({c.evidenceHistory.length})</summary>
        {[...c.evidenceHistory].reverse().map(event => <article key={event.id} className="entry">
          <strong>{event.before ? event.after ? "Edited" : "Removed" : "Added"} · {localTimestamp(event.createdAt)}</strong>
          {([["Before",event.before],["After",event.after]] as const).map(([name,item]) => item && <div key={name}>
            <p>{name}: {item.title} · Round {item.introducedRound} · {item.reviewStatus}</p><p className="preserve">{item.content}</p><p className="preserve">{item.sourceLabel} {item.sourceUrl}</p>
          </div>)}
        </article>)}
      </details>}
    </div>
  );
}

function Workspace({
  c: storedCouncil,
  error,
  saved,
  update,
  setError,
  setNotice,
  edit,
  setEdit,
  copying,
  setCopying,
  onBack,
  onReview,
  onDuplicate,
}: {
  c: ManualCouncil;
  error: string;
  saved: boolean;
  update: (c: ManualCouncil) => boolean;
  setError: (s: string) => void;
  setNotice: (s: string) => void;
  edit: boolean;
  setEdit: (x: boolean) => void;
  copying: boolean;
  setCopying: (x: boolean) => void;
  onBack: () => void;
  onReview: () => void;
  onDuplicate: () => void;
}) {
  const [viewSelection, setViewSelection] = useState<{currentRound: number; currentParticipant: string} | null>(null);
  const frozen = isCouncilReadOnly(storedCouncil);
  const [workspaceTab,setWorkspaceTab]=useState<"prompt"|"response"|"history">(frozen?"response":"prompt");
  // A paused or terminal council remains navigable without mutating its persisted record.
  const c = useMemo(() => frozen && viewSelection ? { ...storedCouncil, ...viewSelection } : storedCouncil, [frozen, storedCouncil, viewSelection]);
  const [selectedPrompt, setSelectedPrompt] = useState("");
  const [revisionKind, setRevisionKind] = useState<
    "corrected-capture" | "new-response" | "editorial"
  >("corrected-capture");
  const [reason, setReason] = useState("");
  const moderation = c.currentRound === 0;
  const p =
    c.participants.find((x) => x.id === c.currentParticipant) ||
    c.participants[0];
  const r = moderation ? c.moderator : responseFor(c, c.currentRound, p.id);
  const responseRef = useRef(r);
  responseRef.current = r;
  const generated = moderation
    ? moderatorPrompt(c)
    : participantPrompt(c, p, c.currentRound);
  const prompt =
    r.status === "SUBMITTED" && (!edit || frozen)
      ? r.actualPrompt
      : (r.promptEdit ?? generated);
  const refs = contextReferences(
    moderation ? { ...c, context: "all" } : c,
    moderation ? c.rounds + 1 : c.currentRound,
  );
  const history = provenanceOf(r);
  const promptNames = promptLabels(history.prompts);
  const lastCopy = [...history.prompts]
    .reverse()
    .find((x) => x.kind === "copied");
  const promptMismatch = !!lastCopy && lastCopy.text !== prompt;
  const provider = c.providerSnapshot.find(
    (x) => x.id === (moderation ? c.moderatorProvider : p.providerId),
  );
  const totals = progress(c);
  const readonly =
    frozen ||
    (r.status === "SUBMITTED" && !edit);
  const promptPasted = !readonly && looksLikePrompt(r.draft, [...new Set([generated, prompt, r.actualPrompt, r.generatedPrompt, ...history.prompts.map(s => s.text), ...[...c.responses, c.moderator].flatMap(response => [response.actualPrompt, response.generatedPrompt, ...provenanceOf(response).prompts.map(s => s.text)])])]);
  useEffect(() => {
    if (
      !saved ||
      r.submitted ||
      readonly ||
      history.prompts.some(
        (s) =>
          s.kind === "generated" &&
          s.text === generated &&
          JSON.stringify(s.contextReferences) === JSON.stringify(refs),
      )
    )
      return;
    const versioned = ensurePrompt(
      responseRef.current,
      generated,
      generated,
      refs,
    ).response;
    responseRef.current = versioned;
    update(
      moderation ? { ...c, moderator: versioned } : setResponse(c, versioned),
    );
  }, [c, r, generated, refs, history, saved, readonly, moderation, update]);
  function saveResponse(next: Response) {
    if (frozen) return false;
    responseRef.current = next;
    return update(
      moderation
        ? { ...c, moderator: { ...next, updatedAt: new Date().toISOString() } }
        : setResponse(c, next),
    );
  }
  function pasteResponse(event: React.ClipboardEvent<HTMLTextAreaElement>) {
    if (readonly || !event.clipboardData.types.includes("text/plain")) return;
    event.preventDefault();
    const target = event.currentTarget,
      start = target.selectionStart,
      text = event.clipboardData.getData("text/plain"),
      current = responseRef.current;
    const draft = insertPastedText(
      current.draft,
      start,
      target.selectionEnd,
      text,
    );
    saveResponse({
      ...current,
      draft,
      status:
        current.status === "SUBMITTED" || current.status === "NEEDS_REVIEW"
          ? current.status
          : "DRAFT_SAVED",
    });
    const cursor = start + text.replace(/\r\n/g, "\n").length;
    requestAnimationFrame(() => {
      if (target.isConnected) target.setSelectionRange(cursor, cursor);
    });
  }
  function select(round: number, participantId: string) {
    setWorkspaceTab(frozen?"response":"prompt");
    setError("");
    setNotice("");
    setEdit(false);
    setSelectedPrompt("");
    setReason("");
    setRevisionKind("corrected-capture");
    if (frozen) { setViewSelection({ currentRound: round, currentParticipant: participantId }); return; }
    const current = responseRef.current;
    const base = current.provenance
      ? moderation
        ? { ...c, moderator: current }
        : setResponse(c, current)
      : c;
    update({ ...base, currentRound: round, currentParticipant: participantId });
  }
  function nextIncomplete(base = c) {
    if (frozen) return false;
    setWorkspaceTab("prompt");
    setError("");
    setNotice("");
    setSelectedPrompt("");
    setReason("");
    setRevisionKind("corrected-capture");
    for (let round = 1; round <= maxRound(base); round++)
      for (const person of base.participants)
        if (responseFor(base, round, person.id).status !== "SUBMITTED") {
          const ok = update({
            ...base,
            currentRound: round,
            currentParticipant: person.id,
          });
          setEdit(false);
          return ok;
        }
    if (
      Array.from({ length: base.rounds }, (_, i) =>
        roundComplete(base, i + 1),
      ).every(Boolean)
    ) {
      const ok = update({
        ...base,
        currentRound: 0,
        status:
          base.moderator.status === "SUBMITTED"
            ? "UNDER_REVIEW"
            : "MODERATION_PENDING",
      });
      setEdit(false);
      return ok;
    }
  }
  function submit(goNext: boolean) {
    if (readonly) return;
    try {
      if (!r.draft.trim()) {
        setError("Enter a response.");
        focusField("Response editor");
        return;
      }
      if (r.submitted && !reason.trim()) {
        setError("Enter a reason for the revision.");
        focusField("Reason for revision");
        return;
      }
      if (promptPasted && !window.confirm("The response appears to contain a Synexa-generated prompt. Check that you pasted the AI response, not the original prompt. Submit anyway?")) {
        setError("Submission cancelled. Replace the pasted prompt with the AI response, or explicitly confirm the override.");
        focusField("Response editor");
        return;
      }
      if (revisionKind === "editorial" && r.submitted) {
        const result = addEditorial(r, r.draft, reason);
        if (saveResponse(result)) {
          setEdit(false);
          setReason("");
          setRevisionKind("corrected-capture");
          setNotice(
            "Editorial variant queued for saving; discussion input is unchanged.",
          );
        }
        return;
      }
      if (promptMismatch && !selectedPrompt) {
        setError("Select the prompt version used.");
        focusField("Prompt used for this response");
        return;
      }
      if (
        r.submitted &&
        !moderation &&
        (c.responses.some((x) => x.round > r.round && x.submitted) ||
          !!c.moderator.submitted) &&
        !window.confirm(
          "A new authoritative response affects later rounds or moderation. Existing content will be preserved but marked NEEDS REVIEW. Continue?",
        )
      )
        return;
      const prepared = resolvePromptSelection(
        responseRef.current,
        generated,
        prompt,
        refs,
        selectedPrompt,
      );
      const response = moderation
        ? {
            ...prepared.response,
            provider: provider?.name || "",
            model: c.moderatorModel,
          }
        : prepared.response;
      const next = submitCapture(
        c,
        response,
        generated,
        prepared.chosen,
        revisionKind === "new-response" ? "new-response" : "corrected-capture",
        reason,
        moderation,
      );
      const ok = !moderation && goNext ? nextIncomplete(next) : update(next);
      if (ok) {
        setEdit(false);
        setReason("");
        setSelectedPrompt("");
        setNotice(
          "Response and administrator-confirmed prompt association queued for saving.",
        );
      }
    } catch (e) {
      const message =
        e instanceof Error ? e.message : "Could not submit response.";
      setError(message);
      focusField(problemField(message));
    }
  }
  async function copyPrompt() {
    if (copying || frozen) return;
    setCopying(true);
    try {
      const result = await copyPromptVersion(
        responseRef.current,
        generated,
        prompt,
        refs,
        (text) => navigator.clipboard.writeText(text),
      );
      if (
        saveResponse({
          ...result,
          status:
            !readonly && r.status === "NOT_STARTED"
              ? "PROMPT_COPIED"
              : r.status,
        })
      ) {
        setSelectedPrompt("");
        setNotice(
          "Prompt copied; clipboard event queued for saving. External use is not verified.",
        );
      } else
        setError(
          "Prompt was copied but the copy event could not be saved. Export recovery data.",
        );
    } catch {
      setError(
        "Clipboard unavailable. Select and copy the prompt text manually; no copy event was recorded.",
      );
    } finally {
      setCopying(false);
    }
  }
  const paused = c.status === "PAUSED";
  return (
    <>
      <Buttons>
        <button className="button secondary" onClick={onBack}>
          ← Manual councils
        </button>
        <button className="button secondary" onClick={onReview}>
          Review configuration &amp; discussion
        </button>
        <button className="button secondary" onClick={onDuplicate}>
          Duplicate council
        </button>
        {!["COMPLETED", "CANCELLED"].includes(c.status) && (
          <>
            <button
              className="button secondary"
              disabled={!saved}
              onClick={() => {
                setEdit(false);
                setViewSelection(null);
                update({
                  ...storedCouncil,
                  status: paused
                    ? storedCouncil.pausedFrom ||
                      (storedCouncil.currentRound === 0
                        ? "MODERATION_PENDING"
                        : "IN_DISCUSSION")
                    : "PAUSED",
                  pausedFrom: paused ? undefined : c.status,
                });
              }}
            >
              {paused ? "Resume Council" : "Pause Council"}
            </button>
            <button
              className="button secondary"
              disabled={!saved}
              onClick={() => {
                if (
                  window.confirm(
                    "Cancel this council? All responses will be preserved.",
                  )
                )
                  { setEdit(false); setViewSelection(null); update({ ...storedCouncil, status: "CANCELLED" }); }
              }}
            >
              Cancel Council
            </button>
          </>
        )}
        <button
          className="button secondary"
          onClick={() => {
            if (
              window.confirm(
                "Restart as a new editable council? This attempt will be preserved.",
              )
            )
              onDuplicate();
          }}
        >
          Restart as new
        </button>
      </Buttons>
      <div className="manual-summary">
        <span>{c.reference}</span>
        <span className="badge">MANUAL COUNCIL</span>
        <span>{label(c.status)}</span>
        <span>
          {moderation ? "Moderation" : `Round ${c.currentRound} of ${c.rounds}`}
        </span>
        <span>
          Overall: {totals.submitted} / {totals.total} submitted
        </span>
        <span>
          {saved ? "Saved locally" : "Saving or unsaved — check storage status"}
        </span>
      </div>
      {frozen && (
        <p className="manual-help" role="status">
          {paused ? "Council paused — resume to continue editing." : "This council is read-only. You can view the discussion and its history, export it, or duplicate it."}
        </p>
      )}
      <div className="manual-workspace">
        <aside className="panel manual-nav">
          <h2>Rounds</h2>
          {Array.from({ length: c.rounds }, (_, i) => i + 1).map((n) => (
            <button
              key={n}
              disabled={n > maxRound(c)}
              className={c.currentRound === n ? "selected-nav" : ""}
              onClick={() => select(n, c.participants[0].id)}
            >
              <strong>Round {n}</strong>
              <span>{roundPlans[c.rounds][n - 1]}</span>
              <small>
                {
                  c.participants.filter(
                    (x) => responseFor(c, n, x.id).status === "SUBMITTED",
                  ).length
                }{" "}
                / {c.participants.length} submitted
              </small>
            </button>
          ))}
          <button
            disabled={
              !Array.from({ length: c.rounds }, (_, i) =>
                roundComplete(c, i + 1),
              ).every(Boolean)
            }
            className={moderation ? "selected-nav" : ""}
            onClick={() => select(0, p.id)}
          >
            <strong>Moderator assessment</strong>
            <small>{label(c.moderator.status)}</small>
          </button>
          {!moderation && (
            <>
              <h2>Participants</h2>
              {c.participants.map((person) => (
                <button
                  key={person.id}
                  className={person.id === p.id ? "selected-nav" : ""}
                  onClick={() => select(c.currentRound, person.id)}
                >
                  <strong>{person.alias}</strong>
                  <small>
                    {label(responseFor(c, c.currentRound, person.id).status)}
                  </small>
                </button>
              ))}
              <button disabled={frozen} onClick={() => nextIncomplete()}>
                Next incomplete →
              </button>
            </>
          )}
        </aside>
        <div className="manual-stack">
          <AdminTabs group="workspace" label="Prompt and response sections" value={workspaceTab} onChange={setWorkspaceTab} disabled={copying} tabs={[{id:"prompt",label:"Prompt & evidence"},{id:"response",label:"Response"},{id:"history",label:"History"}]}/>
          <div className="panel manual-stack" hidden={workspaceTab!=="prompt"} data-tab-panel="workspace:prompt">
            <div className="manual-row">
              <div>
                <div className="eyebrow">
                  {moderation
                    ? "MODERATOR ASSESSMENT"
                    : `ROUND ${c.currentRound} · ${roundPlans[c.rounds][c.currentRound - 1]}`}
                </div>
                <h2>{moderation ? "Moderator" : p.alias}</h2>
                <p>
                  {provider?.name}
                  {!moderation && p.model ? ` · ${p.model}` : ""}
                  {!moderation && p.role ? ` · ${p.role}` : ""}
                </p>
              </div>
              <span className="badge">{label(r.status)}</span>
            </div>
            {moderation && !frozen && (
              <p>
                Use a separate external conversation. The moderator is not an
                authoritative fact verifier.
              </p>
            )}
            {!moderation && (
              <details>
                <summary>Round briefing and evidence</summary>
                <p className="manual-help">
                  Evidence introduced by this round:{" "}
                  {
                    (c.evidence || []).filter(
                      (e) => e.introducedRound <= c.currentRound,
                    ).length
                  }
                  . The briefing appears in newly generated prompts. Editing is
                  disabled after any response in this or a later round has been
                  submitted.
                </p>
                <Field title="Administrator briefing for this round">
                  <textarea
                    maxLength={6000}
                    disabled={
                      evidenceLocked(c, c.currentRound)
                    }
                    value={
                      (c.roundBriefings || []).find(
                        (b) => b.round === c.currentRound,
                      )?.text || ""
                    }
                    onChange={(e) =>
                      update({
                        ...c,
                        roundBriefings: [
                          ...(c.roundBriefings || []).filter(
                            (b) => b.round !== c.currentRound,
                          ),
                          { round: c.currentRound, text: e.target.value },
                        ],
                      })
                    }
                  />
                </Field>
                <EvidenceManager c={c} update={update} />
              </details>
            )}
            {moderation && <details><summary>Structured evidence</summary><EvidenceManager c={c} update={update} /></details>}
            <details open>
              <summary>{frozen ? "Prompt (read-only)" : "Generated prompt and customisation"}</summary>
              {!moderation && (
                <Field title="Context for future prompts">
                  <select
                    disabled={
                      frozen
                    }
                    value={c.context}
                    onChange={(e) =>
                      update({
                        ...c,
                        context: e.target.value as ManualCouncil["context"],
                      })
                    }
                  >
                    <option value="all">All preceding rounds</option>
                    <option value="recent">Most recent completed round</option>
                  </select>
                </Field>
              )}
              <p className="manual-help">
                {prompt.length.toLocaleString()} characters ·{" "}
                {wordCount(prompt).toLocaleString()} words{" "}
                {prompt.length > 40000 && (
                  <span className="warning">
                    · Large prompt: check the external chat’s limits. Nothing is
                    truncated.
                  </span>
                )}
              </p>
              <Field title={readonly ? "Prompt (read-only)" : "Prompt (editable)"}>
                <textarea
                  className="prompt-editor"
                  disabled={frozen}
                  readOnly={readonly}
                  value={prompt}
                  onChange={(e) => {
                    if (readonly) return;
                    setSelectedPrompt("");
                    saveResponse({
                      ...responseRef.current,
                      provenance: provenanceOf(responseRef.current),
                      promptEdit: e.target.value,
                    });
                  }}
                  onFocus={() => {
                    const current = responseRef.current;
                    if (!readonly && current.promptEdit !== null) {
                      const versioned = ensurePrompt(
                        current,
                        generated,
                        current.promptEdit,
                        refs,
                      ).response;
                      if (versioned !== current) saveResponse(versioned);
                    }
                  }}
                  onBlur={() => {
                    const current = responseRef.current;
                    if (!readonly && current.promptEdit !== null) {
                      const versioned = ensurePrompt(
                        current,
                        generated,
                        current.promptEdit,
                        refs,
                      ).response;
                      if (versioned !== current) saveResponse(versioned);
                    }
                  }}
                />
              </Field>
              {!readonly && r.promptEdit !== null && r.promptEdit !== generated && (
                <p className="manual-help">A custom prompt is active. New briefing or evidence changes are reflected in the generated prompt; restore it or update your custom text to include them.</p>
              )}
              {!readonly && promptMismatch && (
                <p className="warning">
                  The current prompt differs from the last successfully copied
                  prompt. Select which version was used before submitting.
                </p>
              )}
              {!readonly &&
                (promptMismatch ||
                  history.prompts.some((x) => x.kind === "copied")) && (
                  <Field title="Prompt used for this response">
                    <select
                      value={selectedPrompt}
                      onChange={(e) => setSelectedPrompt(e.target.value)}
                    >
                      <option value="">
                        {promptMismatch
                          ? "Select a version"
                          : "Last copied (default)"}
                      </option>
                      <option value="current">Current prompt in editor</option>
                      {history.prompts
                        .filter((x) => x.kind === "copied")
                        .map((x) => (
                          <option key={x.id} value={x.id}>
                            {promptNames.get(x.id)} ·{" "}
                            {localTimestamp(x.createdAt)}
                          </option>
                        ))}
                    </select>
                  </Field>
                )}
              {!readonly && (
                <p className="manual-help">
                  Submitting confirms the selected prompt as reported by the
                  administrator; external usage is not verified.
                </p>
              )}
              <Buttons>
                <button
                  className="button"
                  disabled={copying || frozen}
                  onClick={copyPrompt}
                >
                  Copy {moderation ? "Moderator " : ""}Prompt
                </button>
                <button
                  className="button secondary"
                  disabled={readonly || r.promptEdit === null}
                  onClick={() => {
                    setSelectedPrompt("");
                    saveResponse({
                      ...ensurePrompt(
                        responseRef.current,
                        generated,
                        prompt,
                        refs,
                      ).response,
                      promptEdit: null,
                    });
                  }}
                >
                  Restore generated prompt
                </button>
                {!frozen && <ProviderLink provider={provider} />}
                <button type="button" className="button secondary" onClick={()=>setWorkspaceTab("response")}>Open response →</button>
              </Buttons>
            </details>
          </div>
          <div className="panel manual-stack" hidden={workspaceTab!=="response"} data-tab-panel="workspace:response">
            <div className="manual-row"><div><div className="eyebrow">{moderation?"MODERATION":"ROUND "+c.currentRound}</div><h2>{moderation?"Moderator":p.alias}</h2><p>{provider?.name}</p></div><span className="badge">{label(r.status)}</span></div>
            <h2>
              {moderation ? "Moderator assessment" : "Pasted AI response"}
            </h2>
            {!frozen && <p>
              Paste the external response as plain text or Markdown. Synexa does
              not generate responses in Manual Mode.
            </p>}
            {r.status === "NEEDS_REVIEW" && (
              <p className="warning">
                An earlier response changed. Review this response and prompt
                before resubmitting.
              </p>
            )}
            {c.blind &&
              r.draft &&
              c.providerSnapshot.some(
                (v) =>
                  v.name.length > 3 &&
                  r.draft.toLowerCase().includes(v.name.toLowerCase()),
              ) && (
                <p className="warning">
                  Possible provider identity in response. Review this before
                  using a blind preview.
                </p>
              )}
            {!readonly && r.submitted && (
              <>
                <Field title="Revision type">
                  <select
                    value={revisionKind}
                    onChange={(e) =>
                      setRevisionKind(e.target.value as typeof revisionKind)
                    }
                  >
                    <option value="corrected-capture">Corrected capture</option>
                    <option value="new-response">New AI response</option>
                    <option value="editorial">
                      Editorial variant (not discussion input)
                    </option>
                  </select>
                </Field>
                <Field title="Reason for revision">
                  <input
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </Field>
              </>
            )}
            {promptPasted && <p className="warning" role="alert">This looks like a Synexa-generated prompt rather than an AI response. Check the pasted text before submitting.</p>}
            <Field title={frozen ? "Response (read-only)" : "Response editor"}>
              <textarea
                className="response-editor"
                disabled={frozen}
                value={r.draft}
                readOnly={readonly}
                onPaste={pasteResponse}
                onChange={(e) => {
                  if (readonly) return;
                  const current = responseRef.current;
                  saveResponse({
                    ...current,
                    draft: mergeTextareaEdit(current.draft, e.target.value),
                    status:
                      current.status === "SUBMITTED" ||
                      current.status === "NEEDS_REVIEW"
                        ? current.status
                        : "DRAFT_SAVED",
                  });
                }}
              />
            </Field>
            <p>
              {wordCount(r.draft)} words · {r.draft.length} characters{" "}
              {wordCount(r.draft) >
                (moderation ? c.moderatorWords : c.wordLimit) && (
                <span className="warning">
                  · Exceeds requested word target; text will not be truncated.
                </span>
              )}
            </p>
            <details>
              <summary>Private administrative details</summary>
              <Field title="Source conversation URL">
                <input
                  disabled={frozen}
                  readOnly={readonly}
                  value={r.sourceUrl}
                  onChange={(e) =>
                    saveResponse({ ...r, sourceUrl: e.target.value })
                  }
                />
              </Field>
              <Field title="Editorial notes">
                <textarea
                  disabled={frozen}
                  readOnly={readonly}
                  value={r.editorialNotes}
                  onChange={(e) =>
                    saveResponse({ ...r, editorialNotes: e.target.value })
                  }
                />
              </Field>
              <Field title="Verification notes">
                <textarea
                  disabled={frozen}
                  readOnly={readonly}
                  value={r.verificationNotes}
                  onChange={(e) =>
                    saveResponse({ ...r, verificationNotes: e.target.value })
                  }
                />
              </Field>
            </details>
            {error && (
              <p className="warning" role="alert">
                {error}
              </p>
            )}
            <Buttons>
              {r.status === "SUBMITTED" &&
              !edit &&
              !frozen ? (
                <button
                  className="button secondary"
                  onClick={() => {
                    setRevisionKind("corrected-capture");
                    setReason("");
                    setEdit(true);
                  }}
                >
                  Edit submitted response
                </button>
              ) : (
                <>
                  <button
                    className="button secondary"
                    disabled={readonly}
                    onClick={() => {
                      if (
                        saveResponse({
                          ...r,
                          status:
                            r.status === "NEEDS_REVIEW"
                              ? "NEEDS_REVIEW"
                              : "DRAFT_SAVED",
                        })
                      )
                        setNotice("Draft queued for saving.");
                    }}
                  >
                    Save Draft
                  </button>
                  <button
                    className="button secondary"
                    disabled={readonly}
                    onClick={() => {
                      if (
                        window.confirm(
                          "Clear this draft? Submitted responses will be preserved.",
                        )
                      )
                        saveResponse({
                          ...r,
                          draft: "",
                          status: r.submitted ? r.status : "NOT_STARTED",
                        });
                    }}
                  >
                    Clear Draft
                  </button>
                  <button
                    className="button"
                    disabled={readonly}
                    onClick={() => submit(false)}
                  >
                    {revisionKind === "editorial" && r.submitted
                      ? "Save editorial variant"
                      : "Submit Response"}
                  </button>
                  {!moderation &&
                    !(revisionKind === "editorial" && r.submitted) && (
                      <button
                        className="button"
                        disabled={readonly}
                        onClick={() => submit(true)}
                      >
                        Save and Next →
                      </button>
                    )}
                  {edit && !frozen && (
                    <button
                      className="button secondary"
                      onClick={() => {
                        saveResponse({ ...r, draft: r.submitted });
                        setEdit(false);
                      }}
                    >
                      Cancel Edit
                    </button>
                  )}
                </>
              )}
            </Buttons>
          </div>
          <div className="panel manual-stack" hidden={workspaceTab!=="history"} data-tab-panel="workspace:history">
            <h2>{moderation?"Moderator":p.alias} · response history</h2>
            <ProvenanceHistory
              key={`${c.id}:${r.round}:${r.participantId}`}
              response={r}
            />
          </div>
        </div>
      </div>
    </>
  );
}

function Review({
  c,
  readOnly,
  blind,
  setBlind,
  update,
  onBack,
  onVideo,
  onPublish,
}: {
  c: ManualCouncil;
  readOnly: boolean;
  blind: boolean;
  setBlind: (x: boolean) => void;
  update: (c: ManualCouncil) => boolean;
  onBack: () => void;
  onVideo: () => void;
  onPublish: () => void;
}) {
  const [reviewTab,setReviewTab]=useState<string>("overview");
  const ready = canComplete(c);
  const report=splitModeratorReport(c.moderator.submitted);
  return (
    <>
      <Buttons>
        <button className="button secondary" onClick={onBack}>
          ← Workspace
        </button>
        {videoEligible(c) && <button className="button" onClick={onVideo}>Open video studio</button>}
        {c.status === "COMPLETED" && <button className="button" disabled={readOnly} onClick={onPublish}>Prepare publication</button>}
        <button className="button secondary" onClick={() => setBlind(!blind)}>
          {blind ? "Administrator view" : "Blind preview"}
        </button>
        <button
          className="button secondary"
          onClick={() =>
            download(
              `${c.reference}-private.json`,
              exportJson(c),
              "application/json",
            )
          }
        >
          Export private JSON
        </button>
        <button
          className="button secondary"
          onClick={() =>
            download(
              `${c.reference}-transcript.md`,
              markdown(c, !blind),
              "text/markdown",
            )
          }
        >
          Export {blind ? "blind " : ""}Markdown
        </button>
        <button
          className="button"
          disabled={
            readOnly ||
            !ready ||
            isCouncilReadOnly(c)
          }
          onClick={() =>
            update({
              ...c,
              status: "COMPLETED",
              completedAt: new Date().toISOString(),
            })
          }
        >
          Mark as Completed
        </button>
      </Buttons>
      <p className="manual-help">
        {blind
          ? "Blind preview hides provider identities, models and private administrative notes. Review the text itself for identifying information."
          : "Administrator view includes private notes. JSON export is a private backup; Markdown excludes private administrative data."}{" "}
        Completion does not publish this discussion.
      </p>
      {!ready && (
        <p className="warning">
          All participant responses and the moderator assessment must be
          submitted and reviewed before completion.
        </p>
      )}
      <AdminTabs group="review" label="Council review sections" value={reviewTab} onChange={setReviewTab} tabs={[
        {id:"overview",label:"Overview"},
        ...Array.from({length:c.rounds},(_,i)=>({id:"round-"+(i+1),label:"Round "+(i+1)})),
        {id:"moderator",label:"Moderator report"}
      ]}/>
      <div className="panel manual-stack" hidden={reviewTab!=="overview"}>
        <div className="eyebrow">
          {c.reference} · {label(c.status)}
        </div>
        <h2>{c.title}</h2>
        <p className="preserve">{c.topic}</p>
        <h3>Background</h3>
        <p className="preserve">{c.background || "None supplied"}</p>
        <h3>Supporting information</h3>
        <p className="preserve">{c.supporting || "None supplied"}</p>
        <p>
          {c.category} · {c.discussionType} · {c.language} · {c.rounds} rounds ·{" "}
          {c.wordLimit} words per response
        </p>
        {!blind && (
          <p>
            Participants:{" "}
            {c.participants
              .map(
                (p) =>
                  `${p.alias} (${c.providerSnapshot.find((x) => x.id === p.providerId)?.name || "unknown"}${p.model ? `, ${p.model}` : ""})`,
              )
              .join(" · ")}
          </p>
        )}
        <h3>References</h3>
        {c.references.map((r, i) => (
          <p key={i}>
            {r.label || "Reference"}: {r.url}
          </p>
        ))}
        {!blind && (
          <details><summary>Structured evidence and round briefings</summary>
            {(c.evidence ?? []).map(item => <article className="entry" key={item.id}>
              <strong>{item.title} · Round {item.introducedRound} · {item.reviewStatus} (not independently verified)</strong>
              <p className="preserve">{item.content}</p><p className="preserve">{item.sourceLabel} {item.sourceUrl}</p>
            </article>)}
            {(c.roundBriefings ?? []).filter(b => b.text.trim()).map(b => <article key={b.round} className="entry"><strong>Round {b.round} briefing</strong><p className="preserve">{b.text}</p></article>)}
          </details>
        )}
        {c.completedAt && <p>Completed {localTimestamp(c.completedAt)}</p>}
      </div>
      {Array.from({ length: c.rounds }, (_, i) => i + 1).map((n) => (
        <div className="panel review-round" key={n} hidden={reviewTab!=="round-"+n}>
          <h2>
            Round {n}: {roundPlans[c.rounds][n - 1]}
          </h2>
          {c.participants.map((p) => {
            const r = responseFor(c, n, p.id);
            return (
              <details className="entry" key={p.id}>
                <summary>{p.alias} · {label(r.status)} · {wordCount(r.submitted)} words</summary>
                <div>
                  <strong>
                    {p.alias}
                    {!blind &&
                      ` · ${r.provider || c.providerSnapshot.find((v) => v.id === p.providerId)?.name || ""}${r.model ? ` · ${r.model}` : ""}`}
                  </strong>
                  <span className="review-status">
                    {label(r.status)} · {wordCount(r.submitted)} words
                  </span>
                  {c.blind &&
                    r.submitted &&
                    c.providerSnapshot.some(
                      (v) =>
                        v.name.length > 3 &&
                        r.submitted
                          .toLowerCase()
                          .includes(v.name.toLowerCase()),
                    ) && (
                      <p className="warning">
                        Possible provider identity in response; review before
                        sharing.
                      </p>
                    )}
                  <p className="preserve">
                    {r.submitted || "No submitted response."}
                  </p>
                  {!blind && (
                    <p className="preserve">
                      {[r.sourceUrl, r.editorialNotes, r.verificationNotes]
                        .filter(Boolean)
                        .join("\n")}
                    </p>
                  )}
                </div>
              </details>
            );
          })}
        </div>
      ))}
      <div className="panel review-round" hidden={reviewTab!=="moderator"}>
        <h2>Moderator research report</h2>
        <p className="preserve">{report.report || "Not submitted."}</p>
        {report.report && <button className="button secondary" onClick={()=>download(c.reference+"-research-report.md",report.report,"text/markdown;charset=utf-8")}>Download research report</button>}
        {report.spoken && <details><summary>Spoken moderator conclusion</summary><p className="preserve">{report.spoken}</p></details>}
        {report.malformed && <p className="warning">Spoken conclusion markers are incomplete. Review the video narration separately.</p>}
        <p>
          {label(c.moderator.status)} · {wordCount(c.moderator.submitted)} words
        </p>
        {!blind && (
          <p className="preserve">
            {[
              c.moderator.sourceUrl,
              c.moderator.editorialNotes,
              c.moderator.verificationNotes,
            ]
              .filter(Boolean)
              .join("\n")}
          </p>
        )}
      </div>
    </>
  );
}
