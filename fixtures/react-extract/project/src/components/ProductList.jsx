import { useState } from "react";

const formatPrice = (cents) => `$${(cents / 100).toFixed(2)}`;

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
              <article className={product.stock === 0 ? "card card-sold-out" : "card"}>
                <h3>{product.name}</h3>
                {product.salePrice ? (
                  <p className="price">
                    <s>{formatPrice(product.price)}</s> <strong>{formatPrice(product.salePrice)}</strong>
                  </p>
                ) : (
                  <p className="price">{formatPrice(product.price)}</p>
                )}
                {product.stock > 0 && product.stock < 5 && (
                  <p className="low-stock">Only {product.stock} left</p>
                )}
                <button type="button" disabled={product.stock === 0} onClick={() => onAdd(product.id)}>
                  {product.stock === 0 ? "Sold out" : "Add to cart"}
                </button>
              </article>
            </li>
          ))}
        </ul>
      )}
      <footer>{currencyNote}</footer>
    </section>
  );
}
