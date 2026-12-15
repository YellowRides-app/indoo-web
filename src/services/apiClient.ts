import { z } from "zod";
import { useAuthStore } from "@/store/useAuthStore";
import { AuthTokensSchema, ProblemDetailsSchema } from "@/types/api";
import { generateUuid, getOrCreateDeviceId } from "@/lib/utils";

export const GATEWAY_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://localhost:8080";

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 500, code = "API_ERROR") {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

let refreshPromise: Promise<string | null> | null = null;

export async function attemptTokenRefresh(): Promise<string | null> {
  const { refreshToken, setTokens, clearAuth } = useAuthStore.getState();
  if (!refreshToken) return null;

  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    try {
      const res = await fetch(`${GATEWAY_BASE_URL}/auth/refresh`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Request-Id": generateUuid(),
          "X-Device-Id": getOrCreateDeviceId(),
        },
        body: JSON.stringify({ refreshToken }),
      });

      if (!res.ok) {
        // Only a rejected refresh token signs out; a gateway that is restarting (5xx) keeps the session.
        if (res.status === 400 || res.status === 401 || res.status === 403) clearAuth();
        return null;
      }

      const json = await res.json();
      const payload = json?.data ?? json;
      const parsed = AuthTokensSchema.safeParse(payload);
      if (!parsed.success) {
        clearAuth();
        return null;
      }
      setTokens(parsed.data.accessToken, parsed.data.refreshToken);
      return parsed.data.accessToken;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

export interface ApiRequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  auth?: boolean;
  rawText?: boolean;
}

export async function apiRequest<T = unknown>(
  path: string,
  options: ApiRequestOptions = {},
  schema?: z.ZodType<T, z.ZodTypeDef, unknown>
): Promise<T> {
  const { body, auth = true, rawText = false, headers: customHeaders, ...rest } = options;
  const url = path.startsWith("http") ? path : `${GATEWAY_BASE_URL}${path.startsWith("/") ? "" : "/"}${path}`;

  const headers = new Headers(customHeaders);
  headers.set("X-Request-Id", generateUuid());
  headers.set("X-Device-Id", getOrCreateDeviceId());
  headers.set("X-Platform", "web");

  const isFormData = typeof FormData !== "undefined" && body instanceof FormData;
  const isBlob = typeof Blob !== "undefined" && body instanceof Blob;
  if (body !== undefined && !isFormData && !isBlob && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  if (auth) {
    const token = useAuthStore.getState().accessToken;
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
  }

  const serializedBody =
    body === undefined
      ? undefined
      : isFormData || isBlob || typeof body === "string"
        ? (body as BodyInit)
        : JSON.stringify(body);

  const fetchWithTimeout = async (targetHeaders: Headers): Promise<Response> => {
    const controller = new AbortController();
    const timer = !rest.signal
      ? setTimeout(() => controller.abort(), 12000)
      : undefined;
    try {
      return await fetch(url, {
        ...rest,
        signal: rest.signal ?? controller.signal,
        headers: targetHeaders,
        body: serializedBody,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        throw new ApiError(
          "Backend request timed out. Check that Gateway & Docker services are running.",
          408,
          "TIMEOUT"
        );
      }
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  let response = await fetchWithTimeout(headers);

  if (response.status === 401 && auth && useAuthStore.getState().refreshToken) {
    const nextToken = await attemptTokenRefresh();
    if (nextToken) {
      headers.set("Authorization", `Bearer ${nextToken}`);
      response = await fetchWithTimeout(headers);
    }
  }

  if (!response.ok) {
    let errMsg = `Request failed (${response.status})`;
    let errCode = `HTTP_${response.status}`;
    try {
      const errJson = await response.json();
      const problem = ProblemDetailsSchema.safeParse(errJson);
      if (problem.success) {
        errMsg =
          problem.data.detail ||
          problem.data.message ||
          problem.data.title ||
          errMsg;
        errCode = problem.data.code || problem.data.title || errCode;
      }
    } catch {
      // Ignore parse error on non-JSON error responses
    }
    throw new ApiError(errMsg, response.status, errCode);
  }

  if (rawText) {
    return (await response.text()) as unknown as T;
  }

  const text = await response.text();
  if (!text) {
    return {} as T;
  }

  const parsedJson = JSON.parse(text);
  // Backend wraps responses in ApiResponse.Success { data, message } except legacy endpoints
  const unwrapped =
    parsedJson &&
    typeof parsedJson === "object" &&
    "data" in parsedJson &&
    parsedJson.data !== undefined &&
    !("success" in parsedJson && "accessToken" in parsedJson)
      ? parsedJson.data
      : parsedJson;

  if (schema) {
    const validated = schema.safeParse(unwrapped);
    if (!validated.success) {
      console.warn(`Zod validation warning on ${path}:`, validated.error.flatten());
      return unwrapped as T;
    }
    return validated.data;
  }

  return unwrapped as T;
}
