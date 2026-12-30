import { createServer, type IncomingMessage } from "node:http";
export async function piTestServer(
  output: (body: Record<string, unknown>, request: IncomingMessage) => unknown,
) {
  const requests: {
    path: string;
    body: Record<string, unknown>;
    auth: string | undefined;
  }[] = [];
  const server = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw),
      value = output(body, request);
    requests.push({
      path: request.url!,
      body,
      auth:
        request.headers.authorization ??
        (request.headers["x-api-key"] as string | undefined),
    });
    if (value === undefined) return;
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    const send = (event: string, data: unknown) =>
      response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    if (request.url?.split("?")[0].endsWith("/messages")) {
      send("message_start", {
        type: "message_start",
        message: {
          id: "msg_fixture",
          type: "message",
          role: "assistant",
          model: "fixture-model",
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 11, output_tokens: 0 },
        },
      });
      send("content_block_start", {
        type: "content_block_start",
        index: 0,
        content_block: {
          type: "tool_use",
          id: "tool_fixture",
          name: "submit_result",
          input: {},
        },
      });
      send("content_block_delta", {
        type: "content_block_delta",
        index: 0,
        delta: {
          type: "input_json_delta",
          partial_json: JSON.stringify(value),
        },
      });
      send("content_block_stop", { type: "content_block_stop", index: 0 });
      send("message_delta", {
        type: "message_delta",
        delta: { stop_reason: "tool_use", stop_sequence: null },
        usage: { output_tokens: 7 },
      });
      send("message_stop", { type: "message_stop" });
    } else if (request.url?.split("?")[0].endsWith("/responses")) {
      const item = {
        type: "function_call",
        id: "fc_fixture",
        call_id: "tool_fixture",
        name: "submit_result",
        arguments: JSON.stringify(value),
        status: "completed",
      };
      send("response.created", {
        type: "response.created",
        response: { id: "resp_fixture", status: "in_progress", output: [] },
      });
      send("response.output_item.added", {
        type: "response.output_item.added",
        output_index: 0,
        item: { ...item, arguments: "", status: "in_progress" },
      });
      send("response.function_call_arguments.delta", {
        type: "response.function_call_arguments.delta",
        output_index: 0,
        item_id: item.id,
        delta: item.arguments,
      });
      send("response.output_item.done", {
        type: "response.output_item.done",
        output_index: 0,
        item,
      });
      send("response.completed", {
        type: "response.completed",
        response: {
          id: "resp_fixture",
          status: "completed",
          output: [item],
          usage: { input_tokens: 11, output_tokens: 7, total_tokens: 18 },
        },
      });
    } else {
      const chunk = (choices: unknown[], usage?: unknown) =>
        response.write(
          `data: ${JSON.stringify({ id: "chat_fixture", object: "chat.completion.chunk", created: 1, model: "fixture-model", choices, ...(usage ? { usage } : {}) })}\n\n`,
        );
      chunk([
        {
          index: 0,
          delta: {
            role: "assistant",
            tool_calls: [
              {
                index: 0,
                id: "tool_fixture",
                type: "function",
                function: {
                  name: "submit_result",
                  arguments: JSON.stringify(value),
                },
              },
            ],
          },
          finish_reason: null,
        },
      ]);
      chunk([{ index: 0, delta: {}, finish_reason: "tool_calls" }], {
        prompt_tokens: 11,
        completion_tokens: 7,
        total_tokens: 18,
      });
      response.write("data: [DONE]\n\n");
    }
    response.end();
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("No test server address");
  return {
    url: `http://127.0.0.1:${address.port}`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
