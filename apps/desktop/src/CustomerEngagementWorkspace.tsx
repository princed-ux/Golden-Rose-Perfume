
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

import {
  BellRing,
  BookOpen,
  RefreshCw,
  Users,
} from "lucide-react";

import type {
  DesktopApi,
  StaffIdentity,
} from "./api";

import "../../../src/components/business-controls.css";

const UUID =
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

const kinds = {
  general: "General",
  offers: "Special offers",
  arrivals: "New arrivals",
  education: "Fragrance education",
  amara: "Amara",
};

const audiences = {
  public: "Guests and registered customers",
  registered: "Eligible registered customers",
  new: "New accounts under 30 days",
  established: "Established accounts",
  selected: "Selected customers",
};

const imageTypes: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

type Choice = {
  id: string;
  title: string;
  type: "product" | "category" | "article";
};

type Customer = {
  id: string;
  email: string;
};

type Campaign = {
  id: string;
  title: string;
  body: string;
  kind: keyof typeof kinds;
  audience: keyof typeof audiences;
  state: string;
  selected: string[];
  push: boolean;
  image: string | null;
  destination: string | null;
  destination_id: string | null;
  publish_at: string | null;
  published_at: string | null;
  eligible: number;
  reads: number;
  deliveries: Record<string, number>;
};

type Article = {
  id: string;
  title: string;
  body: string;
  topic: string;
  state: string;
  cover: string | null;
  product_id: string | null;
  publish_at: string | null;
};

type Overview = {
  campaigns: Campaign[];
  articles: Article[];
  customers: Customer[];
  choices: Choice[];
  eligible_accounts: number;
  push_installations: number;
  promotional_opt_ins: number;
};

type Editor =
  | {
      type: "campaign";
      id: string;
      item?: Campaign;
    }
  | {
      type: "article";
      id: string;
      item?: Article;
    };

interface Props {
  api: DesktopApi;
  staff: StaffIdentity;
}

type Command =
  | "campaign.save"
  | "campaign.publish"
  | "campaign.schedule"
  | "campaign.cancel"
  | "campaign.archive"
  | "article.save"
  | "article.publish"
  | "article.unpublish"
  | "article.archive";

function read(form: FormData, field: string) {
  return String(form.get(field) ?? "").trim();
}

function errorText(error: unknown) {
  return error instanceof Error
    ? error.message
    : "The engagement operation could not be confirmed.";
}

function dateLabel(value: string | null) {
  if (!value) return "Not scheduled";

  const date = new Date(value);

  return Number.isFinite(date.getTime())
    ? date.toLocaleString("en-NG", {
        timeZone: "Africa/Lagos",
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "Date unavailable";
}

function publicationDate(value: string) {
  if (!value) return null;

  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
    throw new Error("Choose a valid Lagos publication time.");
  }

  const result = `${value}:00+01:00`;

  if (!Number.isFinite(Date.parse(result))) {
    throw new Error("Publication time is invalid.");
  }

  return result;
}

async function verifyOwner(
  api: DesktopApi,
  staff: StaffIdentity,
) {
  const access = await api.verify();

  if (
    access.kind !== "staff" ||
    access.staff.id !== staff.id ||
    access.staff.role !== "owner"
  ) {
    throw new Error("An active owner session is required.");
  }
}

async function loadOverview(
  api: DesktopApi,
  staff: StaffIdentity,
  customer: string,
): Promise<Overview> {
  await verifyOwner(api, staff);

  const { data, error } = await api.auth.rpc(
    "gr_engagement_owner",
    {
      action: "list",
      input: { customer },
    },
  ).abortSignal(AbortSignal.timeout(15000));

  if (error) throw new Error(error.message);

  if (
    !data ||
    !Array.isArray(data.campaigns) ||
    !Array.isArray(data.articles) ||
    !Array.isArray(data.customers) ||
    !Array.isArray(data.choices)
  ) {
    throw new Error("Engagement records could not be verified.");
  }

  return data as Overview;
}

async function executeCommand(
  api: DesktopApi,
  staff: StaffIdentity,
  action: Command,
  input: Record<string, unknown>,
) {
  await verifyOwner(api, staff);

  const { data, error } = await api.auth.rpc(
    "gr_engagement_owner",
    { action, input },
  ).abortSignal(AbortSignal.timeout(30000));

  if (error || data?.ok !== true) {
    throw new Error(
      error?.message ||
      "The content operation could not be confirmed.",
    );
  }

  return data;
}

function DraftEditor({
  editor,
  overview,
  disabled,
  submit,
  cancel,
}: {
  editor: Editor;
  overview: Overview;
  disabled: boolean;
  submit: (form: FormData) => void;
  cancel: () => void;
}) {
  const campaign =
    editor.type === "campaign" ? editor.item : undefined;

  const article =
    editor.type === "article" ? editor.item : undefined;

  const [audience, setAudience] =
    useState<keyof typeof audiences>(
      campaign?.audience ?? "registered",
    );

  const [selected, setSelected] =
    useState((campaign?.selected ?? []).join(", "));

  const [kind, setKind] =
    useState<keyof typeof kinds>(
      campaign?.kind ?? "general",
    );

  const currentLink =
    campaign?.destination && campaign.destination_id
      ? `${campaign.destination}:${campaign.destination_id}`
      : article?.product_id
        ? `product:${article.product_id}`
        : "";

  const choices = overview.choices.filter(
    choice =>
      editor.type === "campaign" ||
      choice.type === "product",
  );

  function addCustomer(customer: Customer) {
    const items = selected
      .split(/[\s,]+/)
      .filter(Boolean);

    if (!items.includes(customer.id) && items.length < 100) {
      setSelected([...items, customer.id].join(", "));
    }

    setAudience("selected");
  }

  return (
    <section className="grbc-panel">
      <h3>
        {editor.type === "campaign"
          ? "Broadcast draft"
          : "Fragrance Journal draft"}
      </h3>

      <form
        onSubmit={event => {
          event.preventDefault();
          submit(new FormData(event.currentTarget));
        }}
      >
        <fieldset disabled={disabled}>
          <label>
            Title
            <input
              name="title"
              defaultValue={editor.item?.title ?? ""}
              required
              maxLength={
                editor.type === "article" ? 120 : 100
              }
            />
          </label>

          <label>
            {editor.type === "article" ? "Article" : "Message"}

            <textarea
              name="body"
              defaultValue={editor.item?.body ?? ""}
              required
              rows={editor.type === "article" ? 10 : 5}
              maxLength={
                editor.type === "article" ? 12000 : 2000
              }
            />
          </label>

          {editor.type === "campaign" ? (
            <>
              <div className="grbc-grid">
                <label>
                  Category

                  <select
                    name="kind"
                    value={kind}
                    onChange={event =>
                      setKind(event.target.value as keyof typeof kinds)
                    }
                  >
                    {Object.entries(kinds).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Audience

                  <select
                    name="audience"
                    value={audience}
                    onChange={event =>
                      setAudience(
                        event.target.value as keyof typeof audiences,
                      )
                    }
                  >
                    {Object.entries(audiences).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {audience === "public" && kind !== "general" && (
                <p className="grbc-error">
                  Public announcements must use General.
                </p>
              )}

              {audience === "selected" && (
                <>
                  <label>
                    Selected customer account IDs

                    <textarea
                      name="selected"
                      value={selected}
                      onChange={event =>
                        setSelected(event.target.value)
                      }
                      required
                      rows={3}
                    />
                  </label>

                  {overview.customers.map(customer => (
                    <div
                      className="grbc-actions"
                      key={customer.id}
                    >
                      <span>{customer.email}</span>

                      <button
                        type="button"
                        onClick={() => addCustomer(customer)}
                      >
                        Add customer
                      </button>
                    </div>
                  ))}
                </>
              )}

              <label className="grbc-check">
                <input
                  type="checkbox"
                  name="push"
                  defaultChecked={campaign?.push ?? false}
                />

                Queue push notifications for eligible
                opted-in devices
              </label>
            </>
          ) : (
            <label>
              Topic

              <input
                name="topic"
                defaultValue={article?.topic ?? "Fragrance guide"}
                maxLength={80}
              />
            </label>
          )}

          <label>
            Published destination

            <select name="link" defaultValue={currentLink}>
              <option value="">No linked destination</option>

              {currentLink &&
               !choices.some(choice =>
                 `${choice.type}:${choice.id}` === currentLink
               ) && (
                <option value={currentLink}>
                  Existing destination — review availability
                </option>
              )}

              {choices.map(choice => (
                <option
                  key={`${choice.type}:${choice.id}`}
                  value={`${choice.type}:${choice.id}`}
                >
                  {choice.type} · {choice.title}
                </option>
              ))}
            </select>
          </label>

          <label>
            {editor.type === "article"
              ? "Optional cover image"
              : "Optional broadcast image"}

            <input
              type="file"
              name="upload"
              accept="image/jpeg,image/png,image/webp"
            />
          </label>

          <small>
            JPEG, PNG or WebP; maximum 700 KB.
            Existing images are retained unless replaced.
          </small>

          {(campaign?.image || article?.cover) && (
            <label className="grbc-check">
              <input
                name="removeImage"
                type="checkbox"
              />

              Remove existing image
            </label>
          )}

          <div className="grbc-actions">
            <button className="grbc-primary" type="submit">
              Save draft
            </button>

            <button type="button" onClick={cancel}>
              Close editor
            </button>
          </div>
        </fieldset>
      </form>
    </section>
  );
}

export function CustomerEngagementWorkspace(
  props: Props,
) {
  if (props.staff.role !== "owner") {
    return <p role="alert">Owner access required.</p>;
  }

  return (
    <EngagementContent
      key={props.staff.id}
      {...props}
    />
  );
}

function EngagementContent({ api, staff }: Props) {
  const [tab, setTab] = useState<
    "campaigns" | "articles" | "analytics"
  >("campaigns");

  const [overview, setOverview] =
    useState<Overview | null>(null);

  const [editor, setEditor] =
    useState<Editor | null>(null);

  const [search, setSearch] = useState("");
  const [customerQuery, setCustomerQuery] = useState("");
  const [revision, setRevision] = useState(0);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const lock = useRef(false);
  const alive = useRef(true);

  // Reuse an uploaded image if the draft save must be retried.
  const uploaded = useRef<{
    draftId: string;
    file: File;
    path: string;
  } | null>(null);

  useEffect(() => {
    alive.current = true;

    return () => {
      alive.current = false;
    };
  }, []);

  const refresh = useCallback(() => {
    setRevision(value => value + 1);
  }, []);

  useEffect(() => {
    let current = true;

    setLoading(true);
    setLoadError("");

    void loadOverview(
      api,
      staff,
      customerQuery,
    ).then(data => {
      if (current) setOverview(data);
    }).catch(issue => {
      if (current) setLoadError(errorText(issue));
    }).finally(() => {
      if (current) setLoading(false);
    });

    return () => {
      current = false;
    };
  }, [
    api,
    staff,
    customerQuery,
    revision,
  ]);

  const disabled = busy || loading || Boolean(loadError);

  async function run(
    operation: () => Promise<void>,
    success: string,
  ) {
    if (lock.current || disabled) return;

    lock.current = true;

    setBusy(true);
    setError("");
    setNotice("");

    try {
      await operation();

      if (alive.current) setNotice(success);

    } catch (issue) {
      if (alive.current) {
        setError(
          `${errorText(issue)} Check refreshed content before retrying.`,
        );
      }

    } finally {
      lock.current = false;

      if (alive.current) {
        setBusy(false);
        refresh();
      }
    }
  }

  function changeEditor(next: Editor | null) {
    if (busy) return;

    uploaded.current = null;
    setEditor(next);
  }

  async function uploadImage(
    draftId: string,
    file: File,
  ) {
    const extension = imageTypes[file.type];

    if (
      !extension ||
      file.size <= 0 ||
      file.size > 700000
    ) {
      throw new Error(
        "Use a JPEG, PNG or WebP image under 700 KB.",
      );
    }

    const previous = uploaded.current;

    if (
      previous?.draftId === draftId &&
      previous.file.name === file.name &&
      previous.file.size === file.size &&
      previous.file.lastModified === file.lastModified &&
      previous.file.type === file.type
    ) {
      return previous.path;
    }

    await verifyOwner(api, staff);

    const path = `${crypto.randomUUID()}.${extension}`;

    const { error } = await api.auth.storage
      .from("golden-rose-engagement")
      .upload(path, file, {
        contentType: file.type,
        upsert: false,
      });

    if (error) {
      throw new Error("The image could not be uploaded.");
    }

    uploaded.current = {
      draftId,
      file,
      path,
    };

    return path;
  }

  function saveDraft(form: FormData) {
    if (!editor) return;

    const draft = editor;

    void run(async () => {
      const isArticle = draft.type === "article";
      const title = read(form, "title");
      const body = read(form, "body");

      if (
        !title ||
        title.length > (isArticle ? 120 : 100) ||
        !body ||
        body.length > (isArticle ? 12000 : 2000)
      ) {
        throw new Error("Enter a valid title and content.");
      }

      const target = read(form, "link");
      const [destination, destinationId] = target.split(":");

      if (
        target &&
        (
          !["product", "category", "article"].includes(destination) ||
          !UUID.test(destinationId ?? "") ||
          (isArticle && destination !== "product")
        )
      ) {
        throw new Error("Choose a valid published destination.");
      }

      let selected: string[] = [];
      let audience = "";
      let kind = "";

      if (!isArticle) {
        audience = read(form, "audience");
        kind = read(form, "kind");

        if (
          !Object.hasOwn(audiences, audience) ||
          !Object.hasOwn(kinds, kind)
        ) {
          throw new Error("Invalid audience or category.");
        }

        selected = audience === "selected"
          ? Array.from(new Set(
              read(form, "selected")
                .split(/[\s,]+/)
                .filter(Boolean),
            ))
          : [];

        if (
          selected.length > 100 ||
          selected.some(id => !UUID.test(id)) ||
          (audience === "selected" && !selected.length)
        ) {
          throw new Error(
            "Choose between one and 100 valid customer accounts.",
          );
        }

        if (audience === "public" && kind !== "general") {
          throw new Error(
            "Public announcements must use General.",
          );
        }
      }

      let image = draft.type === "article"
        ? draft.item?.cover ?? ""
        : draft.item?.image ?? "";

      if (form.get("removeImage") === "on") {
        image = "";
      }

      const file = form.get("upload");

      if (file instanceof File && file.size > 0) {
        image = await uploadImage(draft.id, file);
      }

      if (isArticle) {
        await executeCommand(
          api,
          staff,
          "article.save",
          {
            id: draft.id,
            title,
            body,
            topic: read(form, "topic").slice(0, 80) ||
              "Fragrance guide",
            cover: image,
            product_id: target ? destinationId : null,
          },
        );
      } else {
        await executeCommand(
          api,
          staff,
          "campaign.save",
          {
            id: draft.id,
            title,
            body,
            kind,
            audience,
            selected,
            image,
            push: form.get("push") === "on",
            destination: target ? destination : null,
            destination_id: target ? destinationId : null,
          },
        );
      }

      if (alive.current) {
        uploaded.current = null;
        setEditor(null);
      }
    }, "Draft saved. Nothing has been published.");
  }

  function campaignPublication(
    event: FormEvent<HTMLFormElement>,
    campaign: Campaign,
  ) {
    event.preventDefault();

    const form = new FormData(event.currentTarget);

    const submitter =
      (event.nativeEvent as SubmitEvent).submitter;

    const schedule =
      submitter instanceof HTMLButtonElement &&
      submitter.value === "schedule";

    const action: Command = schedule
      ? "campaign.schedule"
      : "campaign.publish";

    const message =
      `${schedule ? "Schedule" : "Publish"} "${campaign.title}"?\n\n` +
      `Audience: ${audiences[campaign.audience]}\n` +
      `Channels: In-app${campaign.push ? " and opted-in push" : ""}`;

    if (
      form.get("confirm") !== "on" ||
      !window.confirm(message)
    ) return;

    void run(async () => {
      const publishAt = schedule
        ? publicationDate(read(form, "publishAt"))
        : null;

      if (
        schedule &&
        (
          !publishAt ||
          Date.parse(publishAt) <= Date.now()
        )
      ) {
        throw new Error("Choose a future publication time.");
      }

      await executeCommand(api, staff, action, {
        id: campaign.id,
        publish_at: publishAt,
        confirm: true,
      });
    }, schedule
      ? "Publication scheduled."
      : "Broadcast published. Check notification delivery status.");
  }

  function lifecycle(
    action: Command,
    id: string,
    label: string,
    publishAt?: string | null,
  ) {
    if (!window.confirm(`${label}?`)) return;

    void run(async () => {
      await executeCommand(api, staff, action, {
        id,
        publish_at: publishAt ?? null,
        confirm: true,
      });
    }, "Content state updated.");
  }

  return (
    <section className="grbc">
      <header className="grbc-heading">
        <div>
          <small>GOLDEN ROSE PERFUME</small>
          <h2>Customer Engagement</h2>
          <p>
            Customer announcements, fragrance education,
            notifications and engagement insights.
          </p>
        </div>

        <button
          type="button"
          disabled={busy || loading}
          onClick={refresh}
        >
          <RefreshCw size={16} />
          Refresh
        </button>
      </header>

      <nav className="grbc-actions" aria-label="Engagement modules">
        <button
          type="button"
          className={tab === "campaigns" ? "grbc-primary" : ""}
          disabled={busy}
          onClick={() => setTab("campaigns")}
        >
          <BellRing size={17} />
          Broadcasts
        </button>

        <button
          type="button"
          className={tab === "articles" ? "grbc-primary" : ""}
          disabled={busy}
          onClick={() => setTab("articles")}
        >
          <BookOpen size={17} />
          Fragrance Journal
        </button>

        <button
          type="button"
          className={tab === "analytics" ? "grbc-primary" : ""}
          disabled={busy}
          onClick={() => setTab("analytics")}
        >
          <Users size={17} />
          Delivery and analytics
        </button>
      </nav>

      {loading && <p role="status">Loading engagement…</p>}
      {busy && <p role="status">Saving protected content…</p>}

      {loadError && (
        <p className="grbc-error" role="alert">{loadError}</p>
      )}

      {error && (
        <p className="grbc-error" role="alert">{error}</p>
      )}

      {notice && (
        <p className="grbc-notice" role="status">{notice}</p>
      )}

      {overview && (
        <>
          {tab === "campaigns" && (
            <section className="grbc-panel">
              <h3>Broadcast management</h3>

              <form
                onSubmit={event => {
                  event.preventDefault();

                  const value = search.trim();

                  if (value && value.length < 3) {
                    setError("Enter at least three characters.");
                    return;
                  }

                  setError("");
                  setCustomerQuery(value);
                }}
              >
                <label>
                  Find a verified customer by email

                  <input
                    type="search"
                    value={search}
                    maxLength={150}
                    onChange={event => setSearch(event.target.value)}
                  />
                </label>

                <button type="submit" disabled={disabled}>
                  Find customer
                </button>
              </form>

              <button
                className="grbc-primary"
                type="button"
                disabled={disabled}
                onClick={() => changeEditor({
                  type: "campaign",
                  id: crypto.randomUUID(),
                })}
              >
                New broadcast draft
              </button>

              {!overview.campaigns.length && (
                <p>No broadcasts have been created.</p>
              )}

              {overview.campaigns.map(item => (
                <article className="grbc-record" key={item.id}>
                  <h4>{item.title}</h4>

                  <p>
                    {item.state} · {kinds[item.kind]}
                    {" · "}{dateLabel(item.publish_at)}
                  </p>

                  <p style={{ whiteSpace: "pre-wrap" }}>
                    {item.body}
                  </p>

                  {item.state === "draft" && (
                    <>
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => changeEditor({
                          type: "campaign",
                          id: item.id,
                          item,
                        })}
                      >
                        Edit draft
                      </button>

                      <form
                        onSubmit={event =>
                          campaignPublication(event, item)
                        }
                      >
                        <fieldset disabled={disabled}>
                          <p>
                            Audience: {audiences[item.audience]}
                            {" · "}In-app
                            {item.push ? " and opted-in push" : ""}
                          </p>

                          <label className="grbc-check">
                            <input
                              type="checkbox"
                              name="confirm"
                              required
                            />

                            Confirm this audience and channels
                          </label>

                          <label>
                            Optional scheduling time (WAT)

                            <input
                              name="publishAt"
                              type="datetime-local"
                            />
                          </label>

                          <div className="grbc-actions">
                            <button
                              type="submit"
                              value="publish"
                              className="grbc-primary"
                            >
                              Publish now
                            </button>

                            <button type="submit" value="schedule">
                              Schedule publication
                            </button>
                          </div>
                        </fieldset>
                      </form>
                    </>
                  )}

                  {item.state === "scheduled" && (
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => lifecycle(
                        "campaign.cancel",
                        item.id,
                        "Cancel scheduled broadcast",
                      )}
                    >
                      Cancel schedule
                    </button>
                  )}

                  {["draft", "published", "cancelled"].includes(item.state) && (
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => lifecycle(
                        "campaign.archive",
                        item.id,
                        "Archive broadcast",
                      )}
                    >
                      Archive broadcast
                    </button>
                  )}
                </article>
              ))}
            </section>
          )}

          {tab === "articles" && (
            <section className="grbc-panel">
              <h3>Fragrance Journal</h3>

              <button
                className="grbc-primary"
                type="button"
                disabled={disabled}
                onClick={() => changeEditor({
                  type: "article",
                  id: crypto.randomUUID(),
                })}
              >
                New educational article
              </button>

              {!overview.articles.length && (
                <p>No journal articles have been created.</p>
              )}

              {overview.articles.map(item => (
                <article className="grbc-record" key={item.id}>
                  <h4>{item.title}</h4>

                  <p>
                    {item.topic} · {item.state}
                    {" · "}{dateLabel(item.publish_at)}
                  </p>

                  <details>
                    <summary>Preview article</summary>

                    <p style={{ whiteSpace: "pre-wrap" }}>
                      {item.body}
                    </p>
                  </details>

                  {item.state === "draft" && (
                    <>
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => changeEditor({
                          type: "article",
                          id: item.id,
                          item,
                        })}
                      >
                        Edit article
                      </button>

                      <form
                        onSubmit={event => {
                          event.preventDefault();

                          try {
                            const form =
                              new FormData(event.currentTarget);

                            const date = publicationDate(
                              read(form, "publishAt"),
                            );

                            lifecycle(
                              "article.publish",
                              item.id,
                              date
                                ? "Schedule article"
                                : "Publish article",
                              date,
                            );

                          } catch (issue) {
                            setError(errorText(issue));
                          }
                        }}
                      >
                        <fieldset disabled={disabled}>
                          <label>
                            Optional publication time (WAT)

                            <input
                              name="publishAt"
                              type="datetime-local"
                            />
                          </label>

                          <button type="submit">
                            Publish or schedule
                          </button>
                        </fieldset>
                      </form>
                    </>
                  )}

                  {item.state === "published" && (
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => lifecycle(
                        "article.unpublish",
                        item.id,
                        "Unpublish article",
                      )}
                    >
                      Unpublish
                    </button>
                  )}

                  {item.state !== "archived" && (
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => lifecycle(
                        "article.archive",
                        item.id,
                        "Archive article",
                      )}
                    >
                      Archive
                    </button>
                  )}
                </article>
              ))}
            </section>
          )}

          {editor && (
            <DraftEditor
              key={`${editor.type}:${editor.id}`}
              editor={editor}
              overview={overview}
              disabled={disabled}
              submit={saveDraft}
              cancel={() => changeEditor(null)}
            />
          )}

          {tab === "analytics" && (
            <>
              <section className="grbc-panel">
                <h3>Customer engagement overview</h3>

                <div className="grbc-metrics">
                  <div>
                    <small>Verified customer accounts</small>
                    <strong>{overview.eligible_accounts}</strong>
                  </div>

                  <div>
                    <small>Active push installations</small>
                    <strong>{overview.push_installations}</strong>
                  </div>

                  <div>
                    <small>Promotional opt-ins</small>
                    <strong>{overview.promotional_opt_ins}</strong>
                  </div>
                </div>

                <p className="grbc-muted">
                  Marketing notifications respect customer preferences.
                  Push permissions are managed independently on each device.
                </p>
              </section>

              <section className="grbc-panel">
                <h3>Notification delivery history</h3>

                {overview.campaigns
                  .filter(item =>
                    item.state === "published" ||
                    Boolean(item.published_at)
                  )
                  .map(item => (
                    <article key={item.id} className="grbc-record">
                      <strong>{item.title}</strong>

                      <p>
                        {item.eligible} eligible accounts
                        {" · "}{item.reads} in-app reads
                      </p>

                      <p>{dateLabel(item.published_at)}</p>

                      {Object.entries(item.deliveries ?? {}).map(
                        ([state, count]) => (
                          <p key={state}>
                            {state === "provider_confirmed"
                              ? "Confirmed by push provider"
                              : state === "accepted"
                                ? "Accepted by Expo"
                                : state}

                            {": "}{count}
                          </p>
                        ),
                      )}
                    </article>
                  ))}

                <p className="grbc-muted">
                  Provider acceptance is not proof that a
                  notification reached or was opened by a customer.
                </p>
              </section>
            </>
          )}
        </>
      )}
    </section>
  );
}

export default CustomerEngagementWorkspace;
