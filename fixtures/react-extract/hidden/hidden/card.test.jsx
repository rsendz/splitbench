import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ProductCard } from "../src/components/ProductCard.jsx";

const render = (product) => renderToStaticMarkup(<ProductCard product={product} onAdd={() => {}} />);

test("renders a product on its own", () => {
  assert.equal(
    render({ id: 1, name: "Tea", price: 450, stock: 20 }),
    '<article class="card"><h3>Tea</h3><p class="price">$4.50</p><button type="button">Add to cart</button></article>',
  );
});

test("renders a sale with low stock", () => {
  assert.equal(
    render({ id: 2, name: "Mug", price: 1200, salePrice: 900, stock: 2 }),
    '<article class="card"><h3>Mug</h3><p class="price"><s>$12.00</s> <strong>$9.00</strong></p><p class="low-stock">Only 2 left</p><button type="button">Add to cart</button></article>',
  );
});

test("renders a sold out product", () => {
  assert.equal(
    render({ id: 3, name: "Kettle", price: 5000, stock: 0 }),
    '<article class="card card-sold-out"><h3>Kettle</h3><p class="price">$50.00</p><button type="button" disabled="">Sold out</button></article>',
  );
});
