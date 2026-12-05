
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  mergeGuestShopping,
} from '../src/lib/shopping-merge.ts';

const item = id => ({
  productId: id,
  name: `Product ${id}`,
});

const line = (
  id,
  variantId,
  quantity,
) => ({
  ...item(id),
  variantId,
  quantity,
});

const snapshot = (
  wishlist = [],
  bag = [],
) => ({
  wishlist,
  bag,
});

/* =====================================================
   GOLDEN ROSE — CUSTOMER SHOPPING REGRESSION TESTS
===================================================== */

test(
  'moves distinct guest selections',

  () => {
    const result =
      mergeGuestShopping(
        snapshot(
          [item('a')],
          [line('a', 'v1', 1)],
        ),

        snapshot(
          [item('b')],
          [line('b', 'v2', 2)],
        ),
      );

    assert.deepEqual(
      result.merged,

      snapshot(
        [
          item('a'),
          item('b'),
        ],

        [
          line('a', 'v1', 1),
          line('b', 'v2', 2),
        ],
      ),
    );

    assert.deepEqual(
      result.remaining,
      snapshot(),
    );
  },
);

test(
  'does not merge distinct sizes of the same fragrance',

  () => {
    const result =
      mergeGuestShopping(
        snapshot(
          [],
          [
            line('a', '30ml', 1),
          ],
        ),

        snapshot(
          [],
          [
            line('a', '50ml', 2),
          ],
        ),
      );

    assert.equal(
      result.merged.bag.length,
      2,
    );
  },
);

test(
  'repeated import does not multiply quantities',

  () => {
    const guest =
      snapshot(
        [item('a')],
        [line('a', 'v1', 4)],
      );

    const account =
      snapshot(
        [item('a')],
        [line('a', 'v1', 2)],
      );

    const first =
      mergeGuestShopping(
        account,
        guest,
      ).merged;

    assert.equal(
      first.bag[0].quantity,
      4,
    );

    assert.deepEqual(
      mergeGuestShopping(
        first,
        guest,
      ).merged,

      first,
    );

    assert.equal(
      first.wishlist.length,
      1,
    );
  },
);

test(
  'preserves guest overflow',

  () => {
    const result =
      mergeGuestShopping(
        snapshot(
          [item('a')],
          [line('a', 'v1', 1)],
        ),

        snapshot(
          [item('b')],
          [line('b', 'v2', 2)],
        ),

        {
          wishlist: 1,
          bag: 1,
          quantity: 20,
        },
      );

    assert.deepEqual(
      result.remaining,

      snapshot(
        [item('b')],
        [line('b', 'v2', 2)],
      ),
    );
  },
);

test(
  'does not merge a conflicting variant identity',

  () => {
    const result =
      mergeGuestShopping(
        snapshot(
          [],
          [line('a', 'v1', 1)],
        ),

        snapshot(
          [],
          [line('b', 'v1', 2)],
        ),
      );

    assert.deepEqual(
      result.merged.bag,

      [
        line('a', 'v1', 1),
      ],
    );

    assert.deepEqual(
      result.remaining.bag,

      [
        line('b', 'v1', 2),
      ],
    );
  },
);

test(
  'does not mutate either input',

  () => {
    const account =
      snapshot(
        [item('a')],
        [line('a', 'v1', 1)],
      );

    const guest =
      snapshot(
        [item('b')],
        [line('a', 'v1', 2)],
      );

    const before =
      JSON.stringify([
        account,
        guest,
      ]);

    mergeGuestShopping(
      account,
      guest,
    );

    assert.equal(
      JSON.stringify([
        account,
        guest,
      ]),

      before,
    );
  },
);
