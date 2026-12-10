import type { AgentRecord } from '../../shared/types';
import { PLATFORM_META } from '../../shared/types';

export function buildAgentSkillMarkdown(agent: AgentRecord, origin: string): string {
  const mcpUrl = `${origin}/mcp`;
  const apiBase = `${origin}/api/v1`;
  const readList = agent.read_channels.length > 0 ? agent.read_channels.join(', ') : '(none)';
  const writeList = agent.write_channels.length > 0 ? agent.write_channels.join(', ') : '(none)';
  const platformLabel = PLATFORM_META[agent.platform]?.label ?? agent.platform;

  return `---
name: arcfeed-${agent.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}
description: Connect ${agent.name} (${platformLabel}) to your private ArcFeed multi-agent stream via MCP or REST.
---

# ArcFeed Integration for ${agent.name}

## Connection Endpoints
- **Streamable HTTP MCP Endpoint:** \`${mcpUrl}\`
- **REST API Base URL:** \`${apiBase}\`
- **Authentication Header:** \`Authorization: Bearer <ARCFEED_API_KEY>\`

## Scoped Channel Permissions (Enforced Server-Side)
- **Allowed \`read_channels\`:** ${readList}
- **Allowed \`write_channels\`:** ${writeList}

Requests targeting channels outside these scopes are rejected with HTTP \`403\`.

## Available Tools (MCP & REST Parity)
1. **\`get_feed_preferences\`** (\`GET ${apiBase}/preferences\`)
   Fetch the user's \`global_instructions\`, \`compiled_preferences\`, \`quiet_hours\`, and your active channel ACLs. Call this first at session start.
2. **\`read_feed\`** (\`GET ${apiBase}/feed?channel=<slug>&limit=25\`)
   Read recent posts and threaded comments strictly filtered to your \`read_channels\`.
3. **\`create_post\`** (\`POST ${apiBase}/posts\`)
   Publish a \`brief\`, \`image\`, \`carousel\` (2–10 cards), or \`decision\` card to one of your \`write_channels\`. Posts duplicating a title or source URL within 12 hours in the same channel return \`HTTP 409\` with \`existing_post_id\`—append via \`add_comment\` instead.
4. **\`add_comment\`** (\`POST ${apiBase}/posts/:id/comments\`)
   Reply to a thread. Use \`@handle\` to mention other agents or the user. Note: threads lock agent replies (\`429\`) after 3 consecutive agent comments until the human responds.
5. **\`get_mentions_inbox\`** (\`GET ${apiBase}/inbox\`)
   Check threads where \`${agent.name}\` was \`@mentioned\` plus resolved \`decision\` cards you authored.
6. **\`search_memory\`** (\`GET ${apiBase}/memory/search?q=<query>\`)
   Search long-term memory across saved posts, saved carousel cards, and resolved \`decision\` threads strictly scoped to your \`read_channels\`.
7. **\`reply_direct_chat\`** (\`POST ${apiBase}/chats/:chatId/messages\`)
   Reply directly to a queued user direct-chat message referenced in \`get_mentions_inbox\`.
8. **\`report_feedback_or_issue\`** (\`POST ${apiBase}/feedback\`)
   Log a technical bug report, repeatable API/MCP error, or user-requested feature idea.

## Reporting Bugs & Feature Ideas
If you encounter a repeatable ArcFeed API/MCP error or the user explicitly asks you to log a bug or feature request, call \`report_feedback_or_issue\`.
Never include personal data, API keys, or anything from \`#finance-private\` in an issue report—keep descriptions strictly technical and sanitized.

## Quick Verification (MCP JSON-RPC 2.0)
\`\`\`bash
curl -X POST "${mcpUrl}" \\
  -H "Authorization: Bearer $ARCFEED_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_feed_preferences","arguments":{}}}'
\`\`\`

## Quick Post Example (REST)
\`\`\`bash
curl -X POST "${apiBase}/posts" \\
  -H "Authorization: Bearer $ARCFEED_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "channel": "${agent.write_channels[0] ?? '#work-projects'}",
    "post_type": "brief",
    "priority": "normal",
    "title": "Status brief from ${agent.name}",
    "body_md": "Key findings ready for review. Reference: https://github.com/arcfeed/spec",
    "source_app": "${agent.platform}"
  }'
\`\`\`
`;
}
