// Permission request/response bridge between server and WS client.
// Each pending tool call registers a resolver; client sends back perm:response
// with the decision, which resolves the awaiting promise.

export type PermDecision = 'allow' | 'allowAlways' | 'deny';

interface Pending {
  resolve: (d: PermDecision) => void;
  reject: (err: Error) => void;
}

export class PermissionBridge {
  private pending = new Map<string, Pending>();
  private alwaysAllowed = new Set<string>(); // keys: `${tool}:${pathOrCommand}` or just `${tool}`

  /**
   * Build an "always allowed" key for a given tool + input. Conservative:
   * only keys on the most sensitive field so that different paths still prompt.
   */
  static cacheKey(tool: string, input: Record<string, unknown>): string {
    if (tool === 'Bash') return `Bash:${String(input.command ?? '')}`;
    if (tool === 'Write' || tool === 'Edit') return `${tool}:${String(input.path ?? '')}`;
    return tool;
  }

  /**
   * Check if a tool+input combo was previously always-allowed.
   */
  isAlwaysAllowed(tool: string, input: Record<string, unknown>): boolean {
    return this.alwaysAllowed.has(PermissionBridge.cacheKey(tool, input));
  }

  /**
   * Register an always-allow exception.
   */
  markAlwaysAllowed(tool: string, input: Record<string, unknown>): void {
    this.alwaysAllowed.add(PermissionBridge.cacheKey(tool, input));
  }

  /**
   * Register a pending permission request. Returns a promise that resolves
   * when the matching requestId receives a response.
   */
  request(requestId: string): Promise<PermDecision> {
    return new Promise((resolve, reject) => {
      this.pending.set(requestId, { resolve, reject });
    });
  }

  /**
   * Resolve a pending request with the decision from the client.
   */
  respond(requestId: string, decision: PermDecision): boolean {
    const p = this.pending.get(requestId);
    if (!p) return false;
    this.pending.delete(requestId);
    p.resolve(decision);
    return true;
  }

  /**
   * Cancel all pending requests (e.g. on WS disconnect).
   */
  cancelAll(err: Error): void {
    for (const p of this.pending.values()) p.reject(err);
    this.pending.clear();
  }
}
