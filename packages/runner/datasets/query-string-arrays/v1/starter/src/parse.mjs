export function parse(query) {
  const result = {};
  for (const pair of query.split("&")) {
    const [key, value] = pair.split("=");
    result[key] = value;
  }
  return result;
}
