
'use client';

import {
  Printer,
} from 'lucide-react';

import {
  workspacePrimary,
} from '@/src/components/workspace/page-layout';

/* =====================================================
   GOLDEN ROSE — WHOLESALE DOCUMENT PRINTING

   Uses the browser's native printing system.

   Supports:
   - A4 office printers
   - USB and network printers
   - Save as PDF
   - Printing multiple copies

   Printing never creates a financial transaction.
===================================================== */

export function PrintWholesaleDocument({
  label = 'Print document / Save PDF',
}: {
  label?: string;
}) {
  function printDocument() {
    const documentElement =
      document.getElementById(
        'gr-wholesale-print',
      );

    if (!documentElement) {
      return;
    }

    window.print();
  }

  return (
    <button
      type="button"
      className={workspacePrimary}
      onClick={printDocument}
      aria-label={label}
    >
      <Printer
        size={18}
        strokeWidth={1.7}
        aria-hidden="true"
      />

      {label}
    </button>
  );
}
