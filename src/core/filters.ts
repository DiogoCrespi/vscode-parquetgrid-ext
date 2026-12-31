import { parseNumericValue } from "./stats";
import {
  CellValue,
  FilterQuery,
  FilterRule,
  cellToDisplayString,
  isCellEmpty
} from "./types";

export function evaluateRule(row: CellValue[], rule: FilterRule): boolean {
  const cell = row[rule.columnIndex];
  const cellStr = cellToDisplayString(cell);
  const cellLower = cellStr.toLowerCase();
  const target = rule.value;
  const targetLower = target.toLowerCase();

  switch (rule.operator) {
    case "is_empty":
      return isCellEmpty(cell);
    case "not_empty":
      return !isCellEmpty(cell);
    case "contains":
      return cellLower.includes(targetLower);
    case "not_contains":
      return !cellLower.includes(targetLower);
    case "equals": {
      const a = parseNumericValue(cell);
      const b = parseNumericValue(target);
      if (a !== null && b !== null) {
        return a === b;
      }
      return cellLower === targetLower;
    }
    case "not_equals": {
      const a = parseNumericValue(cell);
      const b = parseNumericValue(target);
      if (a !== null && b !== null) {
        return a !== b;
      }
      return cellLower !== targetLower;
    }
    case "gt":
    case "gte":
    case "lt":
    case "lte": {
      if (isCellEmpty(cell)) {
        return false;
      }
      const a = parseNumericValue(cell);
      const b = parseNumericValue(target);
      let cmp: number;
      if (a !== null && b !== null) {
        cmp = a - b;
      } else {
        cmp = cellStr.localeCompare(target, undefined, {
          numeric: true,
          sensitivity: "base"
        });
      }
      if (rule.operator === "gt") return cmp > 0;
      if (rule.operator === "gte") return cmp >= 0;
      if (rule.operator === "lt") return cmp < 0;
      return cmp <= 0;
    }
    default:
      return true;
  }
}

export function applyFilterAndSort(
  rows: CellValue[][],
  query: FilterQuery,
  allowAdvancedRules: boolean
): CellValue[][] {
  const searchLower = query.search.trim().toLowerCase();
  const quickValLower = query.quickValue.trim().toLowerCase();
  const activeRules =
    allowAdvancedRules && query.rules.length > 0
      ? query.rules.filter(
          (r) =>
            r.columnIndex >= 0 &&
            (r.operator === "is_empty" ||
              r.operator === "not_empty" ||
              r.value.trim().length > 0)
        )
      : [];

  let filtered = rows.filter((row) => {
    if (searchLower.length > 0) {
      let matched = false;
      for (let i = 0; i < row.length; i++) {
        if (cellToDisplayString(row[i]).toLowerCase().includes(searchLower)) {
          matched = true;
          break;
        }
      }
      if (!matched) {
        return false;
      }
    }

    if (query.quickColumnIndex !== null && quickValLower.length > 0) {
      const cellStr = cellToDisplayString(row[query.quickColumnIndex]).toLowerCase();
      if (!cellStr.includes(quickValLower)) {
        return false;
      }
    }

    if (activeRules.length > 0) {
      if (query.advancedMode === "OR") {
        if (!activeRules.some((rule) => evaluateRule(row, rule))) {
          return false;
        }
      } else {
        if (!activeRules.every((rule) => evaluateRule(row, rule))) {
          return false;
        }
      }
    }

    return true;
  });

  if (query.sortColumn !== null && query.sortDirection !== null) {
    const col = query.sortColumn;
    const dir = query.sortDirection === "asc" ? 1 : -1;

    filtered = [...filtered].sort((rowA, rowB) => {
      const a = rowA[col];
      const b = rowB[col];
      const aEmpty = isCellEmpty(a);
      const bEmpty = isCellEmpty(b);

      if (aEmpty && bEmpty) return 0;
      if (aEmpty) return 1;
      if (bEmpty) return -1;

      const numA = parseNumericValue(a);
      const numB = parseNumericValue(b);
      if (numA !== null && numB !== null) {
        return (numA - numB) * dir;
      }

      return (
        cellToDisplayString(a).localeCompare(cellToDisplayString(b), undefined, {
          numeric: true,
          sensitivity: "base"
        }) * dir
      );
    });
  }

  return filtered;
}
