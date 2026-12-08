
import {
  grounded as legacy,
} from './engine.js';

import {
  resolveSiteOrigin,
} from './site-origin.js';

/* =========================================================
   GOLDEN ROSE PERFUME
   AMARA — CONTEXTUAL CONVERSATION ENGINE

   Preserves:
   - Fragrance preferences
   - Minimum and maximum budget
   - Occasion preferences
   - Ingredient exclusions
   - Follow-up conversation state
   - Verified catalogue recommendations

   All public website references use the configured
   Golden Rose domain.
========================================================= */

const terms = {
  woody: [
    'woody',
    'woodsy',
    'oud',
    'cedar',
    'sandalwood',
    'vetiver',
  ],

  floral: [
    'floral',
    'rose',
    'jasmine',
    'peony',
    'tuberose',
  ],

  fresh: [
    'fresh',
    'citrus',
    'bergamot',
    'lemon',
    'marine',
    'aquatic',
    'green',
  ],

  sweet: [
    'sweet',
    'gourmand',
    'vanilla',
    'caramel',
    'chocolate',
  ],

  fruity: [
    'fruity',
    'peach',
    'pear',
    'mango',
    'berries',
  ],

  musk: [
    'musk',
    'musky',
    'clean',
    'linen',
    'powdery',
  ],

  amber: [
    'amber',
    'spicy',
    'resin',
    'cardamom',
    'incense',
  ],
};

const UUID =
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

/* =========================================================
   NORMALIZE PREVIOUS CONVERSATION STATE

   The customer cannot introduce arbitrary styles,
   invalid budgets or unsupported occasion values
   through a previous conversation payload.
========================================================= */

function normalize(prior) {
  return {
    style:
      Object.hasOwn(
        terms,
        prior?.style,
      )
        ? prior.style
        : null,

    budgetMinor:
      Number.isSafeInteger(
        prior?.budgetMinor,
      ) &&
      prior.budgetMinor >= 0
        ? prior.budgetMinor
        : null,

    budgetMinMinor:
      Number.isSafeInteger(
        prior?.budgetMinMinor,
      ) &&
      prior.budgetMinMinor >= 0
        ? prior.budgetMinMinor
        : null,

    occasion:
      [
        'work',
        'evening',
        'gift',
        'everyday',
      ].includes(prior?.occasion)
        ? prior.occasion
        : null,

    pending:
      prior?.pending === true,

    exclusion:
      prior?.exclusion === true,
  };
}

/* =========================================================
   CATALOGUE SEARCH TERMS
========================================================= */

function getTerms(state) {
  if (state.style) {
    return terms[state.style];
  }

  if (state.occasion === 'work') {
    return [
      'office',
      'work',
      'subtle',
      'light',
      'fresh',
      'clean',
      'musk',
    ];
  }

  if (state.occasion === 'evening') {
    return [
      'evening',
      'night',
      'amber',
      'oud',
      'warm',
    ];
  }

  return [];
}

/* =========================================================
   CUSTOMER BUDGET PARSING

   Supports:
   - ₦20,000
   - 20k
   - Below ₦30,000
   - At least ₦10,000
   - Between ₦10,000 and ₦30,000
   - No budget

   All monetary values are converted to integer kobo.
========================================================= */

function readBudget(question) {
  const q = question;

  /* REMOVE EXISTING BUDGET */

  if (
    /\b(no budget|any price|remove budget)\b/
      .test(q)
  ) {
    return {
      min: null,
      max: null,
    };
  }

  /* DETECT MINIMUM AND MAXIMUM RANGE */

  const range = q.match(
    /(?:\bbetween\s+)?(?:₦|ngn\s*)?(\d[\d,]*(?:\.\d+)?)\s*(k|thousand)?\s*(?:naira\s*)?(?:-|–|—|\bto\b|\band\b)\s*(?:₦|ngn\s*)?(\d[\d,]*(?:\.\d+)?)\s*(k|thousand)?\s*(?:naira|ngn)?/i,
  );

  const minor = (
    amount,
    multiplier,
  ) =>
    Math.round(
      Number(
        amount.replaceAll(',', ''),
      ) *

      (
        multiplier
          ? 1000
          : 1
      ) *

      100,
    );

  const cue =
    /₦|\b(ngn|naira|budget|under|below|within|between|up to|less than|not more than|at least|above)\b|\d\s*k\b/
      .test(q);

  if (!cue && !range) {
    return undefined;
  }

  /* FOREIGN CURRENCIES REQUIRE CLARIFICATION */

  if (
    /[$€£]|\b(usd|gbp|eur|dollars?|pounds?|euros?)\b/
      .test(q)
  ) {
    return false;
  }

  /* VALIDATE BUDGET RANGE */

  if (range) {
    if (
      Boolean(range[2]) !==
        Boolean(range[4]) &&

      Number(
        range[1].replaceAll(',', ''),
      ) < 1000 &&

      Number(
        range[3].replaceAll(',', ''),
      ) < 1000
    ) {
      return false;
    }

    const min =
      minor(
        range[1],
        range[2],
      );

    const max =
      minor(
        range[3],
        range[4],
      );

    return (
      Number.isSafeInteger(min) &&

      Number.isSafeInteger(max) &&

      min >= 0 &&

      max >= min
    )
      ? {
          min,
          max,
        }
      : false;
  }

  /* VALIDATE A SINGLE MONETARY VALUE */

  const amounts = [
    ...q.matchAll(
      /(?:₦\s*|ngn\s*)?(\d[\d,]*(?:\.\d+)?)\s*(k\b|thousand\b|naira\b|ngn\b)?/g,
    ),
  ];

  if (!amounts.length) {
    return undefined;
  }

  if (
    amounts.length !== 1 ||

    /\b(ml|hours?|bottles?)\b/
      .test(q)
  ) {
    return false;
  }

  const value =
    minor(
      amounts[0][1],

      [
        'k',
        'thousand',
      ].includes(amounts[0][2]),
    );

  if (
    !Number.isSafeInteger(value) ||
    value <= 0
  ) {
    return false;
  }

  /* LOWER BUDGET LIMIT */

  if (
    /\b(at least|above)\b/
      .test(q)
  ) {
    return {
      min:
        value +

        (
          /\babove\b/.test(q)
            ? 1
            : 0
        ),

      max: null,
    };
  }

  /* UPPER BUDGET LIMIT */

  return {
    min: null,

    max:
      value -

      (
        /\b(under|below|less than)\b/
          .test(q)
          ? 1
          : 0
      ),
  };
}

/* =========================================================
   CONTEXTUAL CUSTOMER CONVERSATION
========================================================= */

/**
 * @param {string} question
 * @param {any} prior
 * @param {any[] | null} catalogue
 * @param {string | undefined} websiteOrigin
 */
function converse(
  question,
  prior,
  catalogue = null,
  websiteOrigin = undefined,
) {
  const state =
    normalize(prior);

  const q =
    question.trim().toLowerCase();

  const website =
    resolveSiteOrigin(
      websiteOrigin,
    );

  /* =====================================================
     STANDARD RESPONSE CONTRACT
  ===================================================== */

  const reply = (
    answer,
    route,
    recommendations = [],
    sources = [],
  ) => ({
    ok: true,

    answer,

    route,

    recommendations,

    sources,

    state: {
      ...state,
    },

    mode: 'grounded-pilot',
  });

  /* =====================================================
     NATURAL GREETINGS
  ===================================================== */

  if (
    /^(hi|hey|hello|hiya|good morning|good afternoon|good evening|how far)[!. ]*$/
      .test(q)
  ) {
    return reply(
      'Hi! Lovely to meet you. Are you looking for a new everyday fragrance, something for a special occasion, or just exploring?',

      'greeting',
    );
  }

  /* =====================================================
     CUSTOMER ACKNOWLEDGEMENTS
  ===================================================== */

  if (
    /^(thanks|thank you|okay|ok|great|nice|cool)[!. ]*$/
      .test(q)
  ) {
    return reply(
      "You're welcome! Tell me if you'd like to explore another scent or narrow down your choices.",

      'acknowledgement',
    );
  }

  /* =====================================================
     RESET PREFERENCES FOR A NEW CONVERSATION
  ===================================================== */

  if (
    /^(start over|new conversation|reset conversation)[!. ]*$/
      .test(q)
  ) {
    Object.assign(
      state,
      normalize(null),
    );

    return reply(
      'Of course. What kind of fragrance would you like to explore?',

      'reset',
    );
  }

  /* =====================================================
     VERIFIED KNOWLEDGE ENGINE

     Pass the same website origin to the original
     knowledge engine.

     Preserve its privacy restrictions and verified
     business-information responses.
  ===================================================== */

  const old =
    legacy(
      question,
      prior,
      null,
      website,
    );

  if (
    [
      'privacy',
      'knowledge',
    ].includes(old.route)
  ) {
    return {
      ...old,
      state,
    };
  }

  /* =====================================================
     IDENTIFY RECOMMENDATION REQUESTS
  ===================================================== */

  const wants =
    /\b(recommend|suggest|choose|find|show|looking for|i want|i need|trying to|what.*perfume|what.*fragrance|smell good|abeg|which.*scent)\b/
      .test(q);

  /* =====================================================
     IDENTIFY SCENT PREFERENCES
  ===================================================== */

  const selected =
    Object.keys(terms).filter(
      key =>
        terms[key].some(
          term =>
            new RegExp(
              '\\b' + term + '\\b',
              'i',
            ).test(
              q.replace(
                /golden rose(?: perfume)?/g,
                '',
              ),
            ),
        ),
    );

  /* =====================================================
     VALIDATE CUSTOMER BUDGET
  ===================================================== */

  const budget =
    readBudget(q);

  if (budget === false) {
    return reply(
      'I can help with that. Could you give me your budget in naira, for example ₦10,000 to ₦20,000?',

      'clarify_budget',
    );
  }

  if (budget) {
    state.budgetMinor =
      budget.max;

    state.budgetMinMinor =
      budget.min;
  }

  /* =====================================================
     IDENTIFY OCCASION
  ===================================================== */

  if (
    /\b(work|office|professional)\b/
      .test(q)
  ) {
    state.occasion = 'work';

  } else if (
    /\b(gift|present)\b/
      .test(q)
  ) {
    state.occasion = 'gift';

  } else if (
    /\b(evening|date night|party)\b/
      .test(q)
  ) {
    state.occasion = 'evening';

  } else if (
    /\b(everyday|daily)\b/
      .test(q)
  ) {
    state.occasion = 'everyday';
  }

  /* =====================================================
     INGREDIENT EXCLUSION PROTECTION
  ===================================================== */

  if (
    /\b(without|avoid|do not like|don't like|not like|allerg(?:y|ic)|no (?:vanilla|oud|musk|sweet|woody|floral))\b/
      .test(q)
  ) {
    state.exclusion = true;
  }

  if (state.exclusion) {
    return reply(
      'I want to respect that preference. We need reliable note or ingredient details before recommending a fragrance with that exclusion. Would you like help checking the product information?',

      'exclusion',
    );
  }

  /* =====================================================
     UPDATE PREFERRED SCENT FAMILY
  ===================================================== */

  if (selected.length === 1) {
    state.style =
      selected[0];
  }

  if (selected.length > 1) {
    return reply(
      'Those are lovely scent directions. Which would you like me to prioritize: ' +

      selected.join(', ') +

      '?',

      'clarify_style',
    );
  }

  /* =====================================================
     CONTEXTUAL CLARIFICATION
  ===================================================== */

  if (
    !wants &&

    !selected.length &&

    !budget &&

    !state.occasion &&

    !state.pending
  ) {
    return reply(
      "I'd be happy to help you find something you enjoy. Are you interested in a particular perfume, scent family, occasion or price range?",

      'clarification',
    );
  }

  state.pending = true;

  if (
    !state.style &&

    !state.occasion &&

    !wants
  ) {
    return reply(
      "Got it — I'll keep your budget in mind. Do you tend to like fresh, woody, floral or sweet fragrances?",

      'clarify_style',
    );
  }

  if (
    !state.style &&

    !state.occasion &&

    state.budgetMinor === null &&

    state.budgetMinMinor === null
  ) {
    return reply(
      "Absolutely. Let's find a scent that feels like you. Do you prefer something clean and fresh, warm and woody, or soft and sweet?",

      'clarify_style',
    );
  }

  /* =====================================================
     REQUEST CURRENT CATALOGUE DATA
  ===================================================== */

  if (catalogue === null) {
    return reply(
      "I'm checking the collection for you.",

      'catalogue_required',
    );
  }

  /* =====================================================
     MATCH ELIGIBLE CATALOGUE PRODUCTS
  ===================================================== */

  const wanted =
    getTerms(state);

  const seen =
    new Set();

  const recs =
    [];

  for (const product of catalogue) {
    /* VALIDATE PRODUCT */

    if (
      !product ||

      typeof product.id !== 'string' ||

      !UUID.test(product.id) ||

      typeof product.name !== 'string' ||

      !product.name.trim() ||

      seen.has(product.id)
    ) {
      continue;
    }

    /* SEARCH PUBLISHED PRODUCT INFORMATION */

    const haystack = [
      product.name,
      product.description,
      product.category,
      product.brand,
    ]
      .filter(
        value =>
          typeof value === 'string',
      )
      .join(' ')
      .toLowerCase();

    /* EXCLUDE DEVELOPMENT PRODUCTS */

    if (
      product.developmentOnly === true ||

      /qa[\s_-]*test|synthetic qa|training fixture|golden rose qa brand/
        .test(haystack)
    ) {
      continue;
    }

    /* MATCH FRAGRANCE OR OCCASION */

    if (
      wanted.length &&

      !wanted.some(
        term =>
          new RegExp(
            '\\b' + term + '\\b',
            'i',
          ).test(haystack),
      )
    ) {
      continue;
    }

    /* MATCH THE CUSTOMER'S BUDGET */

    if (
      !Array.isArray(product.variants) ||

      !product.variants.some(
        variant =>
          variant?.currency === 'NGN' &&

          variant.available !== false &&

          Number.isSafeInteger(
            variant.priceMinor,
          ) &&

          variant.priceMinor >=
            (
              state.budgetMinMinor ?? 0
            ) &&

          (
            state.budgetMinor === null ||

            variant.priceMinor <=
              state.budgetMinor
          ),
      )
    ) {
      continue;
    }

    seen.add(product.id);

    /* BUILD VERIFIED RECOMMENDATION */

    recs.push({
      id: product.id,

      name:
        product.name.slice(
          0,
          180,
        ),

      reason:
        state.style

          ? 'The published fragrance information matches your ' +
            state.style +
            ' preference.'

          : state.occasion === 'work'

            ? 'The published description contains notes associated with lighter or everyday fragrance styles.'

            : 'An option within your current shopping preferences.',
    });

    if (recs.length >= 4) {
      break;
    }
  }

  /* =====================================================
     NO VERIFIED CATALOGUE MATCH
  ===================================================== */

  if (!recs.length) {
    return reply(
      "I couldn't find a confirmed match in the current collection. We can try another scent family or a different budget — would you like me to broaden the search?",

      'no_match',

      [],

      [
        website + '/shop',

        website + '/contact',
      ],
    );
  }

  /* =====================================================
     SUCCESSFUL RECOMMENDATIONS
  ===================================================== */

  return reply(
    "I've picked a few fragrances worth exploring" +

    (
      state.occasion === 'work'
        ? ' for your workday'
        : ''
    ) +

    '. Tap any option below to see the available sizes and prices, and check availability before ordering.',

    'recommendations',

    recs,

    [
      website + '/shop',
    ],
  );
}

/* =========================================================
   PUBLIC ENGINE EXPORTS

   Preserve the existing gateway import contract.
========================================================= */

export {
  converse as grounded,

  getTerms,
};
