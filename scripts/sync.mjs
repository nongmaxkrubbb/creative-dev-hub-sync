const NOTION_TOKEN = process.env.NOTION_TOKEN;
const REPOSITORY = process.env.GITHUB_REPOSITORY;
const TRACKER_ID = process.env.NOTION_GITHUB_TRACKER_DATA_SOURCE_ID;
const DEV_LOG_ID = process.env.NOTION_DEV_LOG_DATA_SOURCE_ID;
const GITHUB_TOKEN = process.env.GITHUB_TOKEN;

if (!NOTION_TOKEN || !REPOSITORY) {
  throw new Error("Missing NOTION_TOKEN or GITHUB_REPOSITORY environment variable.");
}
if (!TRACKER_ID || !DEV_LOG_ID) {
  throw new Error("Missing Notion data source IDs.");
}

const NOTION_VERSION = "2025-09-03";
const githubHeaders = {
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  ...(GITHUB_TOKEN ? { Authorization: "Bearer " + GITHUB_TOKEN } : {})
};
const notionHeaders = {
  Authorization: "Bearer " + NOTION_TOKEN,
  "Notion-Version": NOTION_VERSION,
  "Content-Type": "application/json"
};

async function request(url, options = {}, headers = {}) {
  const response = await fetch(url, { ...options, headers: { ...headers, ...(options.headers || {}) } });
  const body = await response.text();
  let data;
  try { data = body ? JSON.parse(body) : {}; } catch { data = { message: body }; }
  if (!response.ok) {
    throw new Error(response.status + " " + response.statusText + " for " + url + ": " + JSON.stringify(data));
  }
  return data;
}

async function github(path) {
  return request("https://api.github.com/repos/" + REPOSITORY + path, { headers: githubHeaders }, {});
}

async function notion(path, method = "GET", body) {
  return request("https://api.notion.com/v1" + path, {
    method,
    headers: notionHeaders,
    ...(body ? { body: JSON.stringify(body) } : {})
  });
}

async function listGithub(path) {
  const data = await github(path);
  return Array.isArray(data) ? data : [];
}

async function queryAll(dataSourceId) {
  const rows = [];
  let cursor;
  do {
    const body = { page_size: 100 };
    if (cursor) body.start_cursor = cursor;
    const result = await notion("/data_sources/" + dataSourceId + "/query", "POST", body);
    rows.push(...(result.results || []));
    cursor = result.has_more ? result.next_cursor : undefined;
  } while (cursor);
  return rows;
}

function richText(value) {
  const text = String(value || "");
  return { rich_text: text ? [{ type: "text", text: { content: text.slice(0, 1900) } }] : [] };
}

function propertyText(page, name) {
  const p = page.properties && page.properties[name];
  if (!p) return "";
  if (p.type === "title") return (p.title || []).map(x => x.plain_text).join("");
  if (p.type === "rich_text") return (p.rich_text || []).map(x => x.plain_text).join("");
  if (p.type === "url") return p.url || "";
  return "";
}

function titleProperty(name) {
  return { title: [{ type: "text", text: { content: String(name).slice(0, 1900) } }] };
}

function trackerProperties(item) {
  const labels = (item.labels || [])
    .map(label => typeof label === "string" ? label : label.name)
    .filter(name => ["bug", "enhancement", "documentation", "feature", "help wanted"].includes(name))
    .map(name => ({ name }));
  const created = item.created_at;
  const updated = item.updated_at;
  const properties = {
    Name: titleProperty(item.title || ("#" + item.number)),
    Type: { select: { name: item.kind } },
    Status: { select: { name: item.status } },
    Number: { number: item.number },
    URL: { url: item.html_url },
    Created: { date: created ? { start: created } : null },
    Updated: { date: updated ? { start: updated } : null },
    Branch: richText(item.branch || ""),
    Notes: richText(item.notes || ""),
    Labels: { multi_select: labels }
  };
  return properties;
}

async function upsertTracker(items) {
  const existing = await queryAll(TRACKER_ID);
  const byUrl = new Map(existing.map(page => [propertyText(page, "URL"), page]));
  let created = 0;
  let updated = 0;

  for (const item of items) {
    const properties = trackerProperties(item);
    const page = byUrl.get(item.html_url);
    if (page) {
      await notion("/pages/" + page.id, "PATCH", { properties });
      updated++;
    } else {
      await notion("/pages", "POST", {
        parent: { type: "data_source_id", data_source_id: TRACKER_ID },
        properties
      });
      created++;
    }
  }
  return { created, updated };
}

function devLogProperties(commit) {
  const shortSha = commit.sha.slice(0, 7);
  const message = (commit.commit && commit.commit.message || "").split("\n")[0];
  return {
    Title: titleProperty("GitHub " + shortSha + " · " + message.slice(0, 150)),
    Date: { date: { start: commit.commit.author.date } },
    "What I did": richText(message + "\nCommit: " + commit.html_url),
    "Next step": richText("Review the commit and continue development.")
  };
}

async function upsertCommits(commits) {
  const existing = await queryAll(DEV_LOG_ID);
  const byTitle = new Map(existing.map(page => [propertyText(page, "Title"), page]));
  let created = 0;
  let updated = 0;

  for (const commit of commits) {
    const shortSha = commit.sha.slice(0, 7);
    const message = (commit.commit && commit.commit.message || "").split("\n")[0];
    const title = "GitHub " + shortSha + " · " + message.slice(0, 150);
    const properties = devLogProperties(commit);
    const page = byTitle.get(title);
    if (page) {
      await notion("/pages/" + page.id, "PATCH", { properties });
      updated++;
    } else {
      await notion("/pages", "POST", {
        parent: { type: "data_source_id", data_source_id: DEV_LOG_ID },
        properties
      });
      created++;
    }
  }
  return { created, updated };
}

function normalizeIssue(issue) {
  return {
    kind: "Issue",
    number: issue.number,
    title: issue.title,
    status: issue.state === "open" ? "Open" : "Closed",
    html_url: issue.html_url,
    created_at: issue.created_at,
    updated_at: issue.updated_at,
    labels: issue.labels || [],
    notes: (issue.body || "").slice(0, 1800),
    branch: ""
  };
}

function normalizePull(pull) {
  let status = "Review";
  if (pull.merged_at) status = "Merged";
  else if (pull.state === "closed") status = "Closed";
  else if (pull.draft) status = "In Progress";
  return {
    kind: "Pull Request",
    number: pull.number,
    title: pull.title,
    status,
    html_url: pull.html_url,
    created_at: pull.created_at,
    updated_at: pull.updated_at,
    labels: pull.labels || [],
    notes: (pull.body || "").slice(0, 1800),
    branch: pull.head && pull.head.ref || ""
  };
}

async function main() {
  console.log("Starting sync for " + REPOSITORY);
  const [issuesRaw, pullsRaw, commits] = await Promise.all([
    listGithub("/issues?state=all&per_page=100&sort=updated&direction=desc"),
    listGithub("/pulls?state=all&per_page=100&sort=updated&direction=desc"),
    listGithub("/commits?per_page=30")
  ]);

  const issues = issuesRaw.filter(item => !item.pull_request).map(normalizeIssue);
  const pulls = pullsRaw.map(normalizePull);
  const tracker = await upsertTracker(issues.concat(pulls));
  const devLog = await upsertCommits(commits);

  console.log(JSON.stringify({
    repository: REPOSITORY,
    issuesFetched: issues.length,
    pullRequestsFetched: pulls.length,
    commitsFetched: commits.length,
    tracker,
    devLog
  }, null, 2));
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
