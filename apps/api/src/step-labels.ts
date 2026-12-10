const APPS: Record<string, string> = {
  notion: "Notion",
  gmail: "Gmail",
  googlecalendar: "your calendar",
  googledocs: "Google Docs",
  googlesheets: "Google Sheets",
  googledrive: "Google Drive",
  googleslides: "Google Slides",
  slack: "Slack",
  github: "GitHub",
  linear: "Linear",
  trello: "Trello",
  asana: "Asana",
  airtable: "Airtable",
  hubspot: "HubSpot",
  outlook: "Outlook",
  discord: "Discord",
  calendly: "Calendly",
  figma: "Figma",
  jira: "Jira",
  shopify: "Shopify",
  stripe: "Stripe",
  dropbox: "Dropbox",
  zoom: "Zoom",
  twitter: "X",
};

type Args = Record<string, unknown>;

const clip = (text: string, max = 40) => {
  const one = text.replace(/\s+/g, " ").trim();
  if (one.length <= max) return one;
  const cut = one.slice(0, max - 1).trimEnd();
  const space = cut.lastIndexOf(" ");
  return `${(space > max - 14 ? cut.slice(0, space) : cut).trimEnd()}…`;
};
const quote = (text: string | null) => (text ? `“${clip(text)}”` : null);
const str = (args: Args, ...keys: string[]) => {
  for (const key of keys) {
    const value = args[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (Array.isArray(value) && typeof value[0] === "string" && value[0].trim()) return value[0].trim();
  }
  return null;
};

function blockText(block: Args): string | null {
  const direct = str(block, "content", "text", "title", "plain_text", "name");
  if (direct) return direct;
  for (const value of Object.values(block)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item && typeof item === "object") {
          const found = blockText(item as Args);
          if (found) return found;
        }
      }
    } else if (value && typeof value === "object") {
      const found = blockText(value as Args);
      if (found) return found;
    }
  }
  return null;
}

function blocksIn(value: unknown, out: { kind: string; text: string | null }[] = []) {
  if (Array.isArray(value)) {
    for (const item of value) blocksIn(item, out);
  } else if (value && typeof value === "object") {
    const record = value as Args;
    const kind = typeof record.block_property === "string" ? record.block_property : typeof record.type === "string" ? record.type : null;
    if (kind && /heading|paragraph|bullet|numbered|to_do|todo|toggle|quote|callout|code|table|divider|image|bookmark/.test(kind)) {
      out.push({ kind, text: blockText(record) });
    } else {
      for (const child of Object.values(record)) blocksIn(child, out);
    }
  }
  return out;
}

function describeBlocks(args: Args): string {
  const blocks = blocksIn(args);
  if (!blocks.length) return "Writing on the page";
  const heading = blocks.find((block) => block.kind.includes("heading") && block.text);
  if (blocks.length > 1 && heading) return `Writing the ${quote(heading.text)} section`;
  const first = blocks[0]!;
  if (first.kind.includes("heading")) return first.text ? `Writing the heading ${quote(first.text)}` : "Writing a heading";
  if (/to_do|todo/.test(first.kind)) return "Adding a checklist";
  if (/bullet|numbered/.test(first.kind)) return "Adding a list";
  if (first.kind.includes("table")) return "Building a table";
  if (first.kind.includes("divider")) return "Adding a divider";
  if (first.kind.includes("image")) return "Adding an image";
  if (first.kind.includes("code")) return "Adding a code block";
  if (first.kind.includes("quote") || first.kind.includes("callout")) return "Adding a callout";
  return "Writing a paragraph";
}

const recipient = (args: Args) => {
  const to = str(args, "recipient_email", "to", "recipient", "email");
  return to ? clip(to, 32) : null;
};

/** True when the string is provider search syntax, not something a person would say aloud. */
function looksLikeSearchOperators(query: string): boolean {
  return /\b(is|from|to|cc|bcc|subject|label|category|has|in|before|after|newer_than|older_than|filename|size|list|deliveredto):/i.test(query)
    || /(?:^|\s)-category:/i.test(query)
    || /\b(?:OR|AND)\b/.test(query) && /[():]/.test(query);
}

function operatorValue(query: string, key: string): string | null {
  const match = query.match(new RegExp(`(?:^|\\s)${key}:("([^"]+)"|[^\\s]+)`, "i"));
  if (!match) return null;
  return (match[2] ?? match[1] ?? "").replace(/^<|>$/g, "").trim() || null;
}

/** Turn Gmail/Outlook-style queries into short human status lines. Never echo raw operators in the hero line. */
export function mailboxSearchLabel(query: string | null | undefined, fallback = "Checking your inbox"): string {
  const q = query?.replace(/\s+/g, " ").trim();
  if (!q) return fallback;

  if (!looksLikeSearchOperators(q)) return `Searching your inbox for ${quote(q)}`;

  const lower = q.toLowerCase();
  const unread = /\bis:unread\b/.test(lower);
  const starred = /\bis:starred\b/.test(lower);
  const important = /\bis:important\b/.test(lower);
  const drafts = /\bin:drafts?\b/.test(lower) || /\bis:draft\b/.test(lower);
  const sent = /\bin:sent\b/.test(lower);
  const from = operatorValue(q, "from");
  const to = operatorValue(q, "to");
  const subject = operatorValue(q, "subject");
  const recent = /\b(?:newer_than|after):/i.test(q);

  if (drafts) return "Checking your drafts";
  if (sent && !from && !to && !subject) return "Checking sent mail";
  if (starred && !from && !to && !subject) return "Checking starred mail";
  if (important && !from && !to && !subject) return "Checking important mail";
  if (unread && !from && !to && !subject) return recent ? "Checking recent unread mail" : "Checking unread mail";
  if (from && !to && !subject) return `Checking mail from ${clip(from, 28)}`;
  if (to && !from && !subject) return `Checking mail to ${clip(to, 28)}`;
  if (subject && !from && !to) return `Searching mail about ${quote(subject)}`;
  if (recent && !from && !to && !subject && !unread) return "Checking recent mail";
  return "Searching your inbox";
}

function known(slug: string, args: Args): string | null {
  switch (slug) {
    case "COMPOSIO_SEARCH_TOOLS":
      return "Finding the right app";
    case "COMPOSIO_GET_TOOL_SCHEMAS":
      return "Getting ready";
    case "COMPOSIO_MULTI_EXECUTE_TOOL":
      return "Working with your apps";
    case "NOTION_CREATE_NOTION_PAGE":
    case "NOTION_CREATE_PAGE": {
      const title = str(args, "title", "name");
      return title ? `Creating ${quote(title)} in Notion` : "Creating a page in Notion";
    }
    case "NOTION_ADD_PAGE_CONTENT":
    case "NOTION_ADD_MULTIPLE_PAGE_CONTENT":
    case "NOTION_APPEND_BLOCK_CHILDREN":
    case "NOTION_APPEND_TEXT_BLOCKS":
    case "NOTION_APPEND_CONTENT_BLOCKS":
      return describeBlocks(args);
    case "NOTION_UPDATE_PAGE":
      return "Updating the page";
    case "NOTION_SEARCH_NOTION_PAGE": {
      const q = str(args, "query");
      return q ? `Searching Notion for ${quote(q)}` : "Looking through your Notion";
    }
    case "NOTION_INSERT_ROW_DATABASE":
      return "Adding a row to the database";
    case "NOTION_QUERY_DATABASE":
    case "NOTION_FETCH_DATA":
    case "NOTION_FETCH_ALL_BLOCK_CONTENTS":
    case "NOTION_GET_PAGE":
      return "Reading your Notion";
    case "GMAIL_SEND_EMAIL": {
      const to = recipient(args);
      return to ? `Sending the email to ${to}` : "Sending the email";
    }
    case "GMAIL_CREATE_EMAIL_DRAFT": {
      const to = recipient(args);
      return to ? `Drafting an email to ${to}` : "Drafting an email";
    }
    case "GMAIL_REPLY_TO_THREAD":
      return "Writing a reply";
    case "GMAIL_FETCH_EMAILS":
    case "GMAIL_LIST_THREADS":
    case "GMAIL_SEARCH_PEOPLE":
      return mailboxSearchLabel(str(args, "query", "q"));
    case "GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID":
    case "GMAIL_FETCH_MESSAGE_BY_THREAD_ID":
    case "GMAIL_GET_ATTACHMENT":
      return "Reading an email";
    case "GMAIL_ADD_LABEL_TO_EMAIL":
    case "GMAIL_REMOVE_LABEL":
      return "Updating your inbox";
    case "OUTLOOK_OUTLOOK_LIST_MESSAGES":
    case "OUTLOOK_OUTLOOK_SEARCH_MESSAGES":
    case "OUTLOOK_LIST_MESSAGES":
    case "OUTLOOK_SEARCH_MESSAGES":
      return mailboxSearchLabel(str(args, "query", "q", "search"), "Checking Outlook");
    case "OUTLOOK_OUTLOOK_GET_MESSAGE":
    case "OUTLOOK_GET_MESSAGE":
      return "Reading an email";
    case "OUTLOOK_OUTLOOK_SEND_EMAIL":
    case "OUTLOOK_SEND_EMAIL": {
      const to = recipient(args);
      return to ? `Sending the email to ${to}` : "Sending the email";
    }
    case "GOOGLECALENDAR_FIND_FREE_SLOTS":
      return "Checking when you’re free";
    case "GOOGLECALENDAR_EVENTS_LIST":
    case "GOOGLECALENDAR_FIND_EVENT":
    case "GOOGLECALENDAR_LIST_EVENTS":
    case "GOOGLECALENDAR_GET_EVENT":
      return "Looking at your calendar";
    case "GOOGLECALENDAR_CREATE_EVENT": {
      const title = str(args, "summary", "title");
      return title ? `Adding ${quote(title)} to your calendar` : "Adding it to your calendar";
    }
    case "GOOGLECALENDAR_UPDATE_EVENT":
      return "Updating your calendar";
    case "GOOGLECALENDAR_DELETE_EVENT":
      return "Removing a calendar event";
    case "GOOGLEDOCS_CREATE_DOCUMENT":
    case "GOOGLEDOCS_CREATE_DOCUMENT_MARKDOWN": {
      const title = str(args, "title");
      return title ? `Creating the doc ${quote(title)}` : "Creating a doc";
    }
    case "GOOGLEDOCS_GET_DOCUMENT_BY_ID":
    case "GOOGLEDOCS_UPDATE_EXISTING_DOCUMENT":
      return "Working on a doc";
    case "GOOGLESHEETS_CREATE_GOOGLE_SHEET1":
    case "GOOGLESHEETS_CREATE_SPREADSHEET": {
      const title = str(args, "title");
      return title ? `Creating the sheet ${quote(title)}` : "Creating a sheet";
    }
    case "GOOGLESHEETS_BATCH_GET":
    case "GOOGLESHEETS_GET_SPREADSHEET_INFO":
    case "GOOGLESHEETS_VALUES_GET":
      return "Reading your sheet";
    case "GOOGLEDRIVE_FIND_FILE":
    case "GOOGLEDRIVE_LIST_FILES":
    case "GOOGLEDRIVE_SEARCH_FILES": {
      const q = str(args, "query", "q", "name");
      if (q && !looksLikeSearchOperators(q)) return `Looking in Drive for ${quote(q)}`;
      return "Looking through Drive";
    }
    case "SLACK_SEND_MESSAGE":
    case "SLACK_CHAT_POST_MESSAGE":
    case "SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL": {
      const channel = str(args, "channel", "channel_name");
      return channel ? `Posting in ${channel.startsWith("#") || channel.startsWith("C") ? channel : `#${channel}`}` : "Posting in Slack";
    }
    case "SLACK_FETCH_CONVERSATION_HISTORY":
    case "SLACK_CONVERSATIONS_HISTORY":
    case "SLACK_SEARCH_MESSAGES":
      return "Reading Slack";
    case "GITHUB_CREATE_AN_ISSUE":
    case "GITHUB_CREATE_ISSUE": {
      const title = str(args, "title");
      return title ? `Opening the issue ${quote(title)}` : "Opening an issue";
    }
    case "GITHUB_LIST_REPOSITORY_ISSUES":
    case "GITHUB_LIST_ISSUES":
    case "GITHUB_GET_A_REPOSITORY":
    case "GITHUB_SEARCH_ISSUES_AND_PULL_REQUESTS":
      return "Looking at GitHub";
    case "LINEAR_CREATE_ISSUE": {
      const title = str(args, "title");
      return title ? `Creating ${quote(title)} in Linear` : "Creating an issue in Linear";
    }
    case "LINEAR_LIST_ISSUES":
    case "LINEAR_SEARCH_ISSUES":
      return "Looking through Linear";
    default:
      return null;
  }
}

const VERBS: [RegExp, string][] = [
  [/^(CREATE|NEW|MAKE)$/, "Creating"],
  [/^(ADD|APPEND|INSERT)$/, "Adding"],
  [/^(UPDATE|EDIT|PATCH|MODIFY|RENAME)$/, "Updating"],
  [/^(DELETE|REMOVE|TRASH)$/, "Removing"],
  [/^(SEND|POST|PUBLISH)$/, "Sending"],
  [/^(REPLY|RESPOND)$/, "Replying to"],
  [/^(SEARCH|FIND|QUERY|LOOKUP)$/, "Searching"],
  [/^(GET|FETCH|LIST|READ|RETRIEVE|VIEW)$/, "Reading"],
  [/^(UPLOAD|IMPORT)$/, "Uploading"],
  [/^(DOWNLOAD|EXPORT)$/, "Exporting"],
  [/^(MOVE|COPY|DUPLICATE)$/, "Moving"],
  [/^(SHARE|INVITE)$/, "Sharing"],
  [/^ARCHIVE$/, "Archiving"],
  [/^(SCHEDULE|BOOK)$/, "Scheduling"],
];

function generic(slug: string): string {
  const words = slug.split("_").filter(Boolean);
  const toolkit = words[0]?.toLowerCase() ?? "";
  const app = APPS[toolkit];
  const rest = words.slice(1);
  const at = rest.findIndex((word) => VERBS.some(([pattern]) => pattern.test(word)));
  if (at === -1) {
    const what = rest.join(" ").toLowerCase();
    return what ? `Working on ${what}${app ? ` in ${app}` : ""}` : app ? `Working in ${app}` : "Working on it";
  }
  const verb = VERBS.find(([pattern]) => pattern.test(rest[at]!))![1];
  const object = rest
    .slice(at + 1)
    .filter((word) => !/^(A|AN|THE|TO|FROM|IN|BY|ID|DETAILS|DATA|INFO)$/.test(word) && word.toLowerCase() !== toolkit)
    .join(" ")
    .toLowerCase();
  const reading = verb === "Reading" || verb === "Searching";
  const thing = object ? (reading ? object : /^[aeiou]/.test(object) ? `an ${object}` : `a ${object}`) : reading ? "" : "it";
  const phrase = reading && !object ? `${verb} ${app ?? "your apps"}` : `${verb} ${thing}`.trim();
  return app && !(reading && !object) ? `${phrase} in ${app}` : phrase;
}

export function describeStep(slug: string, args: Args = {}): string {
  return known(slug, args) ?? (slug.startsWith("COMPOSIO_") ? "Working with your apps" : generic(slug));
}
