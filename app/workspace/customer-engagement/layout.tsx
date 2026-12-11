import { Suspense, type ReactNode } from "react";
import { notFound } from "next/navigation";
import { revalidatePath } from "next/cache";
import { BellRing, Sparkles } from "lucide-react";

import {
  ActionForm,
  ActionButton,
} from "@/src/components/action-feedback";

import { requireStaff } from "@/src/lib/golden-rose/staff";
import { createClient } from "@/src/lib/supabase/server";

const route = "/workspace/customer-engagement";

type AutomationSettings = {
  arrivals: boolean;
  reminders: boolean;
  next_reminder_at: string;
};

async function saveAutomation(form: FormData) {
  "use server";

  const staff = await requireStaff();

  if (staff.role !== "owner") {
    return {
      status: "error" as const,
      message: "Owner access is required.",
    };
  }

  const client = await createClient();

  const { data, error } = await client.rpc(
    "gr_engagement_automation_owner",
    {
      p_action: "save",
      p_payload: {
        arrivals: form.get("arrivals") === "on",
        reminders: form.get("reminders") === "on",
      },
    },
  );

  if (error || data?.ok !== true) {
    return {
      status: "error" as const,
      message: "Unable to save notification settings.",
    };
  }

  revalidatePath(route);

  return {
    status: "success" as const,
    message: "Automatic notification settings updated.",
  };
}

async function AutomationPanel() {
  const staff = await requireStaff();

  if (staff.role !== "owner") {
    notFound();
  }

  const client = await createClient();

  const { data, error } = await client.rpc(
    "gr_engagement_automation_owner",
    {
      p_action: "get",
      p_payload: {},
    },
  );

  const settings = data?.settings as
    | AutomationSettings
    | undefined;

  const available =
    !error &&
    data?.ok === true &&
    settings &&
    typeof settings.arrivals === "boolean" &&
    typeof settings.reminders === "boolean";

  return (
    <section className="mx-auto w-full max-w-6xl px-3 pt-5 sm:px-6">

      <div className="grid gap-5 rounded-2xl border border-gr-border bg-gr-surface p-5">

        <header className="flex items-center gap-3">
          <BellRing size={23} />

          <div>
            <h2 className="text-xl font-semibold">
              Automatic Customer Notifications
            </h2>

            <p className="text-sm text-gr-muted">
              Control how Golden Rose keeps customers informed.
            </p>
          </div>
        </header>

        <div className="rounded-xl border border-gr-border bg-gr-surface-alt p-4">

          <strong>Broadcast delivery</strong>

          <p className="mt-2 text-sm leading-6">
            Every published broadcast automatically enters
            the notification inbox and queues push delivery
            to eligible, opted-in devices.
          </p>

          <p className="mt-2 text-xs text-gr-muted">
            Push delivery is automatic when publishing.
            Customer notification permissions remain respected.
          </p>

        </div>

        {!available ? (
          <p role="alert" className="text-sm text-gr-muted">
            Automatic notification settings could not be loaded.
            Refresh this page to try again.
          </p>
        ) : (
          <ActionForm
            action={saveAutomation}
            className="grid gap-4"
          >

            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-gr-border p-4">

              <input
                type="checkbox"
                name="arrivals"
                defaultChecked={settings.arrivals}
                className="mt-1"
              />

              <span>
                <strong className="block">
                  Automatic new-product announcements
                </strong>

                <small className="mt-2 block leading-5 text-gr-muted">
                  Discover newly published, available fragrances
                  every day at 10 AM Lagos time. Group new products
                  into a single customer announcement.
                </small>
              </span>

            </label>

            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-gr-border p-4">

              <input
                type="checkbox"
                name="reminders"
                defaultChecked={settings.reminders}
                className="mt-1"
              />

              <span>
                <strong className="flex items-center gap-2">
                  <Sparkles size={16} />
                  Fragrance and Amara reminders
                </strong>

                <small className="mt-2 block leading-5 text-gr-muted">
                  Send occasional fragrance education and
                  Amara discovery reminders to customers who
                  have opted into those categories.
                </small>
              </span>

            </label>

            {settings.reminders &&
              Number.isFinite(
                Date.parse(settings.next_reminder_at),
              ) && (
                <p className="text-xs text-gr-muted">
                  Next reminder eligibility:{" "}
                  {new Date(
                    settings.next_reminder_at,
                  ).toLocaleString("en-NG", {
                    timeZone: "Africa/Lagos",
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                </p>
              )}

            <ActionButton
              type="submit"
              pendingLabel="Saving settings..."
              className="min-h-11 justify-self-start rounded-xl border border-gr-border bg-gr-button px-5 py-3 font-semibold"
            >
              Save notification settings
            </ActionButton>

          </ActionForm>
        )}

      </div>
    </section>
  );
}

export default function CustomerEngagementLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <>
      <Suspense fallback={null}>
        <AutomationPanel />
      </Suspense>

      {children}
    </>
  );
}