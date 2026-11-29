import { apiFetch } from "@/lib/api-request";

export const API_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ??
  "http://localhost:5001";

export const WS_URL = API_URL.replace(/^http/, "ws");

type ApiResponse<T> = {
  success: boolean;
  message: string;
  data?: T;
  errors?: Record<string, unknown>;
};

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly errors?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const getErrorMessage = (payload: ApiResponse<unknown>) => {
  if (payload.errors) {
    for (const value of Object.values(payload.errors)) {
      if (typeof value === "string" && value.trim()) {
        return value;
      }
    }
  }

  return payload.message || "Request failed";
};

export async function request<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await apiFetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...init.headers,
    },
  });

  let payload: ApiResponse<T>;
  try {
    payload = (await response.json()) as ApiResponse<T>;
  } catch {
    throw new ApiError("Unexpected response from server.", response.status);
  }

  if (!response.ok || !payload.success) {
    throw new ApiError(
      getErrorMessage(payload),
      response.status,
      payload.errors,
    );
  }

  return payload.data as T;
}
