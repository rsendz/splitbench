import { Router } from "express";

export function usersRouter(store) {
  const router = Router();

  router.post("/", async (req, res) => {
    const { name, email, password } = req.body;
    const user = await store.createUser({ name, email, password });
    res.status(201).json(publicUser(user));
  });

  router.get("/:id", async (req, res) => {
    const user = await store.getUser(req.params.id);
    res.json(publicUser(user));
  });

  return router;
}

function publicUser({ id, name, email }) {
  return { id, name, email };
}
