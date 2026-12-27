export class ApiError extends Error {
  constructor(status, body) {
    super(body.error || 'Không thực hiện được.');
    this.status = status;
    this.body = body;
  }
}

export async function api(method, path, body) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: { 'X-Portal': '1', ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, { error: 'Không kết nối được máy chủ. Hãy kiểm tra ứng dụng còn đang chạy.' });
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) window.dispatchEvent(new Event('session-expired'));
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}
