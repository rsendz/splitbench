import express from "express";
import { ordersRouter } from "./routes/orders.js";
import { usersRouter } from "./routes/users.js";

export function createApp(store) {
  const app = express();
  app.use(express.json());
  app.use("/api/users", usersRouter(store));
  app.use("/api/orders", ordersRouter(store));
  return app;
}
