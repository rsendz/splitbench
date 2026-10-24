import { useState } from "react";
import { ProductCard } from "./ProductCard.jsx";

export function ProductList({ products, currencyNote, onAdd }) {
  const [query, setQuery] = useState("");
  const visible = products.filter((p) => p.name.toLowerCase().includes(query.toLowerCase()));

  return (
    <section className="products">
      <input
        type="search"
        aria-label="Search products"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {visible.length === 0 ? (
        <p>No products found.</p>
      ) : (
        <ul>
          {visible.map((product) => (
            <li key={product.id}>
              <ProductCard product={product} onAdd={onAdd} />
            </li>
          ))}
        </ul>
      )}
      <footer>{currencyNote}</footer>
    </section>
  );
}
