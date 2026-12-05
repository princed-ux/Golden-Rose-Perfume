
export type ShoppingItem = {
  productId: string;
  name: string;
};

export type ShoppingLine = ShoppingItem & {
  variantId: string;
  quantity: number;
};

export type ShoppingSnapshot = {
  wishlist: ShoppingItem[];
  bag: ShoppingLine[];
};

type Limits = {
  wishlist: number;
  bag: number;
  quantity: number;
};

/* =====================================================
   GOLDEN ROSE — SAFE SHOPPING TRANSFER

   Preserve existing account items.

   Merge by variant identity, not product name.
   Never duplicate quantities on repeated transfers.
   Preserve guest items that cannot be transferred.
===================================================== */

export function mergeGuestShopping(
  account: ShoppingSnapshot,

  guest: ShoppingSnapshot,

  limits: Limits = {
    wishlist: 100,
    bag: 50,
    quantity: 20,
  },
) {
  const wishlist =
    account.wishlist.map(item => ({
      ...item,
    }));

  const bag =
    account.bag.map(item => ({
      ...item,
    }));

  const remaining: ShoppingSnapshot = {
    wishlist: [],
    bag: [],
  };

  /* =====================================================
     WISHLIST TRANSFER
  ===================================================== */

  const saved = new Set(
    wishlist.map(
      item => item.productId,
    ),
  );

  for (const item of guest.wishlist) {
    if (saved.has(item.productId)) {
      continue;
    }

    if (
      wishlist.length >= limits.wishlist
    ) {
      remaining.wishlist.push({
        ...item,
      });

      continue;
    }

    wishlist.push({
      ...item,
    });

    saved.add(item.productId);
  }

  /* =====================================================
     SHOPPING BAG TRANSFER
  ===================================================== */

  const indexes = new Map(
    bag.map(
      (item, index) => [
        item.variantId,
        index,
      ],
    ),
  );

  for (const item of guest.bag) {
    const index =
      indexes.get(item.variantId);

    if (index !== undefined) {
      const existing = bag[index];

      /*
       * Never merge conflicting product identities.
       */
      if (
        existing.productId !==
        item.productId
      ) {
        remaining.bag.push({
          ...item,
        });

        continue;
      }

      /*
       * Use the higher quantity instead of addition.
       *
       * This makes the transfer idempotent:
       * retrying after an interruption cannot
       * repeatedly multiply the quantities.
       */
      existing.quantity = Math.min(
        limits.quantity,

        Math.max(
          existing.quantity,
          item.quantity,
        ),
      );

      continue;
    }

    if (
      bag.length >= limits.bag ||
      item.quantity > limits.quantity
    ) {
      remaining.bag.push({
        ...item,
      });

      continue;
    }

    indexes.set(
      item.variantId,
      bag.length,
    );

    bag.push({
      ...item,
    });
  }

  return {
    merged: {
      wishlist,
      bag,
    },

    remaining,
  };
}
