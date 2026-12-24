const SERVER = [{ url: "http://127.0.0.1:7731", description: "The profile's local API & MCP server (Chat settings → API & MCP)" }];
const TAG = "HTTP API";
const bearer = [{ bearer: [] }];
const q = (name, description, type = "string") => ({ name, in: "query", required: false, description, schema: { type } });
const id = (name) => ({ name, in: "path", required: true, schema: { type: "string" } });
const page = [q("offset", "Where the page starts.", "integer"), q("limit", "How many items, up to serve_page (200).", "integer")];
const json = (description) => ({ 200: { description, content: { "application/json": { schema: { type: "object" } } } }, 401: { description: "Missing, wrong or expired key." }, 404: { description: "Not found, or not visible to this key." } });
const op = (operationId, summary, extra) => ({ tags: [TAG], operationId, summary, servers: SERVER, security: bearer, ...extra });
const send = { required: true, content: { "application/json": { schema: { type: "object", required: ["text"], properties: { text: { type: "string" }, stream: { type: "boolean", description: "Stream the turn's events as server-sent events, ending with event: done, or with event: error when the key is revoked meanwhile." }, wait: { type: "boolean", description: "Default true: answer when the turn ends; false returns 202 at once." }, timeout: { type: "integer", description: "Seconds to wait, up to serve_wait_seconds (600)." } } } } } };

export const httpTag = { name: TAG, description: "The OpenAI-compatible API's BlackShard endpoints: the live event feed, talking to the clone in its chats, approvals, questions, writing first and state. Described in docs/en/http-api.md." };

export const httpPaths = {
  "/v1/events": { get: op("http_events", "Events after a cursor", { parameters: [q("after", "next_cursor of the previous page."), q("limit", "Up to feed_page (500).", "integer"), q("kinds", "Comma list of kinds or families."), q("conversation", "Only this conversation."), q("wait", "Seconds to wait for something new.", "integer")], responses: json("{ events, next_cursor, more, gap }") }) },
  "/v1/events/stream": { get: op("http_events_stream", "Events as server-sent events", { parameters: [q("after", "Start after this cursor; without it, from now."), q("kinds", "Comma list of kinds or families."), q("conversation", "Only this conversation.")], responses: { 200: { description: "text/event-stream; id is the cursor, event the kind." } } }) },
  "/v1/conversations": {
    get: op("http_conversations", "Conversations this key may see", { parameters: [q("tab", "own or all; Collective conversations are never listed to a key."), q("query", "Words to look for."), ...page], responses: json("{ conversations, total, next_offset }") }),
    post: op("http_conversation_start", "Start a conversation and write to the clone", { requestBody: send, responses: json("{ conversation, user_message, assistant_message_id, reply, done }") }),
  },
  "/v1/conversations/{id}": { get: op("http_conversation", "One conversation", { parameters: [id("id")], responses: json("The conversation with running and readOnly.") }) },
  "/v1/conversations/{id}/messages": {
    get: op("http_messages", "Raw messages, paged", { parameters: [id("id"), q("after_seq", "Oldest first after this seq.", "integer"), q("before_seq", "Newest first before this seq.", "integer"), q("limit", "Up to serve_page (200).", "integer")], responses: json("{ conversation, messages, more, next_after_seq | next_before_seq }") }),
    post: op("http_message_send", "Write to the clone in this conversation; leaving the stream or the wait does not stop the turn", { parameters: [id("id")], requestBody: send, responses: json("{ conversation, user_message, assistant_message_id, reply, done }") }),
  },
  "/v1/conversations/{id}/stop": { post: op("http_conversation_stop", "Stop the conversation's running turn", { parameters: [id("id")], responses: json("{ conversation, stopped }") }) },
  "/v1/approvals": { get: op("http_approvals", "What waits for the person's approval", { parameters: page, responses: json("{ approvals, next_offset, note }") }) },
  "/v1/approvals/{id}/decide": { post: op("http_approval_decide", "Pass the person's answer to an approval waiting in the key's own work; only the key whose work asked can", { parameters: [id("id")], requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["choice"], properties: { choice: { type: "string", enum: ["deny", "once", "session", "always"] } } } } } }, responses: json("{ decided, approval }") }) },
  "/v1/questions": { get: op("http_questions", "The clone's questions waiting for an answer, in conversations this key may see; a chat completion sent with questions: true asks in the key's work conversation", { parameters: page, responses: json("{ questions: [{ id, conversation, sessionId, questions, createdAt, status }], next_offset }") }) },
  "/v1/questions/{id}/answer": { post: op("http_question_answer", "Answer a question on the person's behalf; only a key that may see the question's conversation can", { parameters: [id("id")], requestBody: { required: true, content: { "application/json": { schema: { type: "object", properties: { answers: { type: "array", items: { type: "object", properties: { choices: { type: "array", items: { type: "string" } }, other: { type: "string" } } } } } } } } }, responses: json("{ answered, question, conversation }") }) },
  "/v1/proactive": { get: op("http_proactive", "Writing first: settings and the last wake-ups", { parameters: page, responses: json("{ settings, running, wakeups, total, next_offset }") }) },
  "/v1/files/tool-{id}.{ext}": { get: op("http_tool_image", "An image a tool gave the clone during a job, linked from hook_tool_end's images; only the job's key or a key that may see its conversation", { parameters: [id("id"), id("ext")], responses: { 200: { description: "image/png, image/jpeg, image/webp or image/gif." }, 401: { description: "Missing, wrong or expired key." }, 404: { description: "Not found, or not visible to this key." } } }) },
  "/v1/state/{kind}": { get: op("http_state", "A list of state: chats, tasks, triggers, artifacts, drawings, songs, archive, approvals, questions, proactive", { parameters: [id("kind"), ...page], responses: json("{ kind, items, total, next_offset }") }) },
};

export const httpSecurity = { bearer: { type: "http", scheme: "bearer", description: "A key created under Chat settings → API & MCP (bsk_…)." } };
