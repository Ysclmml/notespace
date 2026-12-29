function rank(id: string) {
  return /^restored-(?:tab|group)-/u.test(id) ? Number(id.split("-").at(-1)) : Infinity;
}

export function insertInOrder<T>(items: T[], item: T, id: (entry: T) => string) {
  const index = items.findIndex((entry) => rank(id(entry)) > rank(id(item)));
  items.splice(index < 0 ? items.length : index, 0, item);
}
