import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";

import {
  Download,
  Monitor,
  Smartphone,
  ShieldCheck,
} from "lucide-react";

import {
  PublicHelpLayout,
} from "@/src/components/public-help-layout";

export const metadata: Metadata = {
  title: "Golden Rose Perfume Downloads",
  description:
    "Download approved Golden Rose Perfume applications.",
};

const repository =
  "princed-ux/Golden-Rose-Perfume";

const releaseOrigin =
  `https://github.com/${repository}/releases/download/`;

type Asset = {
  name: string;
  size: number;
  browser_download_url: string;
  digest?: string;
};

type Release = {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  assets: Asset[];
};

type Installer = {
  version: string;
  url: string;
  size: number;
  sha256: string;
};

async function getApprovedInstaller():
  Promise<Installer | null> {

  try {
    const response = await fetch(
      `https://api.github.com/repos/${repository}/releases/latest`,
      {
        headers: {
          Accept: "application/vnd.github+json",
        },
        next: {
          revalidate: 300,
        },
        signal: AbortSignal.timeout(8000),
      },
    );

    if (!response.ok) return null;

    const release =
      await response.json() as Release;

    if (
      release.draft ||
      release.prerelease ||
      !Array.isArray(release.assets)
    ) {
      return null;
    }

    const match =
      /^v?(\d+\.\d+\.\d+)$/.exec(
        release.tag_name,
      );

    if (!match) return null;

    const version = match[1];

    const filename =
      `Golden-Rose-Perfume-Setup-${version}-x64.exe`;

    const expectedBase =
      releaseOrigin + release.tag_name + "/";

    const installer = release.assets.find(
      asset =>
        asset.name === filename &&
        asset.browser_download_url ===
          expectedBase + filename &&
        Number.isSafeInteger(asset.size) &&
        asset.size > 0,
    );

    const manifest = release.assets.find(
      asset =>
        asset.name === "release-manifest.json" &&
        asset.browser_download_url ===
          expectedBase + "release-manifest.json" &&
        asset.size > 0 &&
        asset.size < 32000,
    );

    if (!installer || !manifest) {
      return null;
    }

    const manifestResponse = await fetch(
      manifest.browser_download_url,
      {
        next: {
          revalidate: 300,
        },
        signal: AbortSignal.timeout(8000),
      },
    );

    if (!manifestResponse.ok) return null;

    const raw =
      await manifestResponse.text();

    if (raw.length > 32000) return null;

    const approval = JSON.parse(
      raw.replace(/^\uFEFF/, ""),
    );

    if (
      approval.application !==
        "Golden Rose Perfume" ||
      approval.releaseStatus !== "approved" ||
      approval.signatureStatus !== "Valid" ||
      approval.version !== version ||
      approval.architecture !== "x64" ||
      approval.filename !== filename ||
      approval.bytes !== installer.size ||
      typeof approval.sha256 !== "string" ||
      !/^[a-f0-9]{64}$/i.test(approval.sha256)
    ) {
      return null;
    }

    if (
      installer.digest &&
      installer.digest.toLowerCase() !==
        `sha256:${approval.sha256.toLowerCase()}`
    ) {
      return null;
    }

    return {
      version,
      url: installer.browser_download_url,
      size: installer.size,
      sha256: approval.sha256.toLowerCase(),
    };

  } catch {
    return null;
  }
}

async function WindowsDownload() {
  const installer =
    await getApprovedInstaller();

  return (
    <article className="grid gap-5 rounded-2xl border border-gr-border bg-gr-surface p-6">

      <div className="flex items-center gap-3">
        <Monitor size={26} />

        <h2 className="font-serif text-2xl">
          Golden Rose Desktop
        </h2>
      </div>

      <p className="leading-7 text-gr-muted">
        The dedicated business application for
        point of sale, inventory, customers,
        wholesale, purchasing and staff operations.
      </p>

      {installer ? (
        <>
          <div className="grid gap-2 rounded-xl border border-gr-border p-4">

            <p className="flex items-center gap-2">
              <ShieldCheck size={18} />

              Approved Windows release
            </p>

            <p>Version {installer.version}</p>

            <p>
              Windows 64-bit ·{" "}
              {(installer.size / 1024 / 1024).toFixed(1)}
              {" "}MB
            </p>

          </div>

          <a
            href={installer.url}
            className="gr-help__button gr-help__button--dark inline-flex items-center gap-2"
          >
            <Download size={18} />

            Download Windows Application
          </a>

          <details className="text-xs text-gr-muted">

            <summary className="cursor-pointer">
              Installer checksum
            </summary>

            <p className="mt-2 break-all">
              SHA-256: {installer.sha256}
            </p>

          </details>

        </>
      ) : (
        <>
          <p className="rounded-xl border border-gr-border p-4 text-sm leading-6">
            The latest Windows installer is awaiting
            release approval. Authorized employees
            can continue using the browser workspace.
          </p>

          <Link
            href="/staff/login"
            className="gr-help__button gr-help__button--dark"
          >
            Open Staff Workspace
          </Link>

        </>
      )}

      <small className="leading-5 text-gr-muted">
        Existing business data is securely hosted.
        Installing an approved application update
        does not reset your business records.
      </small>

    </article>
  );
}

export default function DownloadsPage() {
  return (
    <PublicHelpLayout>
      <section className="gr-help__container py-12 sm:py-20">

        <header className="mb-8 max-w-3xl">

          <h1 className="font-serif text-4xl sm:text-5xl">
            Golden Rose Applications
          </h1>

          <p className="mt-5 leading-7 text-gr-muted">
            Access official Golden Rose applications
            for shopping and business management.
          </p>

        </header>

        <div className="grid gap-6 lg:grid-cols-2">

          <Suspense
            fallback={
              <p role="status">
                Checking approved Windows releases...
              </p>
            }
          >
            <WindowsDownload />
          </Suspense>

          <article className="grid content-start gap-5 rounded-2xl border border-gr-border bg-gr-surface p-6">

            <div className="flex items-center gap-3">
              <Smartphone size={26} />

              <h2 className="font-serif text-2xl">
                Golden Rose Mobile
              </h2>
            </div>

            <p className="leading-7 text-gr-muted">
              Discover fragrances, shop collections,
              receive announcements and talk to Amara.
            </p>

            <p className="text-sm text-gr-muted">
              Official Android and iOS store links
              will be available after release approval.
            </p>

            <Link
              href="/shop"
              className="gr-help__button gr-help__button--dark"
            >
              Shop Golden Rose Online
            </Link>

          </article>

        </div>

      </section>
    </PublicHelpLayout>
  );
}