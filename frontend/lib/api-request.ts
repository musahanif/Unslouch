export type RequestFailureKind = "timeout" | "network";

export class RequestFailure extends Error {
  constructor(
    public readonly kind: RequestFailureKind,
    message: string,
  ) {
    super(message);
    this.name = "RequestFailure";
  }
}

export async function apiFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = 15_000,
): Promise<Response> {
  const controller = new AbortController();
  let timedOut = false;

  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const signal = init.signal
    ? AbortSignal.any([init.signal, controller.signal])
    : controller.signal;

  try {
    return await fetch(input, {
      ...init,
      credentials: "include",
      signal,
    });
  } catch (error) {
    if (timedOut) {
      throw new RequestFailure(
        "timeout",
        "Request timed out. Check your connection and try again.",
      );
    }

    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }

    if (error instanceof TypeError) {
      throw new RequestFailure(
        "network",
        "Could not reach the Unslouch server. Check your network and try again.",
      );
    }

    throw error;
  } finally {
    window.clearTimeout(timer);
  }
}
