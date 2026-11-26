/** Keeps what `load` returns for each key, so it only runs once. Callers get a copy they can change. */
export function createCache(load) {
  const values = new Map();
  return {
    get(key) {
      if (!values.has(key)) values.set(key, load(key));
      return structuredClone(values.get(key));
    },
    clear: () => values.clear(),
  };
}
