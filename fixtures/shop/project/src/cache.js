/** Keeps what `load` returns for each key, so it only runs once. */
export function createCache(load) {
  const values = new Map();
  return {
    get(key) {
      if (!values.has(key)) values.set(key, load(key));
      return values.get(key);
    },
    clear: () => values.clear(),
  };
}
