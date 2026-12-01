import {
  useReducer,
  type KeyboardEvent,
} from "react";

import { Modal } from "./dialogs";

type Operator = "+" | "−" | "×" | "÷";

interface CalculatorState {
  entry: string;
  left: number | null;
  operator: Operator | null;
  fresh: boolean;
  error: string;
  previous: {
    operator: Operator;
    operand: number;
  } | null;
}

function initialState(): CalculatorState {
  return {
    entry: "0",
    left: null,
    operator: null,
    fresh: true,
    error: "",
    previous: null,
  };
}

function isOperator(
  value: string,
): value is Operator {
  return ["+", "−", "×", "÷"].includes(value);
}

function compute(
  left: number,
  right: number,
  operator: Operator,
) {
  switch (operator) {
    case "+":
      return left + right;

    case "−":
      return left - right;

    case "×":
      return left * right;

    case "÷":
      if (right === 0) {
        throw new Error("Cannot divide by zero.");
      }

      return left / right;
  }
}

function format(value: number) {
  if (!Number.isFinite(value)) {
    throw new Error(
      "Result exceeds the supported range.",
    );
  }

  return String(
    Number(value.toPrecision(12)),
  );
}

function reducer(
  state: CalculatorState,
  key: string,
): CalculatorState {
  if (key === "C") {
    return initialState();
  }

  if (state.error) {
    if (!/^\d$/.test(key) && key !== ".") {
      return state;
    }

    return reducer(initialState(), key);
  }

  try {
    if (/^\d$/.test(key) || key === ".") {
      let entry = state.fresh
        ? "0"
        : state.entry;

      if (key === ".") {
        if (
          !entry.includes(".") &&
          !entry.includes("e")
        ) {
          entry += ".";
        }

      } else if (
        entry.replace(/[^0-9]/g, "").length < 14
      ) {
        entry =
          entry === "0"
            ? key
            : entry + key;
      }

      return {
        ...state,
        entry,
        fresh: false,
        previous: null,
      };
    }

    if (key === "⌫") {
      const entry = state.fresh
        ? "0"
        : state.entry.slice(0, -1);

      return {
        ...state,

        entry:
          !entry || entry === "-"
            ? "0"
            : entry,

        fresh: false,
        previous: null,
      };
    }

    if (key === "±") {
      return {
        ...state,
        entry: format(-Number(state.entry)),
        fresh: false,
      };
    }

    if (key === "%") {
      const value = Number(state.entry);

      const percentage =
        state.left !== null &&
        (
          state.operator === "+" ||
          state.operator === "−"
        )
          ? state.left * value / 100
          : value / 100;

      return {
        ...state,
        entry: format(percentage),
        fresh: false,
      };
    }

    if (isOperator(key)) {
      let value = Number(state.entry);

      if (
        state.left !== null &&
        state.operator &&
        !state.fresh
      ) {
        value = compute(
          state.left,
          value,
          state.operator,
        );
      }

      const entry = format(value);

      return {
        entry,
        left: Number(entry),
        operator: key,
        fresh: true,
        error: "",
        previous: null,
      };
    }

    if (key === "=") {
      if (
        state.left !== null &&
        state.operator
      ) {
        const operand = Number(state.entry);

        const result = compute(
          state.left,
          operand,
          state.operator,
        );

        return {
          entry: format(result),
          left: null,
          operator: null,
          fresh: true,
          error: "",

          previous: {
            operator: state.operator,
            operand,
          },
        };
      }

      if (state.previous) {
        return {
          ...state,

          entry: format(
            compute(
              Number(state.entry),
              state.previous.operand,
              state.previous.operator,
            ),
          ),

          fresh: true,
        };
      }
    }

    return state;

  } catch (error) {
    return {
      ...initialState(),

      error:
        error instanceof Error
          ? error.message
          : "Invalid calculation.",
    };
  }
}

const keys = [
  "%", "C", "⌫", "÷",
  "7", "8", "9", "×",
  "4", "5", "6", "−",
  "1", "2", "3", "+",
  "±", "0", ".", "=",
];

const labels: Record<string, string> = {
  "%": "Percentage",
  C: "Clear",
  "⌫": "Backspace",
  "÷": "Divide",
  "×": "Multiply",
  "−": "Subtract",
  "+": "Add",
  "±": "Change sign",
  ".": "Decimal point",
  "=": "Equals",
};

export function CalculatorDialog({
  close,
}: {
  close: () => void;
}) {
  const [state, dispatch] = useReducer(
    reducer,
    undefined,
    initialState,
  );

  function keyboard(
    event: KeyboardEvent<HTMLDivElement>,
  ) {
    if (
      event.ctrlKey ||
      event.metaKey ||
      event.altKey
    ) {
      return;
    }

    const shortcuts: Record<string, string> = {
      Enter: "=",
      Backspace: "⌫",
      Delete: "C",
      "*": "×",
      "/": "÷",
      "-": "−",
      "+": "+",
      "=": "=",
      "%": "%",
      ".": ".",
    };

    const key = /^\d$/.test(event.key)
      ? event.key
      : shortcuts[event.key];

    if (!key) return;

    event.preventDefault();
    event.stopPropagation();

    dispatch(key);
  }

  return (
    <Modal
      title="Calculator"
      close={close}
      className="gr-pos-calculator-modal"
    >
      <style>{`
        .gr-pos-calculator-modal {
          width: min(380px, 94vw) !important;
          max-width: 380px !important;
          padding: 22px !important;
          border-radius: 20px !important;
          background: #fffdfa !important;
          color: #302820 !important;
        }

        .gr-pos-calculator {
          display: grid;
          gap: 16px;
          color-scheme: light;
        }

        .gr-pos-calculator__display {
          background: #f6f1e8;
          border: 1px solid #e2d7c6;
          border-radius: 12px;
          padding: 16px;
          text-align: right;
          min-height: 100px;
          display: flex;
          flex-direction: column;
          justify-content: flex-end;
          gap: 8px;
        }

        .gr-pos-calculator__expression {
          font-size: 13px;
          color: #827362;
          min-height: 18px;
        }

        .gr-pos-calculator__value {
          display: block;
          color: #302820;
          font-family: inherit;
          font-size: clamp(24px, 3vw, 38px);
          font-weight: 600;
          font-variant-numeric: tabular-nums;
          line-height: 1.2;
          overflow-wrap: anywhere;
        }

        .gr-pos-calculator__error {
          font-size: 13px;
          color: #a33232;
        }

        .gr-pos-calculator__keys {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 8px;
        }

        .gr-pos-calculator__keys button {
          min-width: 0;
          width: 100%;
          height: 53px;
          padding: 0;
          border: 1px solid #e2d7c6;
          border-radius: 9px;
          background: #ffffff;
          color: #302820;
          font-size: 21px;
          font-weight: 500;
          cursor: pointer;
          transition:
            background 120ms ease,
            transform 120ms ease;
        }

        .gr-pos-calculator__keys button:hover {
          background: #f2e9da;
        }

        .gr-pos-calculator__keys button:active {
          transform: scale(0.96);
        }

        .gr-pos-calculator__keys button:focus-visible {
          outline: 2px solid #94703c;
          outline-offset: 2px;
        }

        .gr-pos-calculator__keys button[data-kind="operator"] {
          background: #eee4d4;
        }

        .gr-pos-calculator__keys button[data-kind="equals"] {
          background: #dfc18e;
          border-color: #c3a36e;
          font-weight: 700;
        }

        .gr-pos-calculator__hint {
          text-align: center;
          font-size: 12px;
          color: #827362;
          margin: 0;
        }
      `}</style>

      <div
        className="gr-pos-calculator"
        onKeyDownCapture={keyboard}
      >
        <section
          className="gr-pos-calculator__display"
          aria-label="Calculator display"
        >
          <span
            className="gr-pos-calculator__expression"
          >
            {state.left !== null &&
            state.operator
              ? `${state.left} ${state.operator}`
              : "Standard calculator"}
          </span>

          <output
            className="gr-pos-calculator__value"
            aria-live="polite"
          >
            {state.error ? "Error" : state.entry}
          </output>

          {state.error && (
            <span
              className="gr-pos-calculator__error"
              role="alert"
            >
              {state.error}
            </span>
          )}
        </section>

        <div className="gr-pos-calculator__keys">
          {keys.map(key => (
            <button
              key={key}
              type="button"
              aria-label={labels[key] ?? key}
              autoFocus={key === "7"}
              data-kind={
                key === "="
                  ? "equals"
                  : isOperator(key)
                    ? "operator"
                    : "number"
              }
              onClick={() => dispatch(key)}
            >
              {key}
            </button>
          ))}
        </div>

        <p className="gr-pos-calculator__hint">
          Keyboard and numeric keypad supported
        </p>
      </div>
    </Modal>
  );
}