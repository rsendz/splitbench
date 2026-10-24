const formatPrice = (cents) => `$${(cents / 100).toFixed(2)}`;

export function ProductCard({ product, onAdd }) {
  const { id, name, price, salePrice, stock } = product;
  const soldOut = stock === 0;

  return (
    <article className={soldOut ? "card card-sold-out" : "card"}>
      <h3>{name}</h3>
      {salePrice ? (
        <p className="price">
          <s>{formatPrice(price)}</s> <strong>{formatPrice(salePrice)}</strong>
        </p>
      ) : (
        <p className="price">{formatPrice(price)}</p>
      )}
      {stock > 0 && stock < 5 && <p className="low-stock">Only {stock} left</p>}
      <button type="button" disabled={soldOut} onClick={() => onAdd(id)}>
        {soldOut ? "Sold out" : "Add to cart"}
      </button>
    </article>
  );
}
