import {
  ApiError,
  type DesktopApi,
  type StaffIdentity,
} from "./api";

import {
  UUID,
  ROLE_MODULES,
} from "./domain";

import {
  employeeRoles,
  isEmployeeRole,
  type EmployeeRole,
  type StaffDirectory,
  type EmployeeAccountState,
} from "../../../src/lib/golden-rose/employees";

import {
  validEmail,
} from "../../../src/lib/customer/auth-policy";

import {
  validDate,
} from "./management-api";

export {
  employeeRoles,
};

export type {
  EmployeeRole,
  StaffDirectory,
  EmployeeAccountState,
};

type Payload = Record<string, unknown>;

export type Employee =
  StaffDirectory["employees"][number];

export type StaffInvitation =
  StaffDirectory["invitations"][number];

export type StaffLocation =
  StaffDirectory["locations"][number];

export const editableModules = [
  "wholesale",
  "dispatch",
  "invoices",
] as const;

export type EditableModule =
  typeof editableModules[number];

export type PermissionOverrides =
  Partial<Record<EditableModule, "allow" | "deny">>;

export interface PermissionEmployee {
  userId: string;
  email: string | null;
  displayName: string;
  role: EmployeeRole;
  status: "active" | "suspended";
  locationId: string | null;
  locationName: string | null;
  revision: number;
  overrides: PermissionOverrides;
}

export interface PermissionDirectory {
  items: PermissionEmployee[];
  editableModules: EditableModule[];
}

export interface EmployeeProfileInput {
  fullName: string;
  email: string;
  username: string;
  role: EmployeeRole;
  locationId: string;
}

export interface AccountDirectory {
  states: Record<string, EmployeeAccountState>;

  confirmation:
    | "required"
    | "disabled"
    | "unavailable";
}

export interface BusinessProfile {
  name: string;
  phone: string;
  email: string;
  address: string;
  description: string;
  storefront_message: string;
  delivery_note: string;
  returns_note: string;
  show_public_phone: boolean;
  show_public_email: boolean;
  bank_name: string;
  bank_account_name: string;
  bank_account_number: string;
  updated_at: string;
}

export interface BusinessLocation {
  id: string;
  name: string;
  code: string;
  type: string;
  active: boolean;
  address: string;
  city: string;
  stateRegion: string;
  country: string;
  phone: string;
  hours: string;
  isPublic: boolean;
}

export interface WhatsAppContact {
  id: string;
  label: string;
  number: string;
  purpose: string;
  isActive: boolean;
  isPrimary: boolean;
}

export interface SocialLink {
  id: string;
  platform: string;
  label: string;
  url: string;
  is_active: boolean;
}

export interface BusinessSettings {
  profile: BusinessProfile;
  locations: BusinessLocation[];
  contacts: WhatsAppContact[];
  socials: SocialLink[];
}

export interface AuditEvent {
  id: string;
  module: string;
  action: string;
  actorId: string | null;
  subject: string | null;
  occurredAt: string;
}

export interface AuditActor {
  id: string;
  name: string;
  role: string;
}

export interface AuditFilters {
  module: string;
  actor: string;
  from: string;
  to: string;
  offset: number;
}

export interface AuditReport {
  events: AuditEvent[];
  actors: AuditActor[];
  total: number;
  limit: number;
  offset: number;
  from: string;
  to: string;
}

export const auditModules = {
  "": "All modules",
  owner: "Owner access",
  staff: "Staff management",
  purchasing: "Purchasing & expenses",
  billing: "Billing & invoices",
  customers: "Customers",
  imports: "Catalogue imports",
  historical_sales: "Historical sales imports",
} as const;

/* =========================================================
   SHARED VALIDATION
   ========================================================= */

function record(value: unknown): value is Payload {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

function text(value: unknown): value is string {
  return typeof value === "string";
}

function id(value: unknown): value is string {
  return text(value) && UUID.test(value);
}

function nullableText(value: unknown) {
  return value === null || text(value);
}

function nullableId(value: unknown) {
  return value === null || id(value);
}

function timestamp(value: unknown): value is string {
  return text(value) &&
    Number.isFinite(Date.parse(value));
}

function integer(
  value: unknown,
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= min &&
    value <= max
  );
}

function employeeRole(
  value: unknown,
): value is EmployeeRole {
  return text(value) && isEmployeeRole(value);
}

function strings(
  value: Payload,
  keys: readonly string[],
) {
  return keys.every(key => text(value[key]));
}

function validOverrides(
  value: unknown,
): value is PermissionOverrides {
  return (
    record(value) &&
    Object.entries(value).every(
      ([key, decision]) =>
        editableModules.some(
          item => item === key,
        ) &&
        (
          decision === "allow" ||
          decision === "deny"
        ),
    )
  );
}

function requireResponse(
  condition: unknown,
  message: string,
): asserts condition {
  if (!condition) {
    throw new ApiError(message);
  }
}

/* =========================================================
   OWNER AUTHENTICATION
   ========================================================= */

async function verifyOwner(
  api: DesktopApi,
  staff: StaffIdentity,
) {
  if (staff.role !== "owner") {
    throw new ApiError(
      "Only the business owner can perform this operation.",
      403,
    );
  }

  const access = await api.verify();

  if (
    access.kind !== "staff" ||
    access.staff.id !== staff.id ||
    access.staff.role !== "owner"
  ) {
    throw new ApiError(
      "The owner session could not be verified.",
      403,
    );
  }

  const { data, error } = await api.auth
    .rpc("gr_staff_permissions", {
      p_action: "own_v2",
      p_payload: {},
    })
    .abortSignal(AbortSignal.timeout(15000));

  if (
    error ||
    !record(data) ||
    data.ok !== true ||
    data.userId !== staff.id ||
    data.role !== "owner"
  ) {
    throw new ApiError(
      "Active owner authorization is unavailable.",
      403,
    );
  }
}

function rpcError(error: {
  code?: string;
  message?: string;
}) {
  if (
    error.code === "42501" ||
    error.code === "GR403"
  ) {
    return new ApiError(
      "Your account is not authorized for this operation.",
      403,
    );
  }

  if (error.code === "40001") {
    return new ApiError(
      "This record changed in another session. Reload before saving.",
      409,
    );
  }

  if (error.code === "23505") {
    return new ApiError(
      "A matching record already exists.",
      409,
    );
  }

  if (
    ["22023", "22P02", "22007"]
      .includes(error.code ?? "")
  ) {
    return new ApiError(
      error.message?.slice(0, 250) ||
        "Check the supplied information.",
      422,
    );
  }

  return new ApiError(
    "The administration service could not confirm the request. Review the latest records before retrying.",
  );
}

async function ownerRpc(
  api: DesktopApi,
  staff: StaffIdentity,
  functionName: string,
  args: Payload,
): Promise<unknown> {
  await verifyOwner(api, staff);

  const { data, error } = await api.auth
    .rpc(functionName, args)
    .abortSignal(AbortSignal.timeout(25000));

  if (error) throw rpcError(error);

  return data;
}

/* =========================================================
   TRUSTED WEB SERVER ADMINISTRATION

   Only the authenticated employee's access token is
   transmitted. Administrator keys never enter the
   desktop configuration or application bundle.
   ========================================================= */

async function serverRequest(
  api: DesktopApi,
  staff: StaffIdentity,
  action: string,
  payload: Payload = {},
): Promise<unknown> {
  await verifyOwner(api, staff);

  const {
    data: { session },
    error,
  } = await api.auth.auth.getSession();

  if (
    error ||
    !session?.access_token
  ) {
    throw new ApiError(
      "Sign in again before continuing.",
      401,
    );
  }

  const endpoint = new URL(
    "/api/staff/desktop-admin",
    api.config.workspaceUrl,
  );

  const response = await fetch(endpoint.href, {
    method: "POST",

    headers: {
      Authorization:
        "Bearer " + session.access_token,

      "Content-Type":
        "application/json",

      Accept:
        "application/json",
    },

    body: JSON.stringify({
      action,
      payload,
    }),

    credentials: "omit",
    cache: "no-store",
    redirect: "error",

    signal: AbortSignal.timeout(60000),
  });

  const result: unknown =
    await response.json().catch(() => null);

  if (
    !response.ok ||
    !record(result) ||
    result.ok !== true
  ) {
    throw new ApiError(
      record(result) &&
      typeof result.error === "string"
        ? result.error.slice(0, 600)
        : response.status === 404
          ? "The desktop administration endpoint is not installed on the configured web server."
          : "The web administration service could not confirm this operation.",
      response.status,
    );
  }

  return result.data;
}

export async function saveAdminSetting(
  api: DesktopApi,
  staff: StaffIdentity,
  action:
    | "profile.save"
    | "storefront.save"
    | "bank.save"
    | "location.create"
    | "location.save"
    | "whatsapp.save"
    | "social.save",
  payload: Payload,
) {
  const result = await serverRequest(
    api,
    staff,
    action,
    payload,
  );

  requireResponse(
    record(result) &&
    text(result.message),
    "Settings confirmation could not be verified.",
  );

  return result.message;
}

/* =========================================================
   STAFF DIRECTORY
   ========================================================= */

function validEmployee(
  value: unknown,
): value is Employee {
  return (
    record(value) &&
    id(value.id) &&
    text(value.fullName) &&
    text(value.email) &&
    nullableText(value.username) &&
    employeeRole(value.role) &&
    nullableId(value.locationId) &&
    [
      "active",
      "suspended",
      "revoked",
    ].includes(String(value.status))
  );
}

function validInvitation(
  value: unknown,
): value is StaffInvitation {
  return (
    record(value) &&
    id(value.id) &&
    text(value.fullName) &&
    text(value.email) &&
    employeeRole(value.role) &&
    id(value.locationId) &&
    timestamp(value.expiresAt) &&
    [
      "pending",
      "accepted",
      "expired",
      "revoked",
    ].includes(String(value.status))
  );
}

export async function loadStaffDirectory(
  api: DesktopApi,
  staff: StaffIdentity,
): Promise<StaffDirectory> {
  const data = await ownerRpc(
    api,
    staff,
    "gr_staff_manage",
    {
      p_action: "list",
      p_payload: {},
    },
  );

  requireResponse(
    record(data) &&
    Array.isArray(data.employees) &&
    data.employees.every(validEmployee) &&
    Array.isArray(data.locations) &&
    data.locations.every(item =>
      record(item) &&
      id(item.id) &&
      text(item.name) &&
      typeof item.active === "boolean",
    ) &&
    Array.isArray(data.invitations) &&
    data.invitations.every(validInvitation) &&
    Array.isArray(data.audit) &&
    data.audit.every(item =>
      record(item) &&
      id(item.id) &&
      strings(item, [
        "actor",
        "subject",
        "action",
      ]) &&
      timestamp(item.createdAt) &&
      record(item.detail),
    ),
    "The employee directory returned incomplete records.",
  );

  return data as unknown as StaffDirectory;
}

function validEmployeeProfile(
  profile: EmployeeProfileInput,
) {
  return (
    profile.fullName.trim().length >= 2 &&
    profile.fullName.length <= 120 &&
    validEmail(profile.email) &&
    employeeRole(profile.role) &&
    id(profile.locationId) &&
    (
      !profile.username ||
      /^[a-z0-9][a-z0-9._-]{2,31}$/
        .test(profile.username)
    )
  );
}

export async function updateEmployee(
  api: DesktopApi,
  staff: StaffIdentity,
  action:
    | "update"
    | "suspend"
    | "restore"
    | "revoke",
  employeeId: string,
  assignment?: {
    role: EmployeeRole;
    locationId: string;
  },
) {
  if (
    !id(employeeId) ||
    employeeId === staff.id ||
    (
      action === "update" &&
      (
        !assignment ||
        !employeeRole(assignment.role) ||
        !id(assignment.locationId)
      )
    )
  ) {
    throw new ApiError(
      "Choose a valid non-owner employee and assignment.",
      422,
    );
  }

  const result = await ownerRpc(
    api,
    staff,
    "gr_staff_manage",
    {
      p_action: action,

      p_payload: {
        id: employeeId,

        ...(action === "update"
          ? assignment
          : {}),
      },
    },
  );

  requireResponse(
    record(result) &&
    result.ok === true,
    "The employee change could not be confirmed.",
  );
}

/* =========================================================
   PRIVATE EMPLOYEE INVITATIONS

   Generate a cryptographically random invitation.
   Store only its SHA-256 digest in the database.

   The raw invitation code is returned to the owner
   for private sharing, not stored in localStorage.
   ========================================================= */

async function invitationSecret() {
  const bytes = crypto.getRandomValues(
    new Uint8Array(32),
  );

  const code = btoa(
    String.fromCharCode(...bytes),
  )
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");

  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(code),
  );

  const tokenHash = Array.from(
    new Uint8Array(digest),
  )
    .map(value =>
      value.toString(16).padStart(2, "0"),
    )
    .join("");

  return { code, tokenHash };
}

export async function issueInvitation(
  api: DesktopApi,
  staff: StaffIdentity,
  input:
    | {
        action: "invite";
        profile: EmployeeProfileInput;
      }
    | {
        action: "reissue";
        id: string;
      },
) {
  if (
    input.action === "invite"
      ? !validEmployeeProfile(input.profile)
      : !id(input.id)
  ) {
    throw new ApiError(
      "Check the employee invitation details.",
      422,
    );
  }

  const { code, tokenHash } =
    await invitationSecret();

  const payload =
    input.action === "invite"
      ? {
          ...input.profile,
          tokenHash,
        }
      : {
          id: input.id,
          tokenHash,
        };

  const result = await ownerRpc(
    api,
    staff,
    "gr_staff_manage",
    {
      p_action: input.action,
      p_payload: payload,
    },
  );

  requireResponse(
    record(result) &&
    id(result.id) &&
    text(result.email) &&
    (
      input.action === "invite"
        ? result.email.toLowerCase() ===
          input.profile.email.toLowerCase()
        : result.id === input.id
    ),
    "Invitation confirmation could not be verified. Inspect or reissue the invitation.",
  );

  const url = new URL(
    "/staff/employee-invite",
    api.config.workspaceUrl,
  );

  url.searchParams.set("invite", code);

  return {
    id: result.id,
    email: result.email,
    url: url.href,
  };
}

export async function cancelInvitation(
  api: DesktopApi,
  staff: StaffIdentity,
  invitationId: string,
) {
  if (!id(invitationId)) {
    throw new ApiError(
      "Select a valid invitation.",
      422,
    );
  }

  const result = await ownerRpc(
    api,
    staff,
    "gr_staff_manage",
    {
      p_action: "cancel_invite",
      p_payload: {
        id: invitationId,
      },
    },
  );

  requireResponse(
    record(result) &&
    result.id === invitationId,
    "Invitation cancellation could not be confirmed.",
  );
}

/* =========================================================
   EMPLOYEE CREDENTIAL MANAGEMENT
   ========================================================= */

const accountStates = [
  "ready",
  "awaiting_verification",
  "change_required",
  "expired",
  "replacing",
];

export async function loadEmployeeAccounts(
  api: DesktopApi,
  staff: StaffIdentity,
): Promise<AccountDirectory> {
  const data = await serverRequest(
    api,
    staff,
    "account.list",
  );

  requireResponse(
    record(data) &&
    record(data.states) &&
    Object.entries(data.states).every(
      ([key, state]) =>
        id(key) &&
        accountStates.includes(String(state)),
    ) &&
    [
      "required",
      "disabled",
      "unavailable",
    ].includes(String(data.confirmation)),
    "The employee account states could not be verified.",
  );

  return data as unknown as AccountDirectory;
}

export async function manageEmployeeAccount(
  api: DesktopApi,
  staff: StaffIdentity,
  action:
    | "account.create"
    | "account.replace"
    | "account.resend",
  payload: Payload,
) {
  const result = await serverRequest(
    api,
    staff,
    action,
    payload,
  );

  requireResponse(
    record(result) &&
    text(result.message),
    "Employee account confirmation is incomplete.",
  );

  return result.message;
}

/* =========================================================
   INDIVIDUAL EMPLOYEE PERMISSIONS
   ========================================================= */

function validPermissionEmployee(
  value: unknown,
): value is PermissionEmployee {
  return (
    record(value) &&
    id(value.userId) &&
    nullableText(value.email) &&
    text(value.displayName) &&
    employeeRole(value.role) &&
    (
      value.status === "active" ||
      value.status === "suspended"
    ) &&
    nullableId(value.locationId) &&
    nullableText(value.locationName) &&
    integer(value.revision, 0, 999999999) &&
    validOverrides(value.overrides)
  );
}

export async function loadPermissionDirectory(
  api: DesktopApi,
  staff: StaffIdentity,
): Promise<PermissionDirectory> {
  const data = await ownerRpc(
    api,
    staff,
    "gr_staff_permissions",
    {
      p_action: "list_v2",
      p_payload: {},
    },
  );

  requireResponse(
    record(data) &&
    data.ok === true &&
    Array.isArray(data.items) &&
    data.items.every(validPermissionEmployee) &&
    new Set(
      data.items.map(item => item.userId),
    ).size === data.items.length &&
    Array.isArray(data.editableModules) &&
    data.editableModules.length === editableModules.length &&
    editableModules.every(
      item =>
        (data.editableModules as unknown[])
          .includes(item),
    ),
    "The live permission configuration could not be verified.",
  );

  return data as unknown as PermissionDirectory;
}

export function effectivePermission(
  employee: PermissionEmployee,
  moduleId: EditableModule,
  overrides: PermissionOverrides =
    employee.overrides,
) {
  const decision = overrides[moduleId];

  if (decision === "allow") return true;
  if (decision === "deny") return false;

  /*
   * Existing server defaults:
   * Invoices: manager and accountant.
   * Wholesale and dispatch: explicit grant.
   */
  return (
    moduleId === "invoices" &&
    ROLE_MODULES[employee.role]
      .includes("invoices")
  );
}

export async function saveEmployeePermissions(
  api: DesktopApi,
  staff: StaffIdentity,
  employee: PermissionEmployee,
  overrides: PermissionOverrides,
) {
  if (
    !validPermissionEmployee(employee) ||
    employee.status !== "active" ||
    employee.userId === staff.id ||
    !validOverrides(overrides)
  ) {
    throw new ApiError(
      "Select an active non-owner employee and valid permissions.",
      422,
    );
  }

  const result = await ownerRpc(
    api,
    staff,
    "gr_staff_permissions",
    {
      p_action: "save_v2",

      p_payload: {
        employeeId: employee.userId,
        expectedRevision: employee.revision,
        overrides,
      },
    },
  );

  requireResponse(
    record(result) &&
    result.ok === true &&
    result.userId === employee.userId &&
    integer(result.revision) &&
    (
      result.revision === employee.revision ||
      result.revision === employee.revision + 1
    ) &&
    validOverrides(result.overrides),
    "The permission change could not be verified.",
  );

  const saved = result.overrides as PermissionOverrides;

  if (
    !editableModules.every(
      key => saved[key] === overrides[key],
    )
  ) {
    throw new ApiError(
      "The saved permissions differ from the requested selections.",
    );
  }

  return {
    ...employee,
    revision: result.revision,
    overrides: saved,
  };
}

/* =========================================================
   BUSINESS SETTINGS CONTRACTS
   ========================================================= */

function validProfile(
  value: unknown,
): value is BusinessProfile {
  return (
    record(value) &&
    strings(value, [
      "name",
      "phone",
      "email",
      "address",
      "description",
      "storefront_message",
      "delivery_note",
      "returns_note",
      "bank_name",
      "bank_account_name",
      "bank_account_number",
    ]) &&
    typeof value.show_public_phone === "boolean" &&
    typeof value.show_public_email === "boolean" &&
    timestamp(value.updated_at)
  );
}

function validBusinessLocation(
  value: unknown,
): value is BusinessLocation {
  return (
    record(value) &&
    id(value.id) &&
    strings(value, [
      "name",
      "code",
      "type",
      "address",
      "city",
      "stateRegion",
      "country",
      "phone",
      "hours",
    ]) &&
    typeof value.active === "boolean" &&
    typeof value.isPublic === "boolean"
  );
}

function validContact(
  value: unknown,
): value is WhatsAppContact {
  return (
    record(value) &&
    id(value.id) &&
    strings(value, [
      "label",
      "number",
      "purpose",
    ]) &&
    typeof value.isActive === "boolean" &&
    typeof value.isPrimary === "boolean"
  );
}

function validSocial(
  value: unknown,
): value is SocialLink {
  return (
    record(value) &&
    id(value.id) &&
    strings(value, [
      "platform",
      "label",
      "url",
    ]) &&
    typeof value.is_active === "boolean"
  );
}

export async function loadBusinessSettings(
  api: DesktopApi,
  staff: StaffIdentity,
): Promise<BusinessSettings> {
  const data = await serverRequest(
    api,
    staff,
    "settings.load",
  );

  requireResponse(
    record(data) &&
    validProfile(data.profile) &&
    Array.isArray(data.locations) &&
    data.locations.every(validBusinessLocation) &&
    Array.isArray(data.contacts) &&
    data.contacts.every(validContact) &&
    Array.isArray(data.socials) &&
    data.socials.every(validSocial),
    "Business settings returned incomplete records.",
  );

  return {
    profile: data.profile,
    locations: data.locations,
    contacts: data.contacts,
    socials: data.socials,
  };
}

/* =========================================================
   IMMUTABLE AUDIT HISTORY
   ========================================================= */

export async function loadAuditHistory(
  api: DesktopApi,
  staff: StaffIdentity,
  filters: AuditFilters,
): Promise<AuditReport> {
  if (
    !Object.hasOwn(auditModules, filters.module) ||
    !integer(filters.offset, 0, 5000) ||
    (
      filters.actor &&
      !id(filters.actor)
    ) ||
    (
      filters.from &&
      !validDate(filters.from)
    ) ||
    (
      filters.to &&
      !validDate(filters.to)
    ) ||
    (
      filters.from &&
      filters.to &&
      filters.from > filters.to
    )
  ) {
    throw new ApiError(
      "Choose valid audit filters.",
      422,
    );
  }

  const data = await ownerRpc(
    api,
    staff,
    "gr_audit_history",
    {
      p_limit: 50,
      p_offset: filters.offset,
      p_module: filters.module || null,
      p_actor: filters.actor || null,
      p_from: filters.from || null,
      p_to: filters.to || null,
    },
  );

  requireResponse(
    record(data) &&
    integer(data.total) &&
    data.limit === 50 &&
    data.offset === filters.offset &&
    validDate(data.from) &&
    validDate(data.to) &&
    Array.isArray(data.events) &&
    data.events.length <= 50 &&
    data.events.every(event =>
      record(event) &&
      strings(event, [
        "id",
        "module",
        "action",
      ]) &&
      nullableId(event.actorId) &&
      nullableText(event.subject) &&
      timestamp(event.occurredAt),
    ) &&
    Array.isArray(data.actors) &&
    data.actors.every(actor =>
      record(actor) &&
      id(actor.id) &&
      text(actor.name) &&
      text(actor.role),
    ),
    "Audit history could not be verified.",
  );

  return data as unknown as AuditReport;
}