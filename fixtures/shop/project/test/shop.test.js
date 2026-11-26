import assert from "node:assert/strict";
import { test } from "node:test";
import { createCatalog, importOrders, invoice, quote, refund, salesReport } from "../src/index.js";

const EXPORT = [
  "order\temail\tname\tzip\tplaced\tsku\tquantity\tprice",
  "A1\tana@example.com\tAna\t94110\t2026-03-10T12:00:00Z\tMUG\t2\t900",
  "A1\tana@example.com\tAna\t94110\t2026-03-10T12:00:00Z\tPEN\t1\t200",
].join("\n");

const products = { MUG: { name: "Mug", price: 900, weight: 300, restockingFee: 100 }, PEN: { name: "Pen", price: 200, weight: 10 } };
const newCatalog = () => createCatalog((sku) => products[sku] && structuredClone(products[sku]));

test("imports orders with their lines", () => {
  const [order] = importOrders(EXPORT);
  assert.equal(order.id, "A1");
  assert.deepEqual(order.lines, [
    { sku: "MUG", quantity: 2, price: 900 },
    { sku: "PEN", quantity: 1, price: 200 },
  ]);
});

test("writes invoices", () => {
  const [order] = importOrders(EXPORT);
  assert.equal(invoice({ ...order, discount: 200 }), "Order A1\n2 x MUG  $16.20\n1 x PEN  $1.80\nTotal  $18.00");
});

test("refunds, quotes and reports", () => {
  const orders = importOrders(EXPORT);
  assert.equal(refund(newCatalog(), orders[0], ["MUG"]), 1600);
  assert.equal(quote(newCatalog(), { wholesale: true }, [{ sku: "MUG", quantity: 1 }]).total, 720);
  assert.deepEqual(salesReport(orders, 2026, 3), { orders: 1, revenue: 2000 });
});
