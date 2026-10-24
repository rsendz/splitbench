export class NotFoundError extends Error {
  constructor(kind, id) {
    super(`${kind} ${id} not found`);
    this.name = "NotFoundError";
  }
}

export function createStore() {
  const users = new Map();
  const orders = new Map();
  let nextId = 1;

  return {
    async createUser({ name, email, password }) {
      const user = { id: String(nextId++), name, email, password };
      users.set(user.id, user);
      return user;
    },
    async getUser(id) {
      const user = users.get(id);
      if (!user) throw new NotFoundError("user", id);
      return user;
    },
    async createOrder({ userId, items }) {
      if (!users.has(userId)) throw new NotFoundError("user", userId);
      const order = { id: String(nextId++), userId, items, status: "open" };
      orders.set(order.id, order);
      return order;
    },
    async getOrder(id) {
      const order = orders.get(id);
      if (!order) throw new NotFoundError("order", id);
      return order;
    },
  };
}
