import { Router } from "express";

export function ordersRouter(store) {
  const router = Router();

  router.post("/", async (req, res) => {
    const { userId, items } = req.body;
    const order = await store.createOrder({ userId, items });
    res.status(201).json(order);
  });

  router.get("/:id", async (req, res) => {
    res.json(await store.getOrder(req.params.id));
  });

  return router;
}
