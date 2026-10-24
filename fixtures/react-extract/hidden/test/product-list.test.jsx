import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ProductList } from "../src/components/ProductList.jsx";

const products = [
  { id: 1, name: "Tea", price: 450, stock: 20 },
  { id: 2, name: "Mug", price: 1200, salePrice: 900, stock: 2 },
  { id: 3, name: "Kettle", price: 5000, stock: 0 },
];

test("renders every product", () => {
  const html = renderToStaticMarkup(
    <ProductList products={products} currencyNote="Prices in USD" onAdd={() => {}} />,
  );
  assert.equal(html.match(/<article/g).length, 3);
  assert.match(html, /<s>\$12\.00<\/s> <strong>\$9\.00<\/strong>/);
  assert.match(html, /Only 2 left/);
  assert.match(html, /Sold out/);
});

test("says so when there are no products", () => {
  const html = renderToStaticMarkup(<ProductList products={[]} onAdd={() => {}} />);
  assert.match(html, /No products found/);
});
