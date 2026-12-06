export interface SortableItem {
  id: string;
  sortOrder?: number;
}

export function normalizeSortOrders<T extends { sortOrder?: number }>(
  items: readonly T[]
): Array<T & { sortOrder: number }> {
  return items.map((item, index) => ({
    ...item,
    sortOrder: index,
  }));
}

export function sortBySortOrder<T extends { sortOrder?: number }>(
  items: readonly T[]
): Array<T & { sortOrder: number }> {
  return items
    .map((item, index) => ({
      item,
      index,
      order:
        typeof item.sortOrder === 'number' && Number.isFinite(item.sortOrder)
          ? item.sortOrder
          : index,
    }))
    .sort((a, b) => (a.order !== b.order ? a.order - b.order : a.index - b.index))
    .map(({ item }, normalizedIndex) => ({
      ...item,
      sortOrder: normalizedIndex,
    }));
}

export function reorderItemsById<T extends SortableItem>(
  items: readonly T[],
  sourceId: string,
  targetId: string
): Array<T & { sortOrder: number }> {
  if (sourceId === targetId) {
    return normalizeSortOrders(items);
  }
  const sourceIndex = items.findIndex((item) => item.id === sourceId);
  const targetIndex = items.findIndex((item) => item.id === targetId);
  if (sourceIndex === -1 || targetIndex === -1) {
    return normalizeSortOrders(items);
  }
  const next = [...items];
  const [moved] = next.splice(sourceIndex, 1);
  next.splice(targetIndex, 0, moved);
  return normalizeSortOrders(next);
}

export function moveItemByDirection<T extends SortableItem>(
  items: readonly T[],
  itemId: string,
  direction: 'up' | 'down',
  visibleIds?: readonly string[]
): Array<T & { sortOrder: number }> {
  if (visibleIds && visibleIds.length > 0) {
    const visibleIndex = visibleIds.indexOf(itemId);
    if (visibleIndex === -1) return normalizeSortOrders(items);
    const neighborVisibleIndex =
      direction === 'up' ? visibleIndex - 1 : visibleIndex + 1;
    if (
      neighborVisibleIndex < 0 ||
      neighborVisibleIndex >= visibleIds.length
    ) {
      return normalizeSortOrders(items);
    }
    const targetId = visibleIds[neighborVisibleIndex];
    return reorderItemsById(items, itemId, targetId);
  }

  const index = items.findIndex((item) => item.id === itemId);
  if (index === -1) return normalizeSortOrders(items);
  const targetIndex = direction === 'up' ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= items.length) {
    return normalizeSortOrders(items);
  }
  const next = [...items];
  const [moved] = next.splice(index, 1);
  next.splice(targetIndex, 0, moved);
  return normalizeSortOrders(next);
}

export function reorderStringList(
  items: readonly string[],
  sourceValue: string,
  targetValue: string
): string[] {
  if (sourceValue === targetValue) return [...items];
  const sourceIndex = items.indexOf(sourceValue);
  const targetIndex = items.indexOf(targetValue);
  if (sourceIndex === -1 || targetIndex === -1) return [...items];
  const next = [...items];
  const [moved] = next.splice(sourceIndex, 1);
  next.splice(targetIndex, 0, moved);
  return next;
}

export function moveStringByDirection(
  items: readonly string[],
  value: string,
  direction: 'up' | 'down'
): string[] {
  const index = items.indexOf(value);
  if (index === -1) return [...items];
  const targetIndex = direction === 'up' ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= items.length) return [...items];
  const next = [...items];
  const [moved] = next.splice(index, 1);
  next.splice(targetIndex, 0, moved);
  return next;
}
