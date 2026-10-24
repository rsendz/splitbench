import { createApp } from "../src/app.js";
import { createStore } from "../src/store.js";

/** Starts the app on a free port and returns a small JSON client for it. */
export async function startApp(t, store = createStore()) {
  const server = createApp(store).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;

  return async (method, path, body) => {
    const response = await fetch(base + path, {
      method,
      headers: { "content-type": "application/json", connection: "close" },
      body: body === undefined || typeof body === "string" ? body : JSON.stringify(body),
    });
    const text = await response.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {}
    return { status: response.status, json, text };
  };
}

export const validUser = { name: "Ada", email: "ada@example.com", password: "lovelace1" };
