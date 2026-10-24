import { NotFoundError } from "./store.js";

// Express recognizes error handlers by their four parameters.
export function errorHandler(err, _req, res, next) {
  if (res.headersSent) return next(err);
  if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
  if (err.type === "entity.parse.failed") return res.status(400).json({ error: "Invalid JSON" });
  console.error(err);
  return res.status(500).json({ error: "Internal server error" });
}
