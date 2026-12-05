
import { useEffect } from 'react';

import {
  useQueryClient,
} from '@tanstack/react-query';

import {
  getCustomerClient,
} from './customer-auth';

import {
  APPEARANCE_QUERY_KEY,
  readAppearanceRow,
  useAppearance,
} from '../theme/brand';

/* =====================================================
   GOLDEN ROSE — LIVE CUSTOMER APPEARANCE

   The owner controls the appearance through the
   existing workspace.

   This module restores immediate synchronization
   without replacing the existing appearance system.
===================================================== */

const APPEARANCE_TABLE =
  'gr_customer_app_appearance';

let channelGeneration = 0;

/* =====================================================
   REALTIME SUBSCRIPTION
===================================================== */

export function useAppearanceRealtime() {
  const queryClient = useQueryClient();

  useEffect(() => {
    let active = true;
    let revision = 0;

    let client: ReturnType<
      typeof getCustomerClient
    >;

    try {
      client = getCustomerClient();
    } catch {
      /*
       * The existing appearance polling and
       * cached appearance remain available.
       */
      return;
    }

    function refreshAppearance() {
      if (!active) return;

      void queryClient.invalidateQueries({
        queryKey: APPEARANCE_QUERY_KEY,
        exact: true,
        refetchType: 'active',
      }).catch(() => {
        // Existing polling remains the fallback.
      });
    }

    async function applyAppearance(
      snapshot: NonNullable<ReturnType<typeof readAppearanceRow>>,
    ) {
      const currentRevision = ++revision;

      /*
       * Cancel any older HTTP appearance request
       * so its response cannot overwrite a newer
       * Realtime database event.
       */
      await queryClient.cancelQueries({
        queryKey: APPEARANCE_QUERY_KEY,
        exact: true,
      });

      if (
        !active ||
        currentRevision !== revision
      ) {
        return;
      }

      const appearance = useAppearance.getState();
      if (snapshot.updatedAt < appearance.updatedAt) return;

      appearance.setTheme(snapshot.theme, snapshot.updatedAt);
      queryClient.setQueryData(APPEARANCE_QUERY_KEY, snapshot);
    }

    /*
     * A unique channel name avoids subscription
     * collisions during development hot reload.
     */
    const channel = client.channel(
      `golden-rose-appearance-${++channelGeneration}`,
    );

    channel
      .on(
        'postgres_changes',

        {
          event: 'UPDATE',
          schema: 'public',
          table: APPEARANCE_TABLE,
          filter: 'id=eq.1',
        },

        payload => {
          if (!active) return;

          const row = payload.new;

          if (Number(row.id) !== 1) return;
          const snapshot = readAppearanceRow(row);
          if (!snapshot) {
            refreshAppearance();
            return;
          }

          void applyAppearance(
            snapshot,
          ).catch(() => {
            refreshAppearance();
          });
        },
      )

      .subscribe(status => {
        if (!active) return;

        switch (status) {
          case 'SUBSCRIBED':
            /*
             * Synchronize after initial connection
             * and after successful reconnection.
             */
            refreshAppearance();
            break;

          case 'CHANNEL_ERROR':
          case 'TIMED_OUT':
          case 'CLOSED':
            /*
             * Preserve HTTP synchronization if
             * the Realtime transport is unavailable.
             */
            refreshAppearance();
            break;
        }
      });

    return () => {
      active = false;
      revision += 1;

      void client
        .removeChannel(channel)
        .catch(() => {});
    };
  }, [queryClient]);
}
