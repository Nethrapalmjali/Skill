const API_BASE = "/api";

// Parse a JSON body, tolerating empty or non-JSON responses (e.g. the bare
// 401/403 the auth middleware sends) instead of throwing a SyntaxError.
async function parseBody(res: Response): Promise<any> {
  try {
    return await res.json();
  } catch {
    return {};
  }
}

// For data endpoints: throw on HTTP errors so callers' catch blocks run
// instead of treating an error response as success.
async function requestOrThrow(url: string, init?: RequestInit) {
  const res = await fetch(url, init);
  const body = await parseBody(res);
  if (!res.ok) {
    throw new Error(body?.message || `Request failed (${res.status})`);
  }
  return body;
}

export const api = {
  // Auth endpoints return { message } on failure, which the forms display,
  // so they resolve with the body rather than throwing.
  async register(data: any) {
    const res = await fetch(`${API_BASE}/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    return parseBody(res);
  },

  async login(data: any) {
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    return parseBody(res);
  },

  async getProfile(token: string) {
    const res = await fetch(`${API_BASE}/user/profile`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    return parseBody(res);
  },

  async updateProfile(token: string, data: any) {
    return requestOrThrow(`${API_BASE}/user/profile`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(data),
    });
  },

  async getJobs() {
    return requestOrThrow(`${API_BASE}/jobs`);
  },

  async getCourses() {
    return requestOrThrow(`${API_BASE}/courses`);
  },
};
