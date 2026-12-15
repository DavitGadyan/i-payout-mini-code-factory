// Evidence from REAL Azure DevOps MCP responses. The PostToolUse hook passes each successful `ado` write call
// here; the result is stored in the run, and the factory's gates and reports use only this — never the agent's
// own claims about what it did.

/** All JSON objects found in an MCP tool response (content blocks with JSON text, or plain objects). */
export function responseObjects(resp) {
  const out = [];
  const visit = (v) => {
    if (v == null) return;
    if (typeof v === "string") {
      const t = v.trim();
      if (t.startsWith("{") || t.startsWith("[")) { try { visit(JSON.parse(t)); } catch { /* not JSON */ } }
      return;
    }
    if (Array.isArray(v)) { v.forEach(visit); return; }
    if (typeof v === "object") {
      if (v.type === "text" && typeof v.text === "string") { visit(v.text); return; }
      if (Array.isArray(v.content)) { v.content.forEach(visit); if (Object.keys(v).length === 1) return; }
      out.push(v);
    }
  };
  visit(resp);
  return out;
}

const isError = (resp) => {
  const s = JSON.stringify(resp ?? "");
  return /"isError"\s*:\s*true/.test(s) || /^"?(Error|error)[: ]/.test(s.replace(/^\[?\{?"?type"?:"?text"?,"?text"?:"?/, ""));
};
const now = () => new Date().toISOString();
const strip = (r) => String(r || "").replace(/^refs\/heads\//, "");
const fieldOf = (o, name) => o?.fields?.[name] ?? null;

/**
 * Record what an `ado` MCP write call really did, on the run it belongs to.
 * Returns a short description (for the audit log) or null when the call is not about this run.
 */
export function capture(run, toolName, input = {}, response) {
  const name = toolName.split("__").pop();
  const ev = (run.evidence ||= { workItem: [], branch: null, pr: null, reviewers: [], prComments: [] });
  const objs = responseObjects(response);
  const failed = isError(response);

  if (name === "repo_create_branch") {
    if (strip(input.branchName) !== run.plannedBranch) return null;
    ev.branch = { name: strip(input.branchName), ok: !failed, at: now() };
    return `branch ${ev.branch.name} ${failed ? "FAILED" : "created"}`;
  }

  if (name === "wit_work_item_write" && input.action === "update" && Number(input.id) === Number(run.workItemId)) {
    const after = objs.find((o) => o.fields) || null;
    const entry = {
      at: now(), ok: !failed && !!after,
      state: fieldOf(after, "System.State"), tags: fieldOf(after, "System.Tags"),
      assignedTo: fieldOf(after, "System.AssignedTo")?.uniqueName || fieldOf(after, "System.AssignedTo") || null,
      stage: run.state,
    };
    ev.workItem.push(entry);
    return `ticket #${run.workItemId} ${entry.ok ? `→ ${entry.state} [${entry.tags || ""}]` : "update FAILED"}`;
  }

  if (name === "wit_work_item_comment_write" && Number(input.workItemId) === Number(run.workItemId)) {
    ev.workItem.push({ at: now(), ok: !failed, comment: true, stage: run.state });
    return `ticket #${run.workItemId} comment ${failed ? "FAILED" : "added"}`;
  }

  if (name === "repo_pull_request_write") {
    if (input.action === "create" && strip(input.sourceRefName) === run.workspace?.branch) {
      const pr = objs.find((o) => o.pullRequestId) || null;
      ev.pr = pr && !failed
        ? { id: pr.pullRequestId, isDraft: pr.isDraft === true, status: pr.status || "active", url: prWebUrl(run, pr.pullRequestId), at: now() }
        : { ok: false, error: JSON.stringify(response).slice(0, 300), at: now() };
      return ev.pr.id ? `PR !${ev.pr.id} created (draft: ${ev.pr.isDraft})` : "PR create FAILED";
    }
    if (input.action === "update_reviewers" && ev.pr?.id && Number(input.pullRequestId) === ev.pr.id) {
      ev.reviewers.push({ at: now(), ok: !failed, reviewerIds: input.reviewerIds || [] });
      return `PR !${ev.pr.id} reviewers ${failed ? "FAILED" : "added"}`;
    }
  }

  if (name === "repo_pull_request_thread_write" && ev.pr?.id && Number(input.pullRequestId) === ev.pr.id) {
    ev.prComments.push({ at: now(), ok: !failed, action: input.action });
    return `PR !${ev.pr.id} comment ${failed ? "FAILED" : "added"}`;
  }
  return null;
}

function prWebUrl(run, id) {
  const repo = run.workspace?.repo || run.repo?.name || "";
  return `https://dev.azure.com/${encodeURIComponent(run.org)}/${encodeURIComponent(run.project)}/_git/${encodeURIComponent(repo)}/pullrequest/${id}`;
}

/** Was the ticket moved/marked for `stage` according to real responses? */
export function ticketUpdatedDuring(run, stages) {
  return (run.evidence?.workItem || []).some((e) => e.ok && !e.comment && stages.includes(e.stage));
}
