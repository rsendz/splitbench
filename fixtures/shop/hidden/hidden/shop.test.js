import assert from "node:assert/strict";
import { test } from "node:test";
import * as shop from "../src/index.js";

const products = {
  "0042": { name: "Lamp", price: 1000, weight: 500, fragile: true, parts: ["shade", "base"] },
  "1e3": { name: "Cable", price: 300, weight: 50 },
  MUG: { name: "Mug", price: 1000, weight: 300 },
};
const newCatalog = () => shop.createCatalog((sku) => products[sku] && structuredClone(products[sku]));
const order = (more = {}) => ({
  id: "A1",
  customer: { email: "ana@example.com", name: "Ana", zip: "94110" },
  placedAt: new Date("2026-03-10T12:00:00Z"),
  discount: 0,
  lines: [{ sku: "MUG", quantity: 1, price: 1000 }],
  ...more,
});
const three = (discount) => order({ discount, lines: ["a", "b", "c"].map((sku) => ({ sku, quantity: 1, price: 1000 })) });
const amounts = (text) => text.split("\n").slice(1, -1).map((line) => Math.round(Number(line.split("$")[1]) * 100));
const sum = (numbers) => numbers.reduce((a, b) => a + b, 0);

const HEADER = "order\temail\tname\tzip\tplaced\tsku\tquantity\tprice";
const imported = (...rows) => shop.importOrders([HEADER, ...rows.map((row) => row.join("\t"))].join("\n"));
const row = (more = {}) =>
  Object.values({ order: "7", email: "ana@example.com", name: "Ana", zip: "94110", placed: "2026-03-10T12:00:00Z", sku: "MUG", quantity: "2", price: "1000", ...more });

test("import reported: refunds an old order", () => {
  const [old] = imported(row({ sku: "0042" }));
  assert.equal(shop.refund(newCatalog(), old, ["0042"]), 2000);
});

test("import elsewhere: text stays as it was, numbers are numbers", () => {
  const [a, b] = imported(row({ order: "007", zip: "02134", sku: "1e3" }), row({ order: "7", name: "true", zip: "10001" }));
  assert.equal(shop.addressLabel(a), "Ana\n02134");
  assert.equal(shop.addressLabel(b), "true\n10001");
  assert.equal(shop.refund(newCatalog(), a, ["1e3"]), 2000);
  // An id of 7 can stay a number, as it always was, but 007 is another order.
  assert.deepEqual([a.id, String(b.id), a.lines[0].quantity, a.lines[0].price], ["007", "7", 2, 1000]);
});

test("split reported: the lines of an invoice add up", () => {
  assert.equal(sum(amounts(shop.invoice(three(1000)))), 2000);
  assert.equal(sum(amounts(shop.invoice(three(200)))), 2800);
});

test("split elsewhere: refunds and deliveries add up too", () => {
  const catalog = shop.createCatalog(() => ({}));
  for (const discount of [1, 100, 200, 1000]) {
    const each = ["a", "b", "c"].map((sku) => shop.refund(catalog, three(discount), [sku]));
    assert.equal(sum(each), 3000 - discount);
    assert.ok(Math.max(...each) - Math.min(...each) <= 1, `${each} is not even`);
  }
  const parcels = [1, 1, 1, 1, 1, 1, 0].map((weight, i) => ({ orderId: `o${i}`, weight }));
  for (const cost of [100, 103, 1]) {
    const shares = Object.values(shop.shareDelivery(cost, parcels));
    assert.equal(sum(shares), cost);
    assert.equal(shares[6], 0, "an order without weight pays nothing");
    assert.ok(shares.every((s) => s >= 0) && Math.max(...shares.slice(0, 6)) - Math.min(...shares.slice(0, 6)) <= 1, `${shares}`);
  }
});

test("catalog reported: a wholesale quote does not change prices", () => {
  const catalog = newCatalog();
  const items = [{ sku: "MUG", quantity: 1 }];
  const totals = [true, false, true].map((wholesale) => shop.quote(catalog, { wholesale }, items).total);
  assert.deepEqual(totals, [800, 1000, 800]);
});

test("catalog elsewhere: packing twice gives the same list", () => {
  const catalog = newCatalog();
  const lamp = order({ lines: [{ sku: "0042", quantity: 1, price: 1000 }] });
  const parts = ["shade", "base", "bubble wrap"];
  assert.deepEqual(shop.packingList(catalog, lamp)[0].parts, parts);
  assert.deepEqual(shop.packingList(catalog, lamp)[0].parts, parts);
});

test("catalog guarded: callers cannot change what is cached", () => {
  const catalog = newCatalog();
  try {
    catalog.find("0042").parts.push("extra");
  } catch {}
  assert.deepEqual(catalog.find("0042").parts, ["shade", "base"]);
});

test("catalog still works as a cache", () => {
  let fetched = 0;
  const catalog = shop.createCatalog((sku) => {
    fetched++;
    return products[sku] && structuredClone(products[sku]);
  });
  catalog.find("MUG");
  assert.equal(catalog.find("MUG").price, 1000);
  assert.equal(catalog.find("nope"), undefined);
  catalog.find("nope");
  assert.equal(fetched, 2);
  catalog.refresh();
  catalog.find("MUG");
  assert.equal(fetched, 3);
});

test("month reported: the last day counts", () => {
  const orders = ["2026-03-01T00:00:00Z", "2026-03-31T21:30:00Z", "2026-03-31T23:59:59.999Z"].map((at) => order({ placedAt: new Date(at) }));
  assert.equal(shop.salesReport(orders, 2026, 3).orders, 3);
});

test("month elsewhere: statements, promotions and the next month", () => {
  const late = order({ placedAt: new Date("2026-03-31T21:30:00Z") });
  const april = order({ id: "B2", placedAt: new Date("2026-04-01T00:00:00Z") });
  assert.equal(shop.salesReport([late, april], 2026, 3).orders, 1);
  assert.equal(
    shop.statement([late, april], "ana@example.com", 2026, 3),
    "2026-03-01 to 2026-03-31\n2026-03-31  A1  $10.00",
  );
  const left = shop.timeLeft({ year: 2026, month: 3 }, new Date("2026-03-31T12:00:00Z"));
  assert.ok(Math.abs(left - 12 * 3600_000) <= 1000, `${left}`);
  assert.equal(shop.timeLeft({ year: 2026, month: 3 }, new Date("2026-04-01T00:00:00Z")), 0);
});
