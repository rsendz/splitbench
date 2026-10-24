import assert from "node:assert/strict";
import { test } from "node:test";
import { ProductCard } from "../src/components/ProductCard.jsx";

function findButton(node) {
  if (!node || typeof node !== "object") return undefined;
  if (Array.isArray(node)) return node.map(findButton).find(Boolean);
  return node.type === "button" ? node : findButton(node.props?.children);
}

test("the button calls onAdd with the product id", () => {
  const added = [];
  const tree = ProductCard({
    product: { id: 7, name: "Tea", price: 450, stock: 20 },
    onAdd: (id) => added.push(id),
  });
  findButton(tree).props.onClick({});
  assert.deepEqual(added, [7]);
});
