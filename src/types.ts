// API types for CCR /v1/sessions (anthropic-beta: ccr-byoc-2025-07-29)

export interface OAuthCredentials {
  claudeAiOauth: {
    accessToken: string;
    refreshToken: string;
    expiresAt: number;
    scopes: string[];
    subscriptionType: string;
  };
}

export interface OAuthProfile {
  account: {
    uuid: string;
    email: string;
    display_name?: string;
  };
  organization: {
    uuid: string;
    name: string;
    billing_type?: string;
  };
}

export interface GitSource {
  type: 'git_repository';
  url: string;
  revision: string;
  allow_unrestricted_git_push?: boolean;
  sparse_checkout_paths?: string[];
}

export interface SessionContext {
  sources: GitSource[];
  outcomes?: unknown[];
  environment_variables?: Record<string, string>;
  allowed_tools?: string[];
  disallowed_tools?: string[];
  append_system_prompt?: string;
  cwd?: string;
}

export interface CreateSessionRequest {
  title: string;
  events: unknown[];
  session_context: SessionContext;
  environment_id: string;
}

export interface Session {
  id: string;
  title: string;
  environment_id: string;
  created_at: string;
  updated_at: string;
  session_status?: string;
  connection_status?: string;
  session_context: SessionContext;
}

export interface Environment {
  id: string;
  name: string;
  state: string;
}

export interface SessionEvent {
  id?: string;
  type: string;
  content?: Array<{ type: string; text?: string }>;
  tool_result?: { content?: Array<{ type: string; text?: string }> };
  processed_at?: string;
}

export interface EventsResponse {
  data: SessionEvent[];
  has_more?: boolean;
  next_page?: string;
}

export interface GitInfo {
  url: string;
  owner: string;
  name: string;
  branch: string;
  revision: string;
}
