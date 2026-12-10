
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import {
  Database,
  Download,
  FileSpreadsheet,
  History,
  PauseCircle,
  RefreshCw,
  ShieldCheck,
  Upload,
} from "lucide-react";

import type {
  DesktopApi,
  StaffIdentity,
} from "./api";

import {
  fieldNames,
  fields,
  guessMapping,
  importLabels,
  isKind,
  supportedKinds,
  type Issue,
} from "../../../src/lib/imports/model";

import type {
  DatasetReview,
  DatasetSettings,
  ImportJob,
  ReviewResponse,
  WorkflowProgress,
} from "../../../src/lib/imports/workflow";

import {
  migrationRequest,
  validateMigrationFile,
} from "./native-migration-api";

import {
  requireDataManagementAccess,
} from "./data-management-api";

import {
  useResource,
} from "./stock-hooks";

import "./stock-workspace.css";

/* =========================================================
   GOLDEN ROSE PERFUME
   NATIVE MIGRATION WORKSPACE
   ========================================================= */

interface Props {
  api: DesktopApi;
  staff: StaffIdentity;
}

type ImportHistory = {
  jobs: ImportJob[];

  packages: Array<{
    id: string;
    filename: string;
    source: string;
  }>;

  packageError?: string;
};

type OdooReview = {
  headers: string[];
  mapping: Record<string, number>;
  fields: Record<string, string>;
  requiredFields: string[];
  rowCount: number;
  fileHash: string;
  issues: string[];
  issueCount: number;
  ready: boolean;
  preview: string[][];
};

type OdooBatch = {
  id: string;
  filename: string;
  rowCount: number;
  matched: number;
  unmatched: number;
  status: string;
  createdAt: string;
};

type OdooHistory = {
  batches: OdooBatch[];
};

type OdooStageResult = {
  ok: boolean;
  id: string;
  rowCount?: number;
  matched?: number;
  unmatched?: number;
  alreadyStaged?: boolean;
  postedToRevenue?: boolean;
  inventoryChanged?: boolean;
};

const SHA256 =
  /^[a-f0-9]{64}$/i;

const UUID =
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

/* =========================================================
   SHARED HELPERS
   ========================================================= */

function errorText(error: unknown) {
  return error instanceof Error
    ? error.message
    : "The migration operation could not complete.";
}

function dateLabel(value: string) {
  const date = new Date(value);

  if (!Number.isFinite(date.getTime())) {
    return "Date unavailable";
  }

  return new Intl.DateTimeFormat(
    "en-NG",
    {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Africa/Lagos",
    },
  ).format(date);
}

/* =========================================================
   EXCLUSIVE OPERATIONS

   Prevent multiple import requests from the
   same workspace.

   Pausing stops after the current server batch.
   It does not pretend to roll back work already
   accepted by the server.
   ========================================================= */

function useMigrationTask() {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const lock = useRef(false);
  const alive = useRef(true);
  const pause = useRef(false);

  useEffect(() => {
    alive.current = true;

    return () => {
      alive.current = false;
      pause.current = true;
    };
  }, []);

  async function run(
    message: string,
    operation: () => Promise<void>,
  ) {
    if (lock.current || !alive.current) {
      return;
    }

    lock.current = true;
    pause.current = false;

    setBusy(message);
    setError("");
    setNotice("");

    try {
      await operation();

    } catch (issue) {
      if (alive.current) {
        setError(errorText(issue));
      }

    } finally {
      lock.current = false;

      if (alive.current) {
        setBusy("");
      }
    }
  }

  return {
    busy,
    error,
    notice,
    setError,
    setNotice,
    alive,
    pause,
    run,

    stopAfterBatch() {
      pause.current = true;

      setNotice(
        "Pause requested. The current server batch will finish before processing stops.",
      );
    },
  };
}

function TaskFeedback({
  task,
}: {
  task: ReturnType<typeof useMigrationTask>;
}) {
  return (
    <>
      {task.busy && (
        <p role="status" className="gs-notice">
          {task.busy}
        </p>
      )}

      {task.error && (
        <p role="alert" className="gs-notice gs-notice--error">
          {task.error}
        </p>
      )}

      {task.notice && (
        <p role="status" className="gs-notice">
          {task.notice}
        </p>
      )}
    </>
  );
}

function FilePicker({
  file,
  disabled,
  choose,
}: {
  file: File | null;
  disabled: boolean;
  choose: (file: File) => void;
}) {
  return (
    <div className="gs-panel">
      <FileSpreadsheet size={24} />

      <label>
        Select import file

        <input
          type="file"
          accept=".csv,.xlsx,.json,.zip"
          disabled={disabled}
          onChange={event => {
            const next =
              event.currentTarget.files?.[0];

            event.currentTarget.value = "";

            if (next) choose(next);
          }}
        />
      </label>

      <p className="gs-muted">
        CSV, XLSX, JSON or ZIP · Up to 4 MB.
      </p>

      {file && (
        <p>
          <strong>{file.name}</strong>

          {" · "}

          {(file.size / 1024).toFixed(1)} KB
        </p>
      )}
    </div>
  );
}

/* =========================================================
   DOWNLOAD VALIDATION AND IMPORT REPORTS
   ========================================================= */

function downloadIssues(
  issues: Array<Issue & {
    dataset?: string;
  }>,
) {
  const cell = (
    value: string | number,
  ) => {
    const text = String(value);

    const safe =
      /^(?:[\t\r\n]|[\s\u200b\u200e\u200f\u2060]*[=+@＝＋－＠-])/u
        .test(text)
        ? "'" + text
        : text;

    return '"' +
      safe.replaceAll('"', '""') +
      '"';
  };

  const rows = [
    ["Dataset", "Row", "Status", "Message"],

    ...issues.map(issue => [
      issue.dataset ?? "",
      issue.row,
      issue.status,
      issue.message,
    ]),
  ];

  const content =
    "\uFEFF" +
    rows.map(
      row => row.map(cell).join(","),
    ).join("\r\n") +
    "\r\n";

  const url =
    URL.createObjectURL(
      new Blob(
        [content],
        {
          type: "text/csv;charset=utf-8",
        },
      ),
    );

  const link =
    document.createElement("a");

  link.href = url;

  link.download =
    "golden-rose-import-issues.csv";

  link.style.display =
    "none";

  try {
    document.body.appendChild(link);
    link.click();

  } finally {
    link.remove();

    window.setTimeout(
      () => URL.revokeObjectURL(url),
      60000,
    );
  }
}

/* =========================================================
   IMPORT RESPONSE VALIDATION
   ========================================================= */

function checkedWorkflow(
  value: WorkflowProgress,
  expectedId?: string,
) {
  if (
    !value ||
    !SHA256.test(value.id) ||
    (expectedId && value.id !== expectedId) ||
    !Array.isArray(value.datasets) ||
    ![
      "in progress",
      "complete",
      "failed",
      "paused",
    ].includes(value.status)
  ) {
    throw new Error(
      "The import service returned invalid workflow information.",
    );
  }

  return value;
}

function checkedJob(
  value: ImportJob,
  expectedId?: string,
) {
  if (
    !value ||
    !UUID.test(value.id) ||
    (expectedId && value.id !== expectedId) ||
    !isKind(value.kind) ||
    !Array.isArray(value.issues) ||
    ![
      "uploading",
      "ready",
      "processing",
      "complete",
      "cancelled",
    ].includes(value.status)
  ) {
    throw new Error(
      "The import service returned invalid dataset information.",
    );
  }

  return value;
}

function JobSummary({
  job,
}: {
  job: ImportJob;
}) {
  return (
    <div className="gs-panel">
      <strong>
        {importLabels[job.kind]}
      </strong>

      <p>
        Status:{" "}

        {job.status === "complete" &&
         job.invalid > 0
          ? "Completed with errors"
          : job.status}
      </p>

      <p>
        {job.expected} expected ·{" "}

        {job.staged} staged ·{" "}

        {job.new + job.updated} imported ·{" "}

        {job.skipped} skipped ·{" "}

        {job.invalid} errors
      </p>

      <progress
        aria-label="Dataset processing progress"
        max={Math.max(1, job.expected)}
        value={Math.min(
          job.expected,
          job.new +
            job.updated +
            job.skipped +
            job.invalid,
        )}
        style={{ width: "100%" }}
      />
    </div>
  );
}

/* =========================================================
   CATALOGUE IMPORT AND RECOVERY
   ========================================================= */

function CatalogueMigration({
  api,
  staff,
}: Props) {
  const task =
    useMigrationTask();

  const [file, setFile] =
    useState<File | null>(null);

  const [review, setReview] =
    useState<ReviewResponse | null>(null);

  const [settings, setSettings] =
    useState<DatasetSettings[]>([]);

  const [source, setSource] =
    useState("");

  const [dirty, setDirty] =
    useState(true);

  const [progress, setProgress] =
    useState<WorkflowProgress | null>(null);

  const [job, setJob] =
    useState<ImportJob | null>(null);

  const storageKey =
    `golden-rose-native-import:${staff.id}`;

  const [remembered, setRemembered] =
    useState(() => {
      try {
        const id =
          localStorage.getItem(storageKey);

        return id && SHA256.test(id)
          ? id
          : "";

      } catch {
        return "";
      }
    });

  const historyLoader =
    useCallback(async () => {
      const result =
        await migrationRequest<ImportHistory>(
          api,
          staff,
          "catalogue",
        );

      if (
        !Array.isArray(result.jobs) ||
        !Array.isArray(result.packages)
      ) {
        throw new Error(
          "Invalid import history.",
        );
      }

      return result;
    }, [api, staff]);

  const history =
    useResource(historyLoader);

  function remember(id: string) {
    if (!SHA256.test(id)) return;

    setRemembered(id);

    try {
      localStorage.setItem(
        storageKey,
        id,
      );
    } catch {
      /*
       * Authoritative recovery history is also
       * maintained on the existing server.
       */
    }
  }

  function chooseFile(next: File) {
    if (task.busy) return;

    try {
      validateMigrationFile(next);

      setFile(next);
      setReview(null);
      setSettings([]);
      setSource("");
      setProgress(null);
      setJob(null);
      setDirty(true);

      task.setError("");
      task.setNotice("");

    } catch (error) {
      task.setError(
        errorText(error),
      );
    }
  }

  function reviewFile() {
    if (!file) return;

    setDirty(true);

    void task.run(
      "Reviewing catalogue file…",

      async () => {
        const form =
          new FormData();

        form.set(
          "file",
          file,
        );

        form.set(
          "source",
          source.trim().toLowerCase(),
        );

        form.set(
          "settings",
          JSON.stringify(settings),
        );

        const result =
          await migrationRequest<ReviewResponse>(
            api,
            staff,
            "catalogue",
            {},
            form,
          );

        if (
          !Array.isArray(result.datasets) ||
          typeof result.source !== "string"
        ) {
          throw new Error(
            "The catalogue review response is incomplete.",
          );
        }

        if (!task.alive.current) return;

        setReview(result);
        setSource(result.source);
        setDirty(false);
        setJob(null);

        if (result.existing) {
          const existing =
            checkedWorkflow(result.existing);

          setProgress(existing);
          remember(existing.id);

          task.setNotice(
            "This import already exists. Review its saved progress.",
          );

        } else {
          setProgress(null);

          task.setNotice(
            "Review finished. No catalogue changes have been applied.",
          );
        }
      },
    );
  }

  function updateDataset(
    item: DatasetReview,
    patch: Omit<DatasetSettings, "key">,
  ) {
    setDirty(true);

    setSettings(current => [
      ...current.filter(
        entry => entry.key !== item.key,
      ),

      {
        ...current.find(
          entry => entry.key === item.key,
        ),

        ...patch,

        key: item.key,
      },
    ]);
  }

  function openWorkflow(id: string) {
    if (!SHA256.test(id)) return;

    void task.run(
      "Loading saved import…",

      async () => {
        const result =
          checkedWorkflow(
            await migrationRequest<WorkflowProgress>(
              api,
              staff,
              "catalogue",
              { workflow: id },
            ),
            id,
          );

        if (!task.alive.current) return;

        setProgress(result);
        setJob(null);
        remember(id);
      },
    );
  }

  function openJob(id: string) {
    if (!UUID.test(id)) return;

    void task.run(
      "Loading saved dataset…",

      async () => {
        const result =
          checkedJob(
            await migrationRequest<ImportJob>(
              api,
              staff,
              "catalogue",
              { job: id },
            ),
            id,
          );

        if (!task.alive.current) return;

        setJob(result);
        setProgress(null);
      },
    );
  }

  /* ==========================================
     START OR RESUME A REVIEWED IMPORT
     ========================================== */

  function runWorkflow(
    existing?: WorkflowProgress,
  ) {
    const approval =
      review?.approval;

    if (
      !existing &&
      (
        !approval ||
        dirty ||
        !SHA256.test(approval.plan.id) ||
        !SHA256.test(approval.signature)
      )
    ) {
      return;
    }

    if (
      !existing &&
      !window.confirm(
        "Apply the reviewed catalogue changes? Existing products may be updated according to the validated import plan.",
      )
    ) {
      return;
    }

    void task.run(
      "Processing reviewed catalogue records…",

      async () => {
        try {
          let current: WorkflowProgress;

          if (existing) {
            /*
             * Reload authoritative state before
             * resuming an interrupted operation.
             */

            current =
              checkedWorkflow(
                await migrationRequest<WorkflowProgress>(
                  api,
                  staff,
                  "catalogue",
                  {
                    workflow:
                      existing.id,
                  },
                ),
                existing.id,
              );

          } else {
            if (!approval) return;

            remember(approval.plan.id);

            current =
              checkedWorkflow(
                await migrationRequest<WorkflowProgress>(
                  api,
                  staff,
                  "catalogue",
                  {},
                  {
                    action: "start",
                    ...approval,
                  },
                ),
                approval.plan.id,
              );
          }

          if (!task.alive.current) return;

          setProgress(current);
          setJob(null);

          while (
            task.alive.current &&
            !task.pause.current &&
            [
              "in progress",
              "paused",
            ].includes(current.status)
          ) {
            const next =
              checkedWorkflow(
                await migrationRequest<WorkflowProgress>(
                  api,
                  staff,
                  "catalogue",
                  {},
                  {
                    action: "step",
                    id: current.id,
                  },
                ),
                current.id,
              );

            if (!task.alive.current) return;

            if (
              JSON.stringify(next) ===
              JSON.stringify(current)
            ) {
              throw new Error(
                "The import did not advance. Review its saved state before resuming.",
              );
            }

            current = next;

            setProgress(current);
          }

          if (!task.alive.current) return;

          task.setNotice(
            current.status === "complete"
              ? "Catalogue import complete. Refresh Products to view the new catalogue."
              : current.status === "failed"
                ? "Import stopped because a dataset contains errors. Download the issue report."
                : "Import paused. Saved progress remains available for recovery.",
          );

        } finally {
          if (task.alive.current) {
            history.refresh();
          }
        }
      },
    );
  }

  /* ==========================================
     RECOVER AN INDIVIDUAL DATASET
     ========================================== */

  function resumeJob(existing: ImportJob) {
    if (
      !window.confirm(
        "Resume processing this saved import dataset?",
      )
    ) {
      return;
    }

    void task.run(
      "Resuming saved dataset…",

      async () => {
        try {
          let current =
            checkedJob(
              await migrationRequest<ImportJob>(
                api,
                staff,
                "catalogue",
                { job: existing.id },
              ),
              existing.id,
            );

          if (!task.alive.current) return;

          if (current.status === "cancelled") {
            current =
              checkedJob(
                await migrationRequest<ImportJob>(
                  api,
                  staff,
                  "catalogue",
                  {},
                  {
                    action: "resume",
                    job: current.id,
                  },
                ),
                current.id,
              );
          }

          if (!task.alive.current) return;

          setJob(current);

          while (
            task.alive.current &&
            !task.pause.current &&
            [
              "ready",
              "processing",
            ].includes(current.status)
          ) {
            const next =
              checkedJob(
                await migrationRequest<ImportJob>(
                  api,
                  staff,
                  "catalogue",
                  {},
                  {
                    action: "apply",
                    job: current.id,
                  },
                ),
                current.id,
              );

            if (!task.alive.current) return;

            if (
              JSON.stringify(next) ===
              JSON.stringify(current)
            ) {
              throw new Error(
                "The saved dataset did not advance. Check import history.",
              );
            }

            current = next;

            setJob(current);
          }

          if (!task.alive.current) return;

          task.setNotice(
            "Dataset status refreshed. Review the recorded results.",
          );

        } finally {
          if (task.alive.current) {
            history.refresh();
          }
        }
      },
    );
  }

  const reviewIssues =
    review?.datasets.flatMap(
      item =>
        item.issues.map(issue => ({
          ...issue,
          dataset: item.name,
        })),
    ) ?? [];

  const progressIssues =
    progress?.datasets.flatMap(
      item =>
        item.job?.issues.map(issue => ({
          ...issue,
          dataset: item.name,
        })) ?? [],
    ) ?? [];

  return (
    <section className="gs-workspace">
      <header className="gs-heading">
        <div>
          <span className="gs-kicker">
            NATIVE CATALOGUE MIGRATION
          </span>

          <h2>Import products</h2>

          <p>
            Upload, review and import products,
            variants, brands and categories.
          </p>
        </div>
      </header>

      <FilePicker
        file={file}
        disabled={Boolean(task.busy)}
        choose={chooseFile}
      />

      <section className="gs-panel">
        <label>
          Source key

          <input
            value={source}
            maxLength={64}
            disabled={Boolean(task.busy)}
            placeholder="Automatic detection"
            onChange={event => {
              setSource(event.target.value);
              setDirty(true);
            }}
          />
        </label>

        <p className="gs-muted">
          Use the same source key for repeated
          exports from the same business system.
        </p>

        <button
          type="button"
          className="gd-primary"
          disabled={
            !file || Boolean(task.busy)
          }
          onClick={reviewFile}
        >
          <FileSpreadsheet size={17} />

          Review file
        </button>
      </section>

      <TaskFeedback task={task} />

      {review && !progress && (
        <section className="gs-panel">
          <h3>Review datasets</h3>

          {review.images > 0 && (
            <p className="gs-muted">
              {review.images} images found.
              Product photography is attached
              separately through catalogue management.
            </p>
          )}

          <fieldset
            disabled={Boolean(task.busy)}
            style={{ border: 0, padding: 0, minWidth: 0 }}
          >
            {review.datasets.map(item => {
              const override =
                settings.find(
                  entry => entry.key === item.key,
                );

              const kind =
                override?.kind ?? item.kind;

              const mapping =
                override?.mapping ?? item.mapping;

              return (
                <details
                  className="gs-panel"
                  key={item.key}
                  open={item.error ? true : undefined}
                >
                  <summary>
                    <strong>
                      {kind
                        ? importLabels[kind]
                        : item.name}
                    </strong>

                    {" · "}

                    {item.name}
                  </summary>

                  <p>
                    {item.counts.new} new ·{" "}

                    {item.counts.updated} updates ·{" "}

                    {item.counts.skipped} skipped ·{" "}

                    {item.counts.invalid} invalid ·{" "}

                    {item.counts.unverified} unverified
                  </p>

                  {item.error && (
                    <p role="alert">
                      {item.error}
                    </p>
                  )}

                  {!item.generated &&
                   item.headers.length > 0 && (
                    <label>
                      Record type

                      <select
                        value={kind ?? ""}
                        onChange={event => {
                          const selected =
                            event.target.value;

                          if (!isKind(selected)) {
                            return;
                          }

                          updateDataset(
                            item,
                            {
                              kind: selected,

                              mapping: guessMapping(
                                item.headers,
                                selected,
                                "odoo",
                              ),
                            },
                          );
                        }}
                      >
                        <option value="" disabled>
                          Choose record type
                        </option>

                        {supportedKinds.map(option => (
                          <option
                            key={option}
                            value={option}
                          >
                            {importLabels[option]}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  {kind && (
                    <div className="gs-form-grid">
                      {fieldNames(kind).map(field => (
                        <label key={field}>
                          {fields[field][0]}

                          <select
                            value={mapping[field] ?? ""}
                            onChange={event => {
                              const next = {
                                ...mapping,
                              };

                              if (event.target.value === "") {
                                delete next[field];
                              } else {
                                next[field] =
                                  Number(event.target.value);
                              }

                              updateDataset(
                                item,
                                {
                                  kind,
                                  mapping: next,
                                },
                              );
                            }}
                          >
                            <option value="">
                              Unmapped
                            </option>

                            {item.headers.map(
                              (header, index) => (
                                <option
                                  key={index}
                                  value={index}
                                >
                                  {index + 1}. {header}
                                </option>
                              ),
                            )}
                          </select>
                        </label>
                      ))}
                    </div>
                  )}

                  {item.rows.length > 0 && (
                    <section className="gs-panel">
                      <h4>Sample review results</h4>

                      {item.rows.map(row => (
                        <p key={row.row}>
                          Row {row.row} ·{" "}

                          {row.name || "Unnamed record"}

                          {" — "}

                          {row.status}: {row.message}
                        </p>
                      ))}
                    </section>
                  )}
                </details>
              );
            })}
          </fieldset>

          {dirty && (
            <p role="status">
              Column mapping or source settings
              changed. Review the file again
              before importing.
            </p>
          )}

          {reviewIssues.length > 0 && (
            <div className="gs-actions">
              <button
                type="button"
                className="gd-secondary"
                onClick={() =>
                  downloadIssues(reviewIssues)
                }
              >
                <Download size={16} />

                Download review report
              </button>
            </div>
          )}

          <div className="gs-actions">
            {dirty && (
              <button
                type="button"
                className="gd-secondary"
                disabled={Boolean(task.busy)}
                onClick={reviewFile}
              >
                Review changes
              </button>
            )}

            <button
              type="button"
              className="gd-primary"
              disabled={
                Boolean(task.busy) ||
                dirty ||
                !review.approval
              }
              onClick={() =>
                runWorkflow()
              }
            >
              <Upload size={17} />

              Import reviewed records
            </button>
          </div>
        </section>
      )}

      {progress && (
        <section className="gs-panel">
          <h3>
            Saved import progress
          </h3>

          <p>
            {progress.filename}
            {" · "}
            {progress.status}
          </p>

          {progress.datasets.map(item => (
            <div key={item.key}>
              {item.job ? (
                <JobSummary job={item.job} />
              ) : (
                <p>
                  {item.name} — waiting to process{" "}
                  {item.expected} reviewed rows.
                </p>
              )}
            </div>
          ))}

          <div className="gs-actions">
            {[
              "in progress",
              "paused",
            ].includes(progress.status) &&
              !task.busy && (
                <button
                  type="button"
                  className="gd-primary"
                  onClick={() =>
                    runWorkflow(progress)
                  }
                >
                  Resume import
                </button>
              )}

            {progressIssues.length > 0 && (
              <button
                type="button"
                className="gd-secondary"
                onClick={() =>
                  downloadIssues(progressIssues)
                }
              >
                <Download size={16} />

                Download import report
              </button>
            )}
          </div>
        </section>
      )}

      {job && (
        <section className="gs-panel">
          <h3>{job.filename}</h3>

          <JobSummary job={job} />

          {job.status === "uploading" && (
            <p>
              Select the original export and source
              key to finish staging this dataset.
            </p>
          )}

          <div className="gs-actions">
            {[
              "ready",
              "processing",
              "cancelled",
            ].includes(job.status) && (
              <button
                type="button"
                className="gd-primary"
                disabled={Boolean(task.busy)}
                onClick={() =>
                  resumeJob(job)
                }
              >
                Resume dataset
              </button>
            )}

            {job.issues.length > 0 && (
              <button
                type="button"
                className="gd-secondary"
                onClick={() =>
                  downloadIssues(job.issues)
                }
              >
                Download dataset report
              </button>
            )}
          </div>
        </section>
      )}

      {task.busy &&
       (progress || job || task.busy.startsWith("Processing")) && (
        <button
          type="button"
          className="gd-secondary"
          onClick={task.stopAfterBatch}
        >
          <PauseCircle size={17} />

          Pause after current batch
        </button>
      )}

      <section className="gs-panel">
        <div className="gs-section-heading">
          <h3>
            <History size={19} />

            Import history
          </h3>

          <button
            type="button"
            className="gd-secondary"
            disabled={
              Boolean(task.busy) ||
              history.loading
            }
            onClick={history.refresh}
          >
            <RefreshCw size={16} />

            Refresh
          </button>
        </div>

        {remembered && (
          <button
            type="button"
            className="gd-secondary"
            disabled={Boolean(task.busy)}
            onClick={() =>
              openWorkflow(remembered)
            }
          >
            Recover last selected import
          </button>
        )}

        {history.loading && (
          <p role="status">
            Retrieving import history…
          </p>
        )}

        {history.error && (
          <p role="alert">
            {history.error}
          </p>
        )}

        {history.data?.packageError && (
          <p role="alert">
            {history.data.packageError}
          </p>
        )}

        {history.data?.packages.map(item => (
          <div
            className="gs-panel"
            key={item.id}
          >
            <strong>{item.filename}</strong>

            <p>Package · {item.source}</p>

            <button
              type="button"
              className="gd-secondary"
              disabled={Boolean(task.busy)}
              onClick={() =>
                openWorkflow(item.id)
              }
            >
              View import
            </button>
          </div>
        ))}

        {history.data?.jobs.map(item => (
          <div
            className="gs-panel"
            key={item.id}
          >
            <strong>{item.filename}</strong>

            <p>
              {importLabels[item.kind]}
              {" · "}
              {item.status}
            </p>

            <button
              type="button"
              className="gd-secondary"
              disabled={Boolean(task.busy)}
              onClick={() =>
                openJob(item.id)
              }
            >
              View dataset
            </button>
          </div>
        ))}

        {history.data &&
         !history.data.jobs.length &&
         !history.data.packages.length &&
         !history.data.packageError && (
          <p>No saved imports found.</p>
        )}
      </section>
    </section>
  );
}

/* =========================================================
   ODOO HISTORICAL SALES MIGRATION

   Staging is separate from active POS sales,
   collected payments and inventory movements.
   ========================================================= */

function OdooMigration({
  api,
  staff,
}: Props) {
  const task =
    useMigrationTask();

  const [file, setFile] =
    useState<File | null>(null);

  const [review, setReview] =
    useState<OdooReview | null>(null);

  const [mapping, setMapping] =
    useState<Record<string, number> | null>(null);

  const [confirmNgn, setConfirmNgn] =
    useState(false);

  const [sourceConfirmed, setSourceConfirmed] =
    useState(false);

  const [dirty, setDirty] =
    useState(true);

  const historyLoader =
    useCallback(async () => {
      const result =
        await migrationRequest<OdooHistory>(
          api,
          staff,
          "odoo",
        );

      if (!Array.isArray(result.batches)) {
        throw new Error(
          "Historical sales history is invalid.",
        );
      }

      return result;
    }, [api, staff]);

  const history =
    useResource(historyLoader);

  function chooseFile(next: File) {
    if (task.busy) return;

    try {
      validateMigrationFile(next);

      setFile(next);
      setReview(null);
      setMapping(null);
      setConfirmNgn(false);
      setSourceConfirmed(false);
      setDirty(true);

      task.setError("");
      task.setNotice("");

    } catch (error) {
      task.setError(
        errorText(error),
      );
    }
  }

  function makeForm(
    action: "review" | "stage",
  ) {
    if (!file) {
      throw new Error(
        "Choose an Odoo export.",
      );
    }

    const form =
      new FormData();

    form.set("file", file);
    form.set("action", action);

    form.set(
      "confirmNgn",
      String(confirmNgn),
    );

    form.set(
      "sourceConfirmed",
      String(
        action === "stage" &&
        sourceConfirmed,
      ),
    );

    if (mapping !== null) {
      form.set(
        "mapping",
        JSON.stringify(mapping),
      );
    }

    if (
      action === "stage" &&
      review
    ) {
      form.set(
        "expectedHash",
        review.fileHash,
      );
    }

    return form;
  }

  function reviewFile() {
    if (!file) return;

    setDirty(true);
    setSourceConfirmed(false);

    void task.run(
      "Validating historical Odoo sales…",

      async () => {
        const result =
          await migrationRequest<OdooReview>(
            api,
            staff,
            "odoo",
            {},
            makeForm("review"),
          );

        if (
          !Array.isArray(result.headers) ||
          !Array.isArray(result.issues) ||
          !Array.isArray(result.preview) ||
          !Array.isArray(result.requiredFields) ||
          !result.mapping ||
          !result.fields ||
          !SHA256.test(result.fileHash) ||
          typeof result.ready !== "boolean" ||
          !Number.isSafeInteger(result.rowCount) ||
          !Number.isSafeInteger(result.issueCount)
        ) {
          throw new Error(
            "Historical sales review could not be verified.",
          );
        }

        if (!task.alive.current) return;

        setReview(result);
        setMapping(result.mapping);
        setDirty(false);

        task.setNotice(
          result.ready
            ? `${result.rowCount} historical sale lines validated. Nothing has been staged.`
            : `${result.issueCount} issues require correction. Nothing has been staged.`,
        );
      },
    );
  }

  function stageFile() {
    if (
      !file ||
      !review?.ready ||
      dirty ||
      !sourceConfirmed
    ) {
      return;
    }

    if (
      !window.confirm(
        `Stage ${review.rowCount} historical sale lines? This does not post live revenue or deduct current inventory.`,
      )
    ) {
      return;
    }

    void task.run(
      "Staging reviewed historical sales…",

      async () => {
        try {
          const result =
            await migrationRequest<OdooStageResult>(
              api,
              staff,
              "odoo",
              {},
              makeForm("stage"),
            );

          if (
            result.ok !== true ||
            !UUID.test(result.id)
          ) {
            throw new Error(
              "Historical staging was not confirmed. Check import history.",
            );
          }

          if (
            result.inventoryChanged === true ||
            result.postedToRevenue === true
          ) {
            throw new Error(
              "Unexpected financial posting response. Stop and investigate the historical batch.",
            );
          }

          if (!task.alive.current) return;

          task.setNotice(
            result.alreadyStaged
              ? "This exact export was already staged. No duplicate batch was created."
              : `${result.rowCount ?? review.rowCount} historical lines staged. ${result.matched ?? 0} matched SKUs; ${result.unmatched ?? 0} unmatched. No live financial or inventory transaction was requested.`,
          );

          setFile(null);
          setReview(null);
          setMapping(null);
          setConfirmNgn(false);
          setSourceConfirmed(false);
          setDirty(true);

        } catch (error) {
          /*
           * Require a fresh review before another
           * staging attempt after uncertainty.
           */

          if (task.alive.current) {
            setDirty(true);
            setSourceConfirmed(false);
          }

          throw error;

        } finally {
          if (task.alive.current) {
            history.refresh();
          }
        }
      },
    );
  }

  return (
    <section className="gs-workspace">
      <header className="gs-heading">
        <div>
          <span className="gs-kicker">
            ODOO / HISTORICAL SALES
          </span>

          <h2>
            Historical sales migration
          </h2>

          <p>
            Review and stage existing Odoo sales
            for reconciliation.
          </p>
        </div>
      </header>

      <section className="gs-panel">
        <ShieldCheck size={21} />

        <strong>
          Historical data protection
        </strong>

        <p className="gs-muted">
          Historical staging does not create
          live POS receipts, collected payments,
          revenue postings or stock deductions.
        </p>

        <p className="gs-muted">
          Reconcile product identities, currency,
          payments and historical costs before
          incorporating these records into
          financial reporting.
        </p>

        <p className="gs-muted">
          Maximum 1,000 historical sale lines per file.
        </p>
      </section>

      <FilePicker
        file={file}
        disabled={Boolean(task.busy)}
        choose={chooseFile}
      />

      <section className="gs-panel">
        <label>
          <input
            type="checkbox"
            checked={confirmNgn}
            disabled={Boolean(task.busy)}
            onChange={event => {
              setConfirmNgn(
                event.target.checked,
              );

              setDirty(true);
              setSourceConfirmed(false);
            }}
          />

          I confirm the exported monetary
          amounts are in Nigerian naira
          when no currency column is provided.
        </label>

        <div className="gs-actions">
          <button
            type="button"
            className="gd-primary"
            disabled={
              !file || Boolean(task.busy)
            }
            onClick={reviewFile}
          >
            <FileSpreadsheet size={16} />

            Review historical file
          </button>
        </div>
      </section>

      <TaskFeedback task={task} />

      {review && (
        <section className="gs-panel">
          <h3>
            Historical column mapping
          </h3>

          <p>
            {review.rowCount} lines ·{" "}

            {review.issueCount} validation issues
          </p>

          <fieldset
            disabled={Boolean(task.busy)}
            style={{ border: 0, padding: 0, minWidth: 0 }}
          >
            <div className="gs-form-grid">
              {Object.entries(review.fields).map(
                ([field, label]) => (
                  <label key={field}>
                    {label}

                    {review.requiredFields.includes(field)
                      ? " *"
                      : ""}

                    <select
                      value={mapping?.[field] ?? ""}
                      onChange={event => {
                        const next = {
                          ...mapping,
                        };

                        if (event.target.value === "") {
                          delete next[field];
                        } else {
                          next[field] =
                            Number(event.target.value);
                        }

                        setMapping(next);
                        setDirty(true);
                        setSourceConfirmed(false);
                      }}
                    >
                      <option value="">
                        Unmapped
                      </option>

                      {review.headers.map(
                        (header, index) => (
                          <option
                            key={index}
                            value={index}
                          >
                            {index + 1}. {header}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                ),
              )}
            </div>
          </fieldset>

          {review.preview.length > 0 && (
            <div
              style={{
                maxWidth: "100%",
                overflowX: "auto",
              }}
            >
              <table className="gs-table">
                <thead>
                  <tr>
                    {review.headers.map(
                      (header, index) => (
                        <th key={index}>
                          {header}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>

                <tbody>
                  {review.preview.map(
                    (row, rowIndex) => (
                      <tr key={rowIndex}>
                        {review.headers.map(
                          (_, column) => (
                            <td key={column}>
                              {row[column] ?? ""}
                            </td>
                          ),
                        )}
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </div>
          )}

          {review.issues.length > 0 && (
            <section className="gs-panel">
              <h4>
                Validation issues
              </h4>

              {review.issues.map(
                (issue, index) => (
                  <p key={index}>
                    {issue}
                  </p>
                ),
              )}

              {review.issueCount >
               review.issues.length && (
                <p>
                  Additional issues are present.
                  Correct the source file and review again.
                </p>
              )}
            </section>
          )}

          {dirty && (
            <p role="status">
              Review settings changed.
              Validate the file again before staging.
            </p>
          )}

          <label>
            <input
              type="checkbox"
              checked={sourceConfirmed}
              disabled={
                Boolean(task.busy) ||
                dirty ||
                !review.ready
              }
              onChange={event =>
                setSourceConfirmed(
                  event.target.checked,
                )
              }
            />

            I confirm this is a genuine historical
            export from the previous Odoo system.
          </label>

          <div className="gs-actions">
            <button
              type="button"
              className="gd-secondary"
              disabled={Boolean(task.busy)}
              onClick={reviewFile}
            >
              Review changes
            </button>

            <button
              type="button"
              className="gd-primary"
              disabled={
                Boolean(task.busy) ||
                dirty ||
                !review.ready ||
                !sourceConfirmed
              }
              onClick={stageFile}
            >
              <Database size={17} />

              Approve and stage
            </button>
          </div>
        </section>
      )}

      <section className="gs-panel">
        <div className="gs-section-heading">
          <h3>
            <History size={19} />

            Historical import history
          </h3>

          <button
            type="button"
            className="gd-secondary"
            disabled={
              Boolean(task.busy) ||
              history.loading
            }
            onClick={history.refresh}
          >
            <RefreshCw size={16} />

            Refresh
          </button>
        </div>

        {history.loading && (
          <p role="status">
            Loading historical import records…
          </p>
        )}

        {history.error && (
          <p role="alert">
            {history.error}
          </p>
        )}

        {history.data && (
          <div style={{ overflowX: "auto" }}>
            <table className="gs-table">
              <thead>
                <tr>
                  <th>File / reference</th>
                  <th>Date</th>
                  <th>Rows</th>
                  <th>Matched</th>
                  <th>Unmatched</th>
                  <th>Status</th>
                </tr>
              </thead>

              <tbody>
                {history.data.batches.map(batch => (
                  <tr key={batch.id}>
                    <td>
                      <strong>{batch.filename}</strong>

                      <small>{batch.id}</small>
                    </td>

                    <td>
                      {dateLabel(batch.createdAt)}
                    </td>

                    <td>{batch.rowCount}</td>

                    <td>{batch.matched}</td>

                    <td>{batch.unmatched}</td>

                    <td>{batch.status}</td>
                  </tr>
                ))}

                {!history.data.batches.length && (
                  <tr>
                    <td colSpan={6}>
                      No historical batches found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  );
}

/* =========================================================
   AUTHORIZED NATIVE MIGRATION ENTRY POINT
   ========================================================= */

export function NativeMigrationWorkspace(
  props: Props,
) {
  return (
    <AuthorizedMigration
      key={`${props.staff.id}:${props.staff.role}`}
      {...props}
    />
  );
}

function AuthorizedMigration({
  api,
  staff,
}: Props) {
  const [section, setSection] =
    useState<"catalogue" | "odoo">(
      "catalogue",
    );

  const loader =
    useCallback(
      () =>
        requireDataManagementAccess(
          api,
          staff,
          true,
        ),
      [api, staff],
    );

  const access =
    useResource(loader);

  if (access.loading) {
    return (
      <p role="status">
        Verifying owner migration permissions…
      </p>
    );
  }

  if (
    !access.data ||
    access.data.role !== "owner"
  ) {
    return (
      <section className="gs-panel">
        <p role="alert">
          {access.error ||
           "Only the business owner can access native imports."}
        </p>

        <button
          type="button"
          className="gd-secondary"
          onClick={access.refresh}
        >
          Retry authorization
        </button>
      </section>
    );
  }

  return (
    <section className="gs-workspace">
      <nav
        className="gs-actions"
        aria-label="Native migration sections"
      >
        <button
          type="button"
          className={
            section === "catalogue"
              ? "gd-primary"
              : "gd-secondary"
          }
          aria-pressed={
            section === "catalogue"
          }
          onClick={() =>
            setSection("catalogue")
          }
        >
          <Upload size={17} />

          Catalogue import
        </button>

        <button
          type="button"
          className={
            section === "odoo"
              ? "gd-primary"
              : "gd-secondary"
          }
          aria-pressed={
            section === "odoo"
          }
          onClick={() =>
            setSection("odoo")
          }
        >
          <Database size={17} />

          Odoo historical sales
        </button>
      </nav>

      {/*
       * Keep both authorized workspaces mounted
       * so changing sections does not discard
       * the current review or file selection.
       */}

      <div
        hidden={section !== "catalogue"}
        style={{
          display:
            section === "catalogue"
              ? "block"
              : "none",
        }}
      >
        <CatalogueMigration
          api={api}
          staff={staff}
        />
      </div>

      <div
        hidden={section !== "odoo"}
        style={{
          display:
            section === "odoo"
              ? "block"
              : "none",
        }}
      >
        <OdooMigration
          api={api}
          staff={staff}
        />
      </div>
    </section>
  );
}
