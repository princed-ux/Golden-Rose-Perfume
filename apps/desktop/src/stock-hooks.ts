import {
  useEffect,
  useRef,
  useState,
} from "react";

/* =========================================================
   ASYNCHRONOUS DATA LOADING
   ========================================================= */

type ResourceState<T> = {
  loader: () => Promise<T>;
  revision: number;
  data: T | null;
  error: string;
};

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Golden Rose could not complete the request.";
}

export function useResource<T>(
  loader: () => Promise<T>,
) {
  const [revision, setRevision] = useState(0);

  const [state, setState] =
    useState<ResourceState<T> | null>(null);

  useEffect(() => {
    let cancelled = false;

    void loader().then(
      data => {
        if (!cancelled) {
          setState({
            loader,
            revision,
            data,
            error: "",
          });
        }
      },
      error => {
        if (!cancelled) {
          setState({
            loader,
            revision,
            data: null,
            error: errorMessage(error),
          });
        }
      },
    );

    return () => {
      cancelled = true;
    };
  }, [loader, revision]);

  const current =
    state?.loader === loader &&
    state.revision === revision
      ? state
      : null;

  return {
    data: current?.data ?? null,
    error: current?.error ?? "",
    loading: current === null,

    refresh() {
      setRevision(value => value + 1);
    },
  };
}

/* =========================================================
   PERSISTENT REQUEST RECOVERY
   ========================================================= */

type RecoveryState<T> = {
  pending: T | null;
  blocked: boolean;
  message: string;
};

function restore<T>(
  storageKey: string,
  validate: (value: unknown) => value is T,
): RecoveryState<T> {
  try {
    const raw = localStorage.getItem(storageKey);

    if (!raw) {
      return {
        pending: null,
        blocked: false,
        message: "",
      };
    }

    const parsed: unknown = JSON.parse(raw);

    if (!validate(parsed)) {
      throw new Error("Invalid saved operation.");
    }

    return {
      pending: parsed,
      blocked: false,
      message:
        "An unfinished operation was restored. Retry the saved request before creating another one.",
    };

  } catch {
    return {
      pending: null,
      blocked: true,
      message:
        "Saved transaction data could not be restored safely. Do not clear this device's data until the previous operation has been investigated.",
    };
  }
}

export function useRecoverableMutation<T, R>({
  storageKey,
  validate,
  send,
}: {
  storageKey: string;
  validate: (value: unknown) => value is T;
  send: (request: T) => Promise<R>;
}) {
  const [state, setState] =
    useState<RecoveryState<T>>(
      () => restore(storageKey, validate),
    );

  const [busy, setBusy] = useState(false);

  const lock = useRef(false);

  async function execute(
    request: T,
    onSuccess: (result: R) => void,
  ) {
    if (lock.current || state.blocked) {
      return;
    }

    if (!validate(request)) {
      setState(current => ({
        ...current,
        message: "The operation could not be validated.",
      }));

      return;
    }

    lock.current = true;

    setBusy(true);

    try {
      /*
       * Save before dispatch. If local storage is
       * unavailable, the request must not be sent.
       */

      const serialized = JSON.stringify(request);

      const existing = localStorage.getItem(storageKey);

      if (existing && existing !== serialized) {
        throw new Error(
          "Another saved operation requires resolution.",
        );
      }

      localStorage.setItem(
        storageKey,
        serialized,
      );

      setState({
        pending: request,
        blocked: false,
        message: "",
      });

    } catch (error) {
      setState(current => ({
        ...current,
        message: errorMessage(error),
      }));

      lock.current = false;
      setBusy(false);
      return;
    }

    try {
      const result = await send(request);

      /*
       * Clear the saved request only after the backend
       * has returned a validated confirmation.
       */

      localStorage.removeItem(storageKey);

      setState({
        pending: null,
        blocked: false,
        message: "",
      });

      onSuccess(result);

    } catch (error) {
      setState({
        pending: request,
        blocked: false,
        message:
          errorMessage(error) +
          " The original request has been retained.",
      });

    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function start(
    request: T,
    onSuccess: (result: R) => void,
  ) {
    if (state.pending || state.blocked) {
      return;
    }

    await execute(request, onSuccess);
  }

  async function retry(
    onSuccess: (result: R) => void,
  ) {
    if (!state.pending) return;

    await execute(
      state.pending,
      onSuccess,
    );
  }

  function releaseAfterReview() {
    if (busy || lock.current || state.blocked) {
      return;
    }

    if (
      !window.confirm(
        "Have you checked the live product or inventory records and confirmed the outcome of this request? Releasing an unresolved request may cause a duplicate operation.",
      )
    ) {
      return;
    }

    try {
      localStorage.removeItem(storageKey);

      setState({
        pending: null,
        blocked: false,
        message: "",
      });

    } catch {
      setState(current => ({
        ...current,
        message:
          "The saved operation could not be released.",
      }));
    }
  }

  return {
    pending: state.pending,
    blocked: state.blocked,
    message: state.message,
    busy,
    start,
    retry,
    releaseAfterReview,
  };
}