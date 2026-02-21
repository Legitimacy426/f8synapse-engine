# Phase 1: Security Hardening + Reliability - Context

**Gathered:** 2026-02-21
**Status:** Ready for planning

<domain>
## Phase Boundary

Harden the engine so it executes workflows safely: sandbox AgentNode tool execution to prevent RCE, isolate tenant secrets so cross-tenant leakage is impossible, fix DAG race conditions under parallel load, remove stale V1 schema (full removal with migration guidance), and wire observability + ESLint security rules. No new features — this is about making what exists safe to publish.

</domain>

<decisions>
## Implementation Decisions

### Sandbox boundaries
- **Sandbox exposure and I/O model:** Claude's discretion — determine the right balance between pure compute isolation and controlled I/O via engine-provided callbacks based on codebase patterns and security research
- **Forbidden access behavior:** Design for best UX — fail clearly and informatively rather than silently. Emit observability events so embedding developers can detect abuse patterns. Think like a pro UX designer: the developer should immediately understand what happened and why
- **Resource limits (CPU/memory):** Claude's discretion — determine appropriate defaults and whether they should be configurable per tenant/workflow
- **SSRF protection (HttpRequestNode):** Claude's discretion — pick the right default protection approach (private IP blocking, allowlist, or hybrid)

### V1 migration experience
- **Detection behavior:** Reject V1 workflows with a clear, diff-style error showing exactly what changed between V1 and V2 and what to fix
- **V1 schema code:** Full removal from codebase — clean break, no legacy module. The codebase only knows V2
- **V1 detection method:** Claude's discretion — determine best detection approach (version field, structural shape, or hybrid) based on actual codebase
- **Error format:** Both human-readable guidance AND machine-readable JSON patch format, so tooling could consume it to auto-fix

### Tenant secret isolation
- **API shape:** Claude's discretion — design based on existing TenantContext patterns in the codebase
- **EnvSecretsAdapter fix:** Claude's discretion — determine best approach for tenant isolation (prefix-based, single-tenant-only designation, or other)
- **Runtime enforcement depth:** Claude's discretion — evaluate whether API-level scoping is sufficient or defense-in-depth runtime guards are warranted
- **Convex encryption at rest:** Claude's discretion — evaluate tradeoff between encryption overhead and Convex's built-in security model

### Security error verbosity
- **RCE/sandbox violations:** Detailed, full context — show what was attempted, what was blocked, and why. The embedding developer gets complete visibility
- **Observability integration:** Claude's discretion — determine whether security violations should emit structured events through ObservabilityManager in addition to throwing
- **SSRF logging:** Claude's discretion — evaluate whether to log full URL, domain only, or contextual approach
- **ESLint rule messaging:** Claude's discretion — determine whether custom fix suggestions add value beyond standard rule docs

### Claude's Discretion
- Sandbox I/O model (pure compute vs controlled callbacks)
- Resource limit defaults and configurability
- SSRF protection approach
- Tenant secret API shape and EnvSecretsAdapter isolation strategy
- Runtime enforcement depth for tenant isolation
- Convex secret encryption decision
- Observability event emission for security violations
- SSRF log verbosity
- ESLint fix suggestion approach
- V1 detection method

</decisions>

<specifics>
## Specific Ideas

- "Think like a pro UX designer" for sandbox violation handling — errors should be immediately understandable, not cryptic
- V1 migration should provide both human-readable AND machine-readable (JSON patch) error output so tooling can auto-fix
- Full V1 removal — no legacy code, no deprecated module, clean break
- Detailed error context for RCE attempts — embedding developers need full transparency on what their workflows are doing

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope

</deferred>

---

*Phase: 01-security-hardening-reliability*
*Context gathered: 2026-02-21*
