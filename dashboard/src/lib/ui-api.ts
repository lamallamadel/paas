export class ApiError extends Error {
  status: number;
  source?: string;
  detail?: string;

  constructor(message: string, status: number, source?: string, detail?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.source = source;
    this.detail = detail;
  }
}

async function handleResponse<T>(response: Response): Promise<T> {
  const contentType = response.headers.get("content-type");
  const isJson = contentType && contentType.includes("application/json");
  
  if (!response.ok) {
    let message = `API request failed with status ${response.status}`;
    let detail: string | undefined;
    let source: string | undefined;

    if (isJson) {
      try {
        const errorData = await response.json();
        message = errorData.error || errorData.message || message;
        detail = errorData.detail;
        source = errorData.source;
      } catch {
        // Fallback to default message
      }
    } else {
      const text = await response.text().catch(() => "");
      if (text) detail = text;
    }

    throw new ApiError(message, response.status, source, detail);
  }

  if (!isJson) {
    throw new Error("Response was not JSON");
  }

  return response.json() as Promise<T>;
}

export async function apiGet<T>(url: string, options?: RequestInit): Promise<T> {
  try {
    const response = await fetch(url, {
      ...options,
      method: "GET",
      headers: {
        "Accept": "application/json",
        ...(options?.headers || {}),
      },
    });
    return await handleResponse<T>(response);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new Error(error instanceof Error ? error.message : "Network error");
  }
}

export async function apiPost<T>(url: string, body: unknown, options?: RequestInit): Promise<T> {
  try {
    const response = await fetch(url, {
      ...options,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json",
        ...(options?.headers || {}),
      },
      body: JSON.stringify(body),
    });
    return await handleResponse<T>(response);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new Error(error instanceof Error ? error.message : "Network error");
  }
}
