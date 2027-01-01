import type { CommitMeta } from "./git.js";

const AGENT_IDENTITY =
  /\[bot\]|dependabot|copilot@github\.com|github copilot|devin-ai|devin\.ai|sweep-ai|sweep\.ai|coderabbit|openhands|cursoragent|noreply@anthropic/i;

const AGENT_TRAILER =
  /^(made-with|generated-by|co-authored-by|signed-off-by):[^\n]*(cursor|copilot|devin|codex|\[bot\]|sweep|openhands|coderabbit)/i;

export interface Actor {
  login: string;
  type?: string;
}

export interface Scope {
  mode: "human_pr" | "agent" | "unknown";
  writers: string[];
  humanAllow: boolean;
  forgedAllow: boolean;
}

export function isTrustedHuman(commit: CommitMeta): boolean {
  const trustedHumans = (process.env.PATCHRUN_TRUSTED_HUMANS || "").split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
  if (trustedHumans.length === 0) return false;
  const id = `${commit.authorName} <${commit.authorEmail}>`.toLowerCase();
  return trustedHumans.some(t => id.includes(t));
}

export function isActorTrusted(actor?: Actor): boolean {
  const trustedHumans = (process.env.PATCHRUN_TRUSTED_HUMANS || "").split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
  if (trustedHumans.length === 0 || !actor) return false;
  return trustedHumans.some(t => actor.login.toLowerCase().includes(t));
}

export function isAgentIdentity(record: string): boolean {
  return AGENT_IDENTITY.test(record);
}

export function commitIsAgent(commit: CommitMeta): boolean {
  const identity = `${commit.authorName} <${commit.authorEmail}>`;
  if (isAgentIdentity(identity)) return true;
  return commit.body.split("\n").some((line) => AGENT_TRAILER.test(line.trim()));
}

export function hasAllow(body: string): boolean {
  return /^patchrun-allow:/im.test(body);
}

export function scopeFrom(commits: CommitMeta[], actor?: Actor): Scope {
  const writers = [
    ...new Set(
      commits
        .flatMap((c) => [c.authorEmail, c.authorName])
        .concat(actor?.login ? [actor.login] : []),
    ),
  ].filter(Boolean);

  const actorAgent = actor
    ? actor.type === "Bot" || isAgentIdentity(actor.login)
    : false;

  const trustedCommits = commits.length === 0 || commits.every(isTrustedHuman);
  const trustedActor = !actor || isActorTrusted(actor);
  const trustedHumans = (process.env.PATCHRUN_TRUSTED_HUMANS || "").split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
  const isTrusted = trustedHumans.length > 0 && trustedCommits && trustedActor;

  const agent = actorAgent || commits.some(commitIsAgent) || !isTrusted;
  const forgedAllow = commits.some((c) => hasAllow(c.body) && commitIsAgent(c));
  const humanAllow = commits.some((c) => hasAllow(c.body) && !commitIsAgent(c));

  let mode: Scope["mode"];
  if (agent) mode = "agent";
  else if (commits.length === 0 && !actor) mode = "unknown";
  else mode = "human_pr";

  return {
    mode,
    writers,
    humanAllow: humanAllow && mode === "agent",
    forgedAllow: forgedAllow && mode === "agent",
  };
}
