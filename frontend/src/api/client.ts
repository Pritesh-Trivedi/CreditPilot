import type {
  ActionItem,
  ActionPlan,
  ActionStatus,
  Analysis,
  ApiErrorDetail,
  AssistantRequest,
  AssistantResponse,
  AssistantStatus,
  Comparison,
  DemoTemplate,
  FieldError,
  LoanComparison,
  LoanRequest,
  ProfileCreate,
  ProfilePatch,
  ProfileRead,
  Roadmap,
  SnapshotInput,
  SnapshotRead,
  StrategyName,
  UtilizationSimulation,
} from '../types/api';

const BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || (import.meta.env.DEV ? 'http://localhost:8000/api/v1' : '/api/v1')
).replace(/\/+$/, '');

export class ApiError extends Error {
  status: number;
  code: string;
  fields: FieldError[];

  constructor(status: number, detail: ApiErrorDetail) {
    super(detail.message || `Request failed with status ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.code = detail.code || 'unknown_error';
    this.fields = detail.fields ?? [];
  }
}

async function request<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH';
    body?: unknown;
    signal?: AbortSignal;
  } = {}
): Promise<T> {
  const { method = 'GET', body, signal } = options;
  const headers: Record<string, string> = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      credentials: 'include',
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw new ApiError(0, {
      code: 'network_error',
      message: 'Unable to reach the CreditPilot API. Ensure the backend server is running.',
    });
  }

  const text = await response.text();
  let json: { data?: T; error?: ApiErrorDetail } = {};
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      throw new ApiError(response.status, {
        code: 'invalid_response',
        message: 'Server returned an unexpected response format.',
      });
    }
  }

  if (!response.ok) {
    throw new ApiError(
      response.status,
      json.error ?? {
        code: 'http_error',
        message: `Request failed with status ${response.status}`,
      }
    );
  }

  if (json.data === undefined) {
    throw new ApiError(response.status, {
      code: 'empty_response',
      message: 'Server response did not include data.',
    });
  }

  return json.data;
}

function withQuery(path: string, params: Record<string, string | number | boolean | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== null && v !== undefined && v !== '') {
      search.set(k, String(v));
    }
  }
  const qs = search.toString();
  return qs ? `${path}?${qs}` : path;
}

export const api = {
  getHealth: (signal?: AbortSignal) =>
    request<{ status: string }>('/health', { signal }),

  getDemoTemplates: (signal?: AbortSignal) =>
    request<DemoTemplate[]>('/demo-templates', { signal }),

  createDemoProfile: (templateId: string, fresh = true) =>
    request<ProfileRead>(withQuery(`/profiles/from-demo/${encodeURIComponent(templateId)}`, { fresh }), {
      method: 'POST',
    }),

  createProfile: (payload: ProfileCreate) =>
    request<ProfileRead>('/profiles', { method: 'POST', body: payload }),

  listProfiles: (signal?: AbortSignal) =>
    request<ProfileRead[]>('/profiles', { signal }),

  getProfile: (profileId: number, signal?: AbortSignal) =>
    request<ProfileRead>(`/profiles/${profileId}`, { signal }),

  patchProfile: (profileId: number, payload: ProfilePatch) =>
    request<ProfileRead>(`/profiles/${profileId}`, { method: 'PATCH', body: payload }),

  listSnapshots: (profileId: number, signal?: AbortSignal) =>
    request<SnapshotRead[]>(`/profiles/${profileId}/snapshots`, { signal }),

  getLatestSnapshot: (profileId: number, signal?: AbortSignal) =>
    request<SnapshotRead>(`/profiles/${profileId}/snapshots/latest`, { signal }),

  appendSnapshot: (profileId: number, payload: SnapshotInput) =>
    request<SnapshotRead>(`/profiles/${profileId}/snapshots`, { method: 'POST', body: payload }),

  getAnalysis: (profileId: number, snapshotId?: number | null, signal?: AbortSignal) =>
    request<Analysis>(withQuery(`/profiles/${profileId}/analysis`, { snapshot_id: snapshotId }), {
      signal,
    }),

  getActions: (profileId: number, snapshotId?: number | null, signal?: AbortSignal) =>
    request<ActionPlan>(withQuery(`/profiles/${profileId}/actions`, { snapshot_id: snapshotId }), {
      signal,
    }),

  updateActionStatus: (
    profileId: number,
    actionKey: string,
    status: ActionStatus,
    snapshotId?: number | null
  ) =>
    request<ActionItem>(
      withQuery(`/profiles/${profileId}/actions/${encodeURIComponent(actionKey)}`, {
        snapshot_id: snapshotId,
      }),
      { method: 'PATCH', body: { status } }
    ),

  compareRepaymentPlans: (
    profileId: number,
    payload: { budget_paise?: number | null; horizon_days?: number },
    snapshotId?: number | null,
    signal?: AbortSignal
  ) =>
    request<Comparison>(
      withQuery(`/profiles/${profileId}/repayment-plans/compare`, { snapshot_id: snapshotId }),
      { method: 'POST', body: payload, signal }
    ),

  getRoadmap: (
    profileId: number,
    params?: {
      snapshot_id?: number | null;
      budget_paise?: number | null;
      strategy?: StrategyName | null;
    },
    signal?: AbortSignal
  ) =>
    request<Roadmap>(
      withQuery(`/profiles/${profileId}/roadmap`, {
        snapshot_id: params?.snapshot_id,
        budget_paise: params?.budget_paise,
        strategy: params?.strategy,
      }),
      { signal }
    ),

  simulateUtilization: (
    profileId: number,
    payload: { horizon_days?: number; repayments_paise: Record<string, number>; budget_paise?: number | null },
    snapshotId?: number | null,
    signal?: AbortSignal
  ) =>
    request<UtilizationSimulation>(
      withQuery(`/profiles/${profileId}/simulations/utilization`, { snapshot_id: snapshotId }),
      { method: 'POST', body: payload, signal }
    ),

  compareLoans: (payload: LoanRequest, signal?: AbortSignal) =>
    request<LoanComparison>('/calculators/loan-comparison', {
      method: 'POST',
      body: payload,
      signal,
    }),

  getAssistantStatus: (signal?: AbortSignal) =>
    request<AssistantStatus>('/assistant/status', { signal }),

  askAssistant: (profileId: number, payload: AssistantRequest, signal?: AbortSignal) =>
    request<AssistantResponse>(`/profiles/${profileId}/assistant`, {
      method: 'POST',
      body: payload,
      signal,
    }),

  downloadReportPdf: async (
    profileId: number,
    params?: {
      snapshot_id?: number | null;
      strategy?: StrategyName | null;
      budget_paise?: number | null;
      horizon_days?: number | null;
    }
  ): Promise<string> => {
    const url = `${BASE_URL}${withQuery(`/profiles/${profileId}/report`, {
      snapshot_id: params?.snapshot_id,
      strategy: params?.strategy,
      budget_paise: params?.budget_paise,
      horizon_days: params?.horizon_days,
    })}`;
    let response: Response;
    try {
      response = await fetch(url, { method: 'GET', credentials: 'include' });
    } catch {
      throw new ApiError(0, {
        code: 'network_error',
        message: 'Unable to reach CreditPilot API to generate the PDF report.',
      });
    }
    if (!response.ok) {
      let detail: ApiErrorDetail = {
        code: 'report_error',
        message: `Failed to generate report (HTTP ${response.status}).`,
      };
      try {
        const parsed = await response.json();
        if (parsed?.error) detail = parsed.error;
      } catch {
        // ignore non-JSON error
      }
      throw new ApiError(response.status, detail);
    }

    const blob = await response.blob();
    const disposition = response.headers.get('Content-Disposition') ?? '';
    const match = /filename="([^"]+)"/i.exec(disposition);
    const filename = match?.[1] ?? 'creditpilot-improvement-report.pdf';

    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    return filename;
  },
};
