import { Router } from "express";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

export function usersRouter(store) {
  const router = Router();

  router.post("/", async (req, res) => {
    const { name, email, password } = req.body ?? {};
    const errors = validateSignup({ email, password });
    if (errors.length > 0) {
      res.status(400).json({ errors });
      return;
    }
    const user = await store.createUser({ name, email, password });
    res.status(201).json(publicUser(user));
  });

  router.get("/:id", async (req, res) => {
    const user = await store.getUser(req.params.id);
    res.json(publicUser(user));
  });

  return router;
}

function validateSignup({ email, password }) {
  const errors = [];
  if (typeof email !== "string" || !EMAIL.test(email)) {
    errors.push({ field: "email", message: "must be a valid email address" });
  }
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH || !/\d/.test(password)) {
    errors.push({
      field: "password",
      message: `must be at least ${MIN_PASSWORD_LENGTH} characters and contain a number`,
    });
  }
  return errors;
}

function publicUser({ id, name, email }) {
  return { id, name, email };
}
