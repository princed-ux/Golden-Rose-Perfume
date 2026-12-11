
"use client";

import {
  useCallback,
  useMemo,
} from "react";

import {
  BusinessControls,
  type BusinessRpc,
} from "@/src/components/business-controls";

import {
  createClient,
} from "@/src/lib/supabase/client";

/*
 * Use the existing authenticated browser client.
 *
 * No privileged database keys are included
 * in the website frontend.
 */

interface Props {
  role: string;
  actorId: string;
}

export default function ControlsClient({
  role,
  actorId,
}: Props) {
  const client = useMemo(
    () => createClient(),
    [],
  );

  const rpc = useCallback<BusinessRpc>(
    (name, args) =>
      client.rpc(name, args),
    [client],
  );

  return (
    <BusinessControls
      rpc={rpc}
      role={role}
      actorId={actorId}
    />
  );
}