import type { CommitMeta } from "./git.js";
2
const AGENT_IDENTITY =
  /\[bot\]|dependabot|copilot@github\.com|github copilot|devin-ai|devin\.ai|sweep-ai|sweep\.ai|coderabbit|openhands|cursoragent|noreply@anthropic/i;
5
const AGENT_TRAILER =
  /^(made-with|generated-by|co-authored-by|signed-off-by):[^\n]*(cursor|copilot|devin|codex|claude|\[bot\]|sweep|openhands|coderabbit)/i;
8
export interface Actor {
  login: string;
  type?: string;
}
13
export interface Scope {
  mode: "human_pr" | "agent" | "unknown";
  writers: string[];
  humanAllow: boolean;
  forgedAllow: boolean;
  humanAllow_by?: string;
}
20
export function isAgentIdentity(record: string): boolean {
  return AGENT_IDENTITY.test(record);
}
24
export function commitIsAgent(commit: CommitMeta): boolean {
  const identity = `${commit.authorName} <${commit.authorEmail}>`;
  if (isAgentIdentity(identity)) return true;
  return commit.body.split("\n").some((line) => AGENT_TRAILER.test(line.trim()));
}
30
export function hasAllow(body: string): boolean {
  return /^patchrun-allow:/im.test(body);
}
33
export function scopeFrom(commits: CommitMeta[], actor?: Actor): Scope {
  const writers = [
    ...new Set(
      commits
      .flatMap((c) => [c.authorEmail, c.authorName])
      .concat(actor?.login ? [actor.login] : []),
    ),
  ].filter(Boolean);
  44
  const actorAgent = actor
    ? actor.type === "Bot" || isAgentIdentity(actor.login)
    : false;
  const agent = actorAgent || commits.some(commitIsAgent);
  const forgedAllow = commits.some((c) => hasAllow(c.body) && commitIsAgent(c));
  const humanAllow = commits.some((c) => hasAllow(c.body) && !commitIsAgent(c));
  const humanAllow_by = commits.find((c) => hasAllow(c.body) && !commitIsAgent(c))?.authorEmail;
  51
  let mode: Scope["mode"];
  if (agent) mode = "agent";
  else if (commits.length === 0 && !actor) mode = "unknown";
  else mode = "human_pr";
  56
  return {
    mode,
    writers,
    humanAllow,
    forgedAllow,
    humanAllow_by,
  };
  }
