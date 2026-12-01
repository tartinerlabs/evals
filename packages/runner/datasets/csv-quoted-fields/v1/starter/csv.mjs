export function parse(text, { delimiter = "," } = {}) {
  return text.split("\n").map((line) => line.split(delimiter));
}

export function stringify(rows, { delimiter = "," } = {}) {
  return rows.map((row) => row.join(delimiter)).join("\n");
}
